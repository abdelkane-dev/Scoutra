/**
 * Vérification des coordonnées, commune au worker, à l'API et aux tables : MX (mis en cache une
 * heure) et, si un service Reacher est configuré, test SMTP (port 25 sortant requis ; sans lui
 * Reacher répond « inconnu » et rien n'est déclaré vérifié). Aucune adresse n'est devinée.
 */
import { promises as dns } from 'node:dns';
import type { VerifyDeps } from '@scoutra/agents';
import { createHttpClient, type HttpClient } from '@scoutra/connectors';

const MX_TTL_MS = 3_600_000;
const MX_CACHE_MAX = 5000;

export type ReacherResult = Awaited<ReturnType<NonNullable<VerifyDeps['reacher']>>>;

/** Lecture prudente de la réponse Reacher (donnée non fiable) : catch-all jamais « valide ». */
export function readReacher(body: unknown): ReacherResult {
  const r = (body ?? {}) as {
    is_reachable?: unknown;
    smtp?: { is_catch_all?: unknown } | null;
    misc?: { is_disposable?: unknown } | null;
  };
  if (r.misc?.is_disposable === true) return 'invalid';
  if (r.smtp?.is_catch_all === true) return 'catch_all';
  return r.is_reachable === 'safe' || r.is_reachable === 'invalid' || r.is_reachable === 'risky'
    ? r.is_reachable
    : 'unknown';
}

export function verifyDepsFrom(
  reacherUrl: string | undefined,
  o: { http?: HttpClient; resolveMx?: VerifyDeps['resolveMx'] } = {},
): VerifyDeps {
  const cache = new Map<string, { at: number; mx: string[] }>();
  const resolve =
    o.resolveMx ?? (async (d: string) => (await dns.resolveMx(d)).map((m) => m.exchange));
  const http = reacherUrl ? (o.http ?? createHttpClient({ reacherUrl })) : undefined;
  return {
    async resolveMx(domain) {
      const hit = cache.get(domain);
      if (hit && Date.now() - hit.at < MX_TTL_MS) return hit.mx;
      // Une erreur (résolveur indisponible) n'est pas mise en cache.
      const mx = await resolve(domain);
      if (cache.size >= MX_CACHE_MAX) cache.clear();
      cache.set(domain, { at: Date.now(), mx });
      return mx;
    },
    ...(reacherUrl && http
      ? {
          reacher: async (email: string) => {
            const res = await http.internal(`${reacherUrl.replace(/\/$/, '')}/v0/check_email`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ to_email: email }),
              timeoutMs: 30_000,
            });
            return readReacher(res.json());
          },
        }
      : {}),
  };
}
