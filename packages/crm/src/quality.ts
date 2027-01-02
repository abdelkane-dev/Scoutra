/**
 * Mesure de la qualité sur les VRAIES fiches livrées : vérification, rebonds signalés,
 * fraîcheur, doublons évités, par source, pays et métier ; et contrôle manuel sur un
 * échantillon tiré au hasard. Aucun taux d'exactitude n'est annoncé tant que l'échantillon
 * contrôlé est insuffisant, et il s'affiche toujours avec son intervalle de confiance.
 */
import { AppError } from '@scoutra/core';
import { and, desc, eq, inArray, isNotNull, ne, schema, sql, type Transaction } from '@scoutra/db';
import { z } from 'zod';

/** En dessous, aucun pourcentage d'exactitude n'est affiché. */
export const MIN_JUDGED = 30;
const STALE_DAYS = 90;

/** Intervalle de confiance à 95 % d'une proportion (Wilson, fiable sur petits effectifs). */
export function wilson(correct: number, n: number, z = 1.96): { low: number; high: number } {
  if (n <= 0) return { low: 0, high: 1 };
  const p = correct / n;
  const z2 = (z * z) / n;
  const centre = (p + z2 / 2) / (1 + z2);
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n))) / (1 + z2);
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

export function accuracy(correct: number, judged: number) {
  const enough = judged >= MIN_JUDGED;
  return {
    judged,
    correct,
    minimum: MIN_JUDGED,
    rate: enough ? correct / judged : null,
    interval: enough ? wilson(correct, judged) : null,
  };
}

export interface QualityRow {
  key: string;
  contacts: number;
  verified: number;
  probable: number;
  unverified: number;
  invalid: number;
  bounced: number;
  /** Âge moyen depuis la dernière vérification (à défaut, la collecte), en jours. */
  ageDays: number | null;
}

type Dimension = 'total' | 'source' | 'country' | 'category';

async function breakdown(tx: Transaction, ownerOnly: string | null) {
  const mine = ownerOnly ? sql`and p.owner_user_id = ${ownerOnly}` : sql``;
  const { rows } = await tx.execute<Record<string, unknown>>(sql`
    with c as (
      select p.country_code as country,
             coalesce(nullif(p.attributes ->> 'category', ''), '?') as category,
             coalesce((select e.source_code from evidence e where e.contact_id = k.id
                        order by e.collected_at limit 1), '?') as source,
             k.verification_status as status,
             extract(epoch from (now() - coalesce(k.verified_at, k.created_at))) / 86400 as age,
             exists (select 1 from bounces b where b.prospect_id = p.id
                      and b.value_hash = k.value_hash) as bounced
        from contacts k join prospects p on p.id = k.prospect_id
       where p.delivered_at is not null and p.status <> 'suppressed'
         and k.channel in ('email', 'phone') ${mine}
    )
    select case when grouping(source) = 0 then 'source'
                when grouping(country) = 0 then 'country'
                when grouping(category) = 0 then 'category' else 'total' end as dimension,
           coalesce(source, country, category, '') as key,
           count(*)::int as contacts,
           (count(*) filter (where status = 'valid'))::int as verified,
           (count(*) filter (where status = 'accept_all'))::int as probable,
           (count(*) filter (where status in ('unknown', 'risky', 'webmail')))::int as unverified,
           (count(*) filter (where status in ('invalid', 'disposable')))::int as invalid,
           (count(*) filter (where bounced))::int as bounced,
           round(avg(age))::int as age_days,
           (count(*) filter (where age > ${STALE_DAYS}))::int as stale
      from c
     group by grouping sets ((), (source), (country), (category))
     order by contacts desc`);
  const toRow = (r: Record<string, unknown>): QualityRow => ({
    key: String(r.key),
    contacts: Number(r.contacts),
    verified: Number(r.verified),
    probable: Number(r.probable),
    unverified: Number(r.unverified),
    invalid: Number(r.invalid),
    bounced: Number(r.bounced),
    ageDays: r.age_days === null ? null : Number(r.age_days),
  });
  const of = (d: Dimension) =>
    rows
      .filter((r) => r.dimension === d)
      .slice(0, 50)
      .map(toRow);
  // `grouping sets (())` renvoie toujours une ligne de total, même sans fiche.
  return {
    total: of('total')[0]!,
    stale: Number(rows.find((r) => r.dimension === 'total')?.stale ?? 0),
    bySource: of('source'),
    byCountry: of('country'),
    byCategory: of('category'),
  };
}

/** Dernier verdict tranché de chaque fiche (un échantillon recouvrant ne compte pas deux fois). */
async function verdicts(tx: Transaction, ownerOnly: string | null) {
  const mine = ownerOnly ? sql`and p.owner_user_id = ${ownerOnly}` : sql``;
  const { rows } = await tx.execute<{ judged: number; correct: number }>(sql`
    select count(*)::int as judged,
           (count(*) filter (where verdict = 'correct'))::int as correct
      from (select distinct on (i.prospect_id) i.verdict
              from quality_sample_items i join prospects p on p.id = i.prospect_id
             where i.verdict in ('correct', 'incorrect') ${mine}
             order by i.prospect_id, i.checked_at desc) v`);
  return accuracy(rows[0]?.correct ?? 0, rows[0]?.judged ?? 0);
}

