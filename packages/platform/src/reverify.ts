/**
 * Fraîcheur : avant une sortie (export), les coordonnées vérifiées il y a plus de N jours sont
 * revérifiées (`SCOUTRA_REVERIFY_DAYS`, 90 par défaut ; 0 désactive), dans un budget de temps et
 * de volume. Sans test SMTP, une réponse « inconnue » ne rétrograde rien et ne rajeunit pas la
 * date : elle reste celle de la dernière vraie vérification. Un rebond (invalide) n'est jamais
 * remis en cause.
 */
import { verifyEmail, verifyPhone, type VerifyDeps } from '@scoutra/agents';
import { decryptSecret, type EncryptedSecret, type Keyring } from '@scoutra/crypto';
import {
  and,
  eq,
  inArray,
  isNull,
  lt,
  ne,
  or,
  schema,
  withTenant,
  type Database,
} from '@scoutra/db';

export const REVERIFY_LIMIT = 100;
const CONCURRENCY = 5;
const BUDGET_MS = 45_000;

export function reverifyDays(env: Record<string, string | undefined> = process.env): number {
  const raw = env.SCOUTRA_REVERIFY_DAYS?.trim();
  const v = raw ? Number(raw) : Number.NaN;
  return Number.isInteger(v) && v >= 0 ? v : 90;
}

export async function reverifyStale(
  db: Database,
  o: {
    orgId: string;
    keyring: Keyring;
    verify: VerifyDeps;
    prospectIds: string[];
    maxAgeDays?: number;
    now?: Date;
  },
): Promise<{ checked: number; changed: number; stale: number }> {
  const days = o.maxAgeDays ?? reverifyDays();
  const now = o.now ?? new Date();
  if (!days || !o.prospectIds.length) return { checked: 0, changed: 0, stale: 0 };
  const c = schema.contacts;
  const p = schema.prospects;
  const rows = await withTenant(db, { orgId: o.orgId }, (tx) =>
    tx
      .select({
        id: c.id,
        channel: c.channel,
        value: c.valueEncrypted,
        status: c.verificationStatus,
        country: p.countryCode,
      })
      .from(c)
      .innerJoin(p, eq(p.id, c.prospectId))
      .where(
        and(
          inArray(c.prospectId, o.prospectIds),
          inArray(c.channel, ['email', 'phone']),
          ne(c.verificationStatus, 'invalid'),
          or(isNull(c.verifiedAt), lt(c.verifiedAt, new Date(now.getTime() - days * 86_400_000))),
        ),
      )
      .limit(REVERIFY_LIMIT + 1),
  );
  const todo = rows.slice(0, REVERIFY_LIMIT);
  const stop = Date.now() + BUDGET_MS;
  let checked = 0;
  let changed = 0;
  const one = async (r: (typeof todo)[number]) => {
    let value: string;
    try {
      value = decryptSecret(
        r.value as EncryptedSecret,
        { orgId: o.orgId, purpose: `contact:${r.channel}` },
        o.keyring,
      );
    } catch {
      return;
    }
    const status =
      r.channel === 'phone'
        ? verifyPhone(value, r.country).valid
          ? 'valid'
          : 'invalid'
        : (await verifyEmail(value, o.verify)).status;
    checked++;
    if (status === 'unknown') return;
    if (status !== r.status) changed++;
    await withTenant(db, { orgId: o.orgId }, (tx) =>
      tx.update(c).set({ verificationStatus: status, verifiedAt: now }).where(eq(c.id, r.id)),
    );
  };
  for (let i = 0; i < todo.length && Date.now() < stop; i += CONCURRENCY)
    await Promise.all(todo.slice(i, i + CONCURRENCY).map(one));
  return { checked, changed, stale: rows.length - checked };
}
