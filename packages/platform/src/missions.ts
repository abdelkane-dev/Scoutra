/**
 * Missions : un objectif relancé au rythme choisi. Chaque passage crée une recherche (cible
 * déterministe, sans coût d'IA), lancée dans la limite du plafond de la mission ; le pipeline
 * habituel ne garde que le nouveau. Aucun envoi.
 */
import { heuristicInterpret } from '@scoutra/agents';
import { buildCampaignPlan } from '@scoutra/agents';
import {
  AppError,
  isAppError,
  isoCountrySchema,
  targetSpecSchema,
  type TargetSpec,
  targetsNamedPerson,
} from '@scoutra/core';
import {
  and,
  count,
  desc,
  eq,
  inArray,
  indexCountries,
  isNull,
  lockOrgQuotas,
  schema,
  sql,
  withTenant,
  writeAudit,
  type Database,
  type Transaction,
} from '@scoutra/db';
import { emitEvent } from '@scoutra/crm';
import { cancelCampaign, launchCampaign, planFor, type Boss } from '@scoutra/queue';
import { z } from 'zod';
import type { Mode } from './billing';

export const MAX_ACTIVE_MISSIONS = 20;

const targetSchema = z
  .object({
    country: isoCountrySchema.optional(),
    category: z.union([z.string().max(80), z.array(z.string().max(80)).max(10)]).optional(),
    city: z.string().max(100).optional(),
    q: z.string().max(100).optional(),
    noWebsite: z.boolean().optional(),
  })
  .strict();

const fields = {
  name: z.string().trim().min(1).max(200),
  objective: z.string().trim().min(6).max(2000),
  countries: z.array(isoCountrySchema).min(1).max(10),
  cadence: z.enum(['daily', 'weekdays', 'weekly', 'manual']),
  creditCap: z.int().min(1).max(100_000),
  perRun: z.int().min(1).max(200),
  validateProspects: z.boolean(),
  pauseWhenIdle: z.boolean(),
  alertEmail: z.boolean(),
};

export const missionInputSchema = z
  .object({
    ...fields,
    name: fields.name.optional(),
    cadence: fields.cadence.default('daily'),
    creditCap: fields.creditCap.default(200),
    perRun: fields.perRun.default(20),
    validateProspects: fields.validateProspects.default(false),
    pauseWhenIdle: fields.pauseWhenIdle.default(true),
    alertEmail: fields.alertEmail.default(false),
    target: targetSchema.nullish(),
  })
  .strict();

export const missionPatchSchema = z
  .object(fields)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'au moins un champ');

type Mission = typeof schema.missions.$inferSelect;
type Run = typeof schema.missionRuns.$inferSelect;

export const missionView = (m: Mission, delivered = 0) => ({
  id: m.id,
  name: m.name,
  objective: m.objective,
  status: m.status,
  cadence: m.cadence,
  countries: m.countries,
  creditCap: m.creditCap,
  creditsUsed: m.consumedMc / 1000,
  perRun: m.perRun,
  delivered,
  validateProspects: m.validateProspects,
  pauseWhenIdle: m.pauseWhenIdle,
  alertEmail: m.alertEmail,
  nextRunAt: m.nextRunAt,
  lastRunAt: m.lastRunAt,
  createdAt: m.createdAt,
});

export const runView = (r: Run) => ({
  id: r.id,
  status: r.status,
  startedAt: r.startedAt,
  finishedAt: r.finishedAt,
  found: r.found,
  fresh: r.fresh,
  credits: r.creditsMc / 1000,
  log: r.log,
});

/** Prochain passage (UTC, 6 h) ; `manual` : aucun. */
export function nextRun(cadence: string, from: Date): Date | null {
  if (cadence === 'manual') return null;
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), 6));
  d.setUTCDate(d.getUTCDate() + (cadence === 'weekly' ? 7 : 1));
  if (cadence === 'weekdays')
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

/** Cible de recherche d'une mission (pure). */
export function missionSpec(
  m: Pick<Mission, 'objective' | 'countries' | 'target'>,
  orgCountry: string,
): TargetSpec {
  const base = heuristicInterpret({
    promptText: m.objective.padEnd(10, ' '),
    locale: 'fr',
    orgCountry,
  } as never).spec;
  const t = targetSchema.safeParse(m.target ?? {}).data ?? {};
  const categories = typeof t.category === 'string' ? [t.category] : (t.category ?? []);
  const keywords = categories.length ? categories : t.q ? [t.q] : base.keywords;
  return targetSpecSchema.parse({
    ...base,
    countries: m.countries,
    regions: t.city ? [t.city] : base.regions,
    keywords: keywords.map((k) => k.slice(0, 60)).slice(0, 15),
    signals: t.noWebsite ? [{ key: 'no_website', required: true }] : base.signals,
  });
}

