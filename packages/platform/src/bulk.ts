/**
 * Enrichissement en masse asynchrone : un travail et ses lignes (RLS), traité par lots par le
 * worker. Débit ligne par ligne (idempotent) ; solde épuisé : travail arrêté net.
 */
import type { VerifyDeps } from '@scoutra/agents';
import { AppError, isAppError } from '@scoutra/core';
import { decryptSecret, encryptSecret, type EncryptedSecret, type Keyring } from '@scoutra/crypto';
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  lockOrgQuotas,
  lt,
  schema,
  sql,
  withTenant,
  type Database,
} from '@scoutra/db';
import { bulkRunJob, publishTenantJob, type Boss } from '@scoutra/queue';
import { z } from 'zod';
import { charge, type Mode } from './billing';
import {
  enrichCompany,
  enrichInputSchema,
  type EnrichInput,
  type EnrichResult,
  type SiteReader,
} from './enrich';
import { suppressionFor } from './index-service';
import { scrubResult } from './purge';

export const MAX_BULK_ITEMS = 2000;
export const BULK_BATCH = 25;
export const MAX_RUNNING_JOBS = 3;

export const bulkInputSchema = z
  .object({
    items: z.array(enrichInputSchema).min(1).max(MAX_BULK_ITEMS),
    deep: z.boolean().default(false),
  })
  .strict();

const purpose = 'bulk_result';
/** Durée de conservation des résultats en masse (coordonnées). */
export const BULK_RETENTION_DAYS = 30;

type Stored = { company: EnrichResult['company']; website: EnrichResult['website'] };

/** Purge des travaux expirés d'une organisation (lignes en cascade). */
export async function purgeBulkJobs(db: Database, orgId: string): Promise<number> {
  const rows = await withTenant(db, { orgId }, (tx) =>
    tx
      .delete(schema.bulkJobs)
      .where(lt(schema.bulkJobs.createdAt, new Date(Date.now() - BULK_RETENTION_DAYS * 86_400_000)))
      .returning({ id: schema.bulkJobs.id }),
  );
  return rows.length;
}

export async function createBulkJob(
  db: Database,
  boss: Boss,
  o: { orgId: string; userId: string },
  input: z.infer<typeof bulkInputSchema>,
) {
  const job = await withTenant(db, o, async (tx) => {
    await lockOrgQuotas(tx, o.orgId);
    const running = await tx
      .select({ id: schema.bulkJobs.id })
      .from(schema.bulkJobs)
      .where(inArray(schema.bulkJobs.status, ['queued', 'running']));
    if (running.length >= MAX_RUNNING_JOBS)
      throw new AppError('quota_exceeded', 'traitements en cours');
    const [row] = await tx
      .insert(schema.bulkJobs)
      .values({
        organizationId: o.orgId,
        createdBy: o.userId,
        total: input.items.length,
        deep: input.deep,
      })
      .returning();
    for (let i = 0; i < input.items.length; i += 500)
      await tx.insert(schema.bulkItems).values(
        input.items.slice(i, i + 500).map((item, k) => ({
          organizationId: o.orgId,
          jobId: row!.id,
          position: i + k,
          input: { ...item, deep: input.deep || item.deep },
        })),
      );
    return row!;
  });
  await publishTenantJob(
    boss,
    db,
    bulkRunJob,
    { organizationId: o.orgId, jobId: job.id },
    { refType: 'bulk', refId: job.id, userId: o.userId },
  );
  return bulkView(job);
}

export const bulkView = (j: typeof schema.bulkJobs.$inferSelect) => ({
  id: j.id,
  status: j.status,
  deep: j.deep,
  total: j.total,
  done: j.done,
  found: j.found,
  credits: j.creditsMc / 1000,
  errorCode: j.errorCode,
  createdAt: j.createdAt,
  finishedAt: j.finishedAt,
});

export async function getBulkJob(db: Database, orgId: string, id: string) {
  const [j] = await withTenant(db, { orgId }, (tx) =>
    tx.select().from(schema.bulkJobs).where(eq(schema.bulkJobs.id, id)),
  );
  if (!j) throw new AppError('not_found');
  return bulkView(j);
}