export async function qualityOverview(tx: Transaction, ownerOnly: string | null) {
  const p = schema.prospects;
  const mine = ownerOnly ? eq(p.ownerUserId, ownerOnly) : undefined;
  const [delivered] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(p)
    .where(and(isNotNull(p.deliveredAt), ne(p.status, 'suppressed'), mine));
  const [bounced] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.bounces)
    .innerJoin(p, eq(p.id, schema.bounces.prospectId))
    .where(mine);
  // Doublons écartés avant livraison : compteurs des recherches (fusions comprises).
  const k = schema.campaigns;
  const [duplicates] = await tx
    .select({ n: sql<number>`coalesce(sum(${k.duplicatesCount}), 0)::int` })
    .from(k)
    .where(ownerOnly ? eq(k.createdBy, ownerOnly) : undefined);
  const [merged] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.prospectMerges)
    .innerJoin(p, eq(p.id, schema.prospectMerges.keptProspectId))
    .where(mine);
  const closed = await tx.execute<{ n: number }>(sql`
    select count(*)::int as n from prospects p
     where p.delivered_at is not null and p.status <> 'suppressed'
       ${ownerOnly ? sql`and p.owner_user_id = ${ownerOnly}` : sql``}
       and exists (select 1 from index_changes x where x.change = 'closed'
                    and p.attributes ->> 'externalId' = 'overture:' || x.place_id)`);
  return {
    delivered: delivered?.n ?? 0,
    bounces: bounced?.n ?? 0,
    duplicatesAvoided: duplicates?.n ?? 0,
    mergedByMatching: merged?.n ?? 0,
    closedPlaces: closed.rows[0]?.n ?? 0,
    staleDays: STALE_DAYS,
    ...(await breakdown(tx, ownerOnly)),
    accuracy: await verdicts(tx, ownerOnly),
  };
}

export const sampleInputSchema = z.object({ size: z.int().min(5).max(200).default(50) }).strict();
export const verdictInputSchema = z
  .object({ itemId: z.uuid(), verdict: z.enum(['correct', 'incorrect', 'unknown']) })
  .strict();

type Who = { orgId: string; userId: string };

/** Tire `size` fiches livrées au hasard. */
export async function createSample(
  tx: Transaction,
  o: Who & { ownerOnly: string | null },
  input: z.infer<typeof sampleInputSchema>,
) {
  const p = schema.prospects;
  const rows = await tx
    .select({ id: p.id })
    .from(p)
    .where(
      and(
        isNotNull(p.deliveredAt),
        ne(p.status, 'suppressed'),
        o.ownerOnly ? eq(p.ownerUserId, o.ownerOnly) : undefined,
      ),
    )
    .orderBy(sql`random()`)
    .limit(input.size);
  if (!rows.length) throw new AppError('invalid_input', 'aucune fiche livrée');
  const [sample] = await tx
    .insert(schema.qualitySamples)
    .values({ organizationId: o.orgId, createdBy: o.userId, size: rows.length })
    .returning();
  await tx.insert(schema.qualitySampleItems).values(
    rows.map((r) => ({
      organizationId: o.orgId,
      sampleId: sample!.id,
      prospectId: r.id,
    })),
  );
  return { id: sample!.id, size: rows.length };
}

export async function listSamples(tx: Transaction) {
  const s = schema.qualitySamples;
  const i = schema.qualitySampleItems;
  const samples = await tx.select().from(s).orderBy(desc(s.createdAt)).limit(20);
  if (!samples.length) return [];
  const items = await tx
    .select({ sampleId: i.sampleId, verdict: i.verdict })
    .from(i)
    .where(
      inArray(
        i.sampleId,
        samples.map((x) => x.id),
      ),
    );
  return samples.map((x) => {
    const own = items.filter((v) => v.sampleId === x.id);
    const count = (v: string) => own.filter((o) => o.verdict === v).length;
    return {
      id: x.id,
      createdAt: x.createdAt,
      size: own.length,
      unknown: count('unknown'),
      pending: own.filter((v) => !v.verdict).length,
      accuracy: accuracy(count('correct'), count('correct') + count('incorrect')),
    };
  });
}

export async function getSample(tx: Transaction, ownerOnly: string | null, id: string) {
  const s = schema.qualitySamples;
  const i = schema.qualitySampleItems;
  const p = schema.prospects;
  const [sample] = await tx.select().from(s).where(eq(s.id, id));
  if (!sample) throw new AppError('not_found');
  const items = await tx
    .select({
      id: i.id,
      prospectId: p.id,
      name: p.displayName,
      city: p.city,
      country: p.countryCode,
      website: p.websiteDomain,
      verdict: i.verdict,
    })
    .from(i)
    .innerJoin(p, eq(p.id, i.prospectId))
    .where(and(eq(i.sampleId, id), ownerOnly ? eq(p.ownerUserId, ownerOnly) : undefined))
    .orderBy(p.displayName, i.id);
  return { id: sample.id, createdAt: sample.createdAt, items };
}

export async function setVerdict(
  tx: Transaction,
  o: Who,
  sampleId: string,
  input: z.infer<typeof verdictInputSchema>,
) {
  const i = schema.qualitySampleItems;
  const rows = await tx
    .update(i)
    .set({ verdict: input.verdict, checkedBy: o.userId, checkedAt: new Date() })
    .where(and(eq(i.id, input.itemId), eq(i.sampleId, sampleId)))
    .returning({ id: i.id });
  if (!rows.length) throw new AppError('not_found');
  return { id: input.itemId, verdict: input.verdict };
}