type Who = { orgId: string; userId: string };

/** Même refus que les recherches : jamais de mission visant une personne nommée (revue M2). */
export function assertNoNamedPerson(fields: Record<string, string | null | undefined>): void {
  for (const [path, value] of Object.entries(fields)) {
    const reason = value ? targetsNamedPerson(value) : null;
    if (reason) throw new AppError('invalid_input', 'personne nommée', [{ path, code: reason }]);
  }
}
const audit = (tx: Transaction, o: Who, action: string, id: string) =>
  writeAudit(tx, {
    orgId: o.orgId,
    actorType: 'user',
    actorUserId: o.userId,
    action,
    targetType: 'mission',
    targetId: id,
  });

export async function missionOr404(tx: Transaction, id: string, ownerOnly: string | null) {
  const m = schema.missions;
  const [row] = await tx
    .select()
    .from(m)
    .where(and(eq(m.id, id), ownerOnly ? eq(m.createdBy, ownerOnly) : undefined));
  if (!row) throw new AppError('not_found');
  return row;
}

async function deliveredByMission(tx: Transaction, ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const r = schema.missionRuns;
  const rows = await tx
    .select({ id: r.missionId, n: sql<string>`coalesce(sum(${r.fresh}), 0)` })
    .from(r)
    .where(inArray(r.missionId, ids))
    .groupBy(r.missionId);
  return new Map(rows.map((x) => [x.id, Number(x.n)]));
}

export async function listMissions(tx: Transaction, ownerOnly: string | null) {
  const m = schema.missions;
  const rows = await tx
    .select()
    .from(m)
    .where(ownerOnly ? eq(m.createdBy, ownerOnly) : undefined)
    .orderBy(desc(m.createdAt))
    .limit(100);
  const delivered = await deliveredByMission(
    tx,
    rows.map((r) => r.id),
  );
  return rows.map((r) => missionView(r, delivered.get(r.id) ?? 0));
}

export async function getMission(tx: Transaction, id: string, ownerOnly: string | null) {
  const m = await missionOr404(tx, id, ownerOnly);
  return missionView(m, (await deliveredByMission(tx, [id])).get(id) ?? 0);
}

export async function createMission(
  tx: Transaction,
  o: Who & { mode?: Mode },
  input: z.infer<typeof missionInputSchema>,
) {
  assertNoNamedPerson({
    objective: input.objective,
    name: input.name,
    'target.q': input.target?.q,
  });
  await lockOrgQuotas(tx, o.orgId);
  const m = schema.missions;
  const { plan } = await planFor(tx, new Date());
  const free = o.mode === 'saas' && plan.code === 'free';
  const [n] = await tx.select({ n: count() }).from(m).where(eq(m.status, 'active'));
  // Offre gratuite : une mission, au plus hebdomadaire (concept §6, revue B13).
  if ((n?.n ?? 0) >= (free ? 1 : MAX_ACTIVE_MISSIONS))
    throw new AppError('quota_exceeded', 'missions');
  const [row] = await tx
    .insert(m)
    .values({
      ...input,
      cadence: free && input.cadence !== 'manual' ? 'weekly' : input.cadence,
      organizationId: o.orgId,
      createdBy: o.userId,
      name: input.name ?? input.objective.slice(0, 60),
      target: input.target ?? null,
      // Premier passage tout de suite (le worker le prend à la minute suivante).
      nextRunAt: new Date(),
    })
    .returning();
  await audit(tx, o, 'mission.created', row!.id);
  return missionView(row!);
}