export async function bulkResults(
  db: Database,
  keyring: Keyring,
  orgId: string,
  id: string,
  o: { after: number; limit: number; hashKey: Buffer },
) {
  await getBulkJob(db, orgId, id);
  const t = schema.bulkItems;
  const rows = await withTenant(db, { orgId }, (tx) =>
    tx
      .select()
      .from(t)
      .where(and(eq(t.jobId, id), gt(t.position, o.after)))
      .orderBy(asc(t.position))
      .limit(o.limit + 1),
  );
  const page = rows.slice(0, o.limit).map((r) => ({
    row: r,
    result: r.result
      ? (JSON.parse(
          decryptSecret(r.result as EncryptedSecret, { orgId, purpose }, keyring),
        ) as Stored)
      : null,
  }));
  // Oppositions et effacements saisis depuis le traitement : réappliqués à chaque lecture (M7).
  const sup = await withTenant(db, { orgId }, (tx) =>
    suppressionFor(
      tx,
      o.hashKey,
      page.flatMap((p) =>
        [p.result?.company, p.result?.website].flatMap((x) =>
          x
            ? [
                {
                  websiteDomain: 'domain' in x ? x.domain : x.website,
                  emails: x.emails,
                  phones: x.phones,
                },
              ]
            : [],
        ),
      ),
    ),
  );
  const filtered = <T extends { emails: string[]; phones: string[] }>(x: T | null | undefined) =>
    x
      ? {
          ...x,
          emails: x.emails.filter((e) => !sup.contact('email', e)),
          phones: x.phones.filter((n) => !sup.contact('phone', n)),
        }
      : null;
  const items = page.map(({ row: r, result }) => {
    const domain = result?.website?.domain ?? result?.company?.website ?? null;
    return {
      position: r.position,
      input: r.input,
      status: r.status,
      result:
        result && !sup.domain(domain)
          ? { company: filtered(result.company), website: filtered(result.website) }
          : null,
      credits: r.creditsMc / 1000,
    };
  });
  return { items, next: rows.length > o.limit ? items.at(-1)!.position : null };
}

/** Un lot. `done` : travail terminé (ou arrêté) ; `more` : à replanifier. */
export async function runBulkBatch(
  deps: {
    db: Database;
    mode: Mode;
    keyring: Keyring;
    hashKey: Buffer;
    readSite?: SiteReader;
    verify?: VerifyDeps;
  },
  orgId: string,
  jobId: string,
): Promise<'done' | 'more'> {
  const j = schema.bulkJobs;
  const t = schema.bulkItems;
  const loaded = await withTenant(deps.db, { orgId }, async (tx) => {
    const [job] = await tx.select().from(j).where(eq(j.id, jobId));
    if (!job || job.status === 'completed' || job.status === 'failed') return null;
    await tx.update(j).set({ status: 'running' }).where(eq(j.id, jobId));
    const [org] = await tx
      .select({ country: schema.organizations.countryCode })
      .from(schema.organizations);
    const items = await tx
      .select()
      .from(t)
      .where(and(eq(t.jobId, jobId), eq(t.status, 'pending')))
      .orderBy(asc(t.position))
      .limit(BULK_BATCH);
    return { items, country: org!.country };
  });
  if (!loaded) return 'done';
  const seal = (v: Stored) => encryptSecret(JSON.stringify(v), { orgId, purpose }, deps.keyring);
  let stop: string | null = null;
  for (const item of loaded.items) {
    let status: 'done' | 'not_found' | 'error' = 'error';
    let sealed: EncryptedSecret | null = null;
    let found: Stored | null = null;
    let cost = 0;
    // Ligne effacée par une opposition pendant l'attente : rien à chercher.
    if ((item.input as { redacted?: boolean }).redacted) status = 'not_found';
    else
      try {
        const r = await enrichCompany(
          deps.db,
          {
            orgId,
            senderCountry: loaded.country,
            hashKey: deps.hashKey,
            readSite: deps.readSite,
            verify: deps.verify,
          },
          item.input as EnrichInput,
        );
        // Débit d'abord : sans crédits, le résultat n'est ni rendu ni enregistré.
        cost = await withTenant(deps.db, { orgId }, (tx) =>
          charge(tx, deps.mode, {
            orgId,
            amountMc: r.costMc,
            key: `bulk:${jobId}:${item.position}`,
            refType: 'bulk',
            refId: jobId,
          }),
        );
        status = r.matched ? 'done' : 'not_found';
        if (r.matched) {
          found = { company: r.company, website: r.website };
          sealed = seal(found);
        }
      } catch (err) {
        if (isAppError(err) && err.code === 'insufficient_credits') {
          stop = 'insufficient_credits';
          break;
        }
      }
    await withTenant(deps.db, { orgId }, async (tx) => {
      // Opposition arrivée pendant la recherche : revérifiée dans la transaction d'écriture.
      const [current] = await tx
        .select({ input: t.input })
        .from(t)
        .where(eq(t.id, item.id))
        .for('update');
      if (found) {
        const check = await scrubResult(tx, deps.hashKey, current?.input ?? item.input, found);
        if (check.gone) {
          sealed = null;
          status = 'not_found';
        } else if (check.touched) sealed = seal(found);
      }
      await tx.update(t).set({ status, result: sealed, creditsMc: cost }).where(eq(t.id, item.id));
      await tx
        .update(j)
        .set({
          done: sql`${j.done} + 1`,
          found: sql`${j.found} + ${status === 'done' ? 1 : 0}`,
          creditsMc: sql`${j.creditsMc} + ${cost}`,
        })
        .where(eq(j.id, jobId));
    });
  }
  const finished = !!stop || loaded.items.length < BULK_BATCH;
  if (finished)
    await withTenant(deps.db, { orgId }, (tx) =>
      tx
        .update(j)
        .set({
          status: stop ? 'failed' : 'completed',
          errorCode: stop,
          finishedAt: new Date(),
        })
        .where(eq(j.id, jobId)),
    );
  return finished ? 'done' : 'more';
}