export async function patchMission(
  tx: Transaction,
  o: Who,
  id: string,
  ownerOnly: string | null,
  input: z.infer<typeof missionPatchSchema>,
) {
  assertNoNamedPerson({ objective: input.objective, name: input.name });
  const cur = await missionOr404(tx, id, ownerOnly);
  const m = schema.missions;
  // Plafond relevé : une mission arrêtée pour budget repart.
  const revived = cur.status === 'budget_reached' && (input.creditCap ?? 0) * 1000 > cur.consumedMc;
  const [row] = await tx
    .update(m)
    .set({ ...input, ...(revived ? { status: 'paused' } : {}), updatedAt: new Date() })
    .where(eq(m.id, id))
    .returning();
  await audit(tx, o, 'mission.updated', id);
  return missionView(row!);
}

/** pause | resume | stop | run. L'arrêt annule aussi la recherche en cours. */
export async function missionAction(
  db: Database,
  boss: () => Promise<Boss>,
  o: Who,
  id: string,
  ownerOnly: string | null,
  action: 'run' | 'pause' | 'resume' | 'stop',
) {
  const m = schema.missions;
  const running = await withTenant(db, o, async (tx) => {
    const cur = await missionOr404(tx, id, ownerOnly);
    await lockOrgQuotas(tx, o.orgId);
    if ((action === 'resume' || action === 'run') && cur.status !== 'active') {
      const [n] = await tx.select({ n: count() }).from(m).where(eq(m.status, 'active'));
      if ((n?.n ?? 0) >= MAX_ACTIVE_MISSIONS) throw new AppError('quota_exceeded', 'missions');
    }
    if (cur.status === 'stopped') throw new AppError('conflict', 'mission arrêtée');
    if (cur.status === 'budget_reached' && action !== 'stop')
      throw new AppError('conflict', 'plafond atteint');
    await tx
      .update(m)
      .set(
        action === 'pause'
          ? { status: 'paused', updatedAt: new Date() }
          : action === 'stop'
            ? { status: 'stopped', nextRunAt: null, updatedAt: new Date() }
            : { status: 'active', nextRunAt: new Date(), updatedAt: new Date() },
      )
      .where(eq(m.id, id));
    await audit(tx, o, `mission.${action}`, id);
    const r = schema.missionRuns;
    return action === 'stop'
      ? tx
          .select({ campaignId: r.campaignId })
          .from(r)
          .where(and(eq(r.missionId, id), eq(r.status, 'running')))
      : [];
  });
  for (const r of running)
    if (r.campaignId)
      await cancelCampaign(await boss(), db, { ...o, campaignId: r.campaignId }).catch(
        () => undefined,
      );
  return withTenant(db, o, (tx) => getMission(tx, id, ownerOnly));
}

export async function listRuns(tx: Transaction, id: string, ownerOnly: string | null) {
  await missionOr404(tx, id, ownerOnly);
  const r = schema.missionRuns;
  const rows = await tx
    .select()
    .from(r)
    .where(eq(r.missionId, id))
    .orderBy(desc(r.startedAt))
    .limit(60);
  return rows.map(runView);
}

/** Prospects livrés par la mission qui attendent une décision humaine. */
export async function reviewQueue(tx: Transaction, id: string, ownerOnly: string | null) {
  await missionOr404(tx, id, ownerOnly);
  const p = schema.prospects;
  const r = schema.missionRuns;
  const rows = await tx
    .select({
      id: p.id,
      name: p.displayName,
      city: p.city,
      countryCode: p.countryCode,
      score: p.score,
      reasons: p.scoreReasons,
    })
    .from(p)
    .innerJoin(r, and(eq(r.campaignId, p.campaignId), eq(r.missionId, id)))
    .leftJoin(
      schema.todayActions,
      and(
        eq(schema.todayActions.prospectId, p.id),
        inArray(schema.todayActions.action, ['approved', 'rejected']),
      ),
    )
    .where(and(sql`${p.deliveredAt} is not null`, isNull(schema.todayActions.id)))
    .orderBy(sql`${p.score} desc nulls last`)
    .limit(200);
  return rows.map(({ reasons, ...x }) => ({
    ...x,
    reason: (reasons as { finding?: string }[])[0]?.finding ?? null,
  }));
}

export async function decideReview(
  tx: Transaction,
  o: Who,
  missionId: string,
  ownerOnly: string | null,
  prospectId: string,
  decision: 'approve' | 'reject',
) {
  const queue = await reviewQueue(tx, missionId, ownerOnly);
  if (!queue.some((q) => q.id === prospectId)) throw new AppError('not_found');
  await tx.insert(schema.todayActions).values({
    organizationId: o.orgId,
    prospectId,
    userId: o.userId,
    action: decision === 'approve' ? 'approved' : 'rejected',
  });
  // La livraison n'est annoncée aux outils externes qu'après validation (revue B3).
  if (decision === 'approve') await emitEvent(tx, o.orgId, 'prospect.delivered', { prospectId });
}

/**
 * Un passage (worker). Ne dépasse jamais le plafond ; se met de côté si la file n'est pas
 * traitée ; en cas de quota de recherches simultanées, réessaie au passage suivant.
 */
/**
 * Mode licence : statut de la licence pour une organisation (pays, membres actifs). Absent en
 * SaaS. Une licence en lecture seule ou invalide arrête les passages programmés.
 */
export type MissionLicenseCheck = (
  org: { id: string; countryCode: string },
  activeUsers: number,
) => 'valid' | 'grace' | 'read_only' | 'invalid';

export async function runMission(
  deps: { db: Database; boss: Boss; mode: Mode; license?: MissionLicenseCheck },
  orgId: string,
  missionId: string,
  now = new Date(),
): Promise<'launched' | 'skipped' | 'budget_reached' | 'license_read_only' | 'none'> {
  const m = schema.missions;
  const r = schema.missionRuns;
  const covered = await indexCountries(deps.db);
  const prepared = await withTenant(deps.db, { orgId }, async (tx) => {
    const [cur] = await tx.select().from(m).where(eq(m.id, missionId)).for('update');
    if (!cur || cur.status !== 'active' || !cur.nextRunAt || cur.nextRunAt > now || !cur.createdBy)
      return { outcome: 'none' as const };
    const schedule = { nextRunAt: nextRun(cur.cadence, now), lastRunAt: now, updatedAt: now };
    const skip = async (code: string, status?: 'budget_reached') => {
      await tx
        .update(m)
        .set({ ...schedule, ...(status ? { status } : {}) })
        .where(eq(m.id, cur.id));
      await tx.insert(r).values({
        organizationId: orgId,
        missionId: cur.id,
        status: 'skipped',
        log: [code],
        finishedAt: now,
      });
    };
    const [busy] = await tx
      .select({ n: count() })
      .from(r)
      .where(and(eq(r.missionId, cur.id), eq(r.status, 'running')));
    if (busy?.n) return { outcome: 'none' as const };
    // Licence expirée (au-delà de la grâce) ou invalide : lecture seule, aucun passage lancé. La
    // mission reste active et reprend d'elle-même quand la licence est renouvelée.
    if (deps.mode === 'license') {
      const [o] = await tx
        .select({ id: schema.organizations.id, countryCode: schema.organizations.countryCode })
        .from(schema.organizations);
      const [members] = await tx.select({ n: count() }).from(schema.members);
      const status = o && deps.license ? deps.license(o, members?.n ?? 0) : 'invalid';
      if (status !== 'valid' && status !== 'grace') {
        await skip('license_read_only');
        return { outcome: 'license_read_only' as const };
      }
    }
    const remaining = Math.floor(cur.creditCap - cur.consumedMc / 1000);
    if (deps.mode === 'saas' && remaining < 1) {
      await skip('budget_reached', 'budget_reached');
      return { outcome: 'budget_reached' as const };
    }
    if (cur.pauseWhenIdle) {
      const p = schema.prospects;
      const [waiting] = await tx
        .select({ n: count() })
        .from(p)
        .innerJoin(r, and(eq(r.campaignId, p.campaignId), eq(r.missionId, cur.id)))
        .where(
          and(
            sql`${p.deliveredAt} is not null`,
            eq(p.stageKey, 'new'),
            sql`not exists (select 1 from today_actions a where a.prospect_id = ${p.id} and a.action in ('contacted', 'skip', 'rejected'))`,
          ),
        );
      if ((waiting?.n ?? 0) >= cur.perRun * 3) {
        await skip('queue_not_processed');
        return { outcome: 'skipped' as const };
      }
    }
    // Défense en profondeur pour les missions enregistrées avant le contrôle (revue M2).
    if (targetsNamedPerson(cur.objective) || targetsNamedPerson(cur.name)) {
      await skip('named_person');
      return { outcome: 'skipped' as const };
    }
    const [org] = await tx.select().from(schema.organizations);
    const spec = missionSpec(cur, org!.countryCode);
    const { plan } = await planFor(tx, now);
    const maxProspects = Math.max(
      5,
      Math.min(cur.perRun, deps.mode === 'saas' ? plan.maxProspectsPerCampaign : cur.perRun),
    );
    const sources = buildCampaignPlan({
      spec,
      mode: deps.mode,
      hasKey: () => false,
      config: {},
      costMode: 'normal',
      maxProspects,
      quality: 'standard',
      indexCountries: covered,
    });
    const [c] = await tx
      .insert(schema.campaigns)
      .values({
        organizationId: orgId,
        createdBy: cur.createdBy,
        name: `${cur.name}`.slice(0, 200),
        promptText: cur.objective,
        prospectingModel: spec.model,
        status: 'awaiting_confirmation',
        maxProspects,
        estimate: sources.estimate,
        sources: sources.sources,
      })
      .returning({ id: schema.campaigns.id });
    await tx.insert(schema.targetProfiles).values({
      organizationId: orgId,
      campaignId: c!.id,
      version: 1,
      spec: { ...spec, _meta: null },
      prospectKinds: spec.kinds,
      countries: spec.countries,
      confirmedByUser: true,
    });
    const [run] = await tx
      .insert(r)
      .values({ organizationId: orgId, missionId: cur.id, campaignId: c!.id, status: 'running' })
      .returning({ id: r.id });
    await tx.update(m).set(schedule).where(eq(m.id, cur.id));
    return {
      outcome: 'launched' as const,
      campaignId: c!.id,
      runId: run!.id,
      userId: cur.createdBy,
      plan,
      budget: Math.min(remaining, maxProspects),
    };
  });
  if (prepared.outcome !== 'launched') return prepared.outcome;
  try {
    await launchCampaign(deps.boss, deps.db, {
      orgId,
      userId: prepared.userId,
      campaignId: prepared.campaignId,
      mode: deps.mode,
      plan: prepared.plan,
      budgetCredits: deps.mode === 'saas' ? prepared.budget : undefined,
    });
    return 'launched';
  } catch (err) {
    if (!isAppError(err)) throw err;
    await withTenant(deps.db, { orgId }, async (tx) => {
      await tx
        .update(r)
        .set({ status: 'skipped', log: [err.code], finishedAt: new Date() })
        .where(eq(r.id, prepared.runId));
      await tx
        .update(schema.campaigns)
        .set({ status: 'cancelled', finishedAt: new Date() })
        .where(eq(schema.campaigns.id, prepared.campaignId));
    });
    return 'skipped';
  }
}

/** Clôture d'une recherche de mission : bilan du passage, plafond, alerte (worker). */
export async function closeMissionRun(
  tx: Transaction,
  orgId: string,
  campaignId: string,
): Promise<boolean> {
  const r = schema.missionRuns;
  const [run] = await tx
    .select()
    .from(r)
    .where(and(eq(r.campaignId, campaignId), eq(r.status, 'running')))
    .for('update');
  if (!run) return false;
  const [c] = await tx.select().from(schema.campaigns).where(eq(schema.campaigns.id, campaignId));
  if (!c) return false;
  await tx
    .update(r)
    .set({
      status: c.status === 'failed' ? 'failed' : 'done',
      found: c.candidatesCount,
      fresh: c.deliveredCount,
      creditsMc: c.consumedMc,
      finishedAt: new Date(),
      log: [`sources:${c.degraded ? 'free' : 'all'}`, `delivered:${c.deliveredCount}`],
    })
    .where(eq(r.id, run.id));
  const m = schema.missions;
  const [after] = await tx
    .update(m)
    .set({ consumedMc: sql`${m.consumedMc} + ${c.consumedMc}`, updatedAt: new Date() })
    .where(eq(m.id, run.missionId))
    .returning();
  if (after && after.consumedMc >= after.creditCap * 1000 && after.status === 'active')
    await tx.update(m).set({ status: 'budget_reached' }).where(eq(m.id, after.id));
  if (after?.createdBy && c.deliveredCount > 0)
    await tx.insert(schema.notifications).values({
      organizationId: orgId,
      userId: after.createdBy,
      title: `${after.name} : ${c.deliveredCount} nouveaux prospects`.slice(0, 200),
      link: `/missions/${after.id}`,
    });
  await emitEvent(tx, orgId, 'mission.run_completed', {
    missionId: run.missionId,
    runId: run.id,
    delivered: c.deliveredCount,
  });
  return true;
}
