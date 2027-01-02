/** File « Aujourd'hui » : qui contacter, pourquoi, dans quel ordre. */
import { AppError, type SignalKey } from '@scoutra/core';
import { allowedChannelsOf } from '@scoutra/agents';
import { patchProspect, type Actor } from '@scoutra/crm';
import { and, desc, eq, gte, inArray, isNull, schema, sql, type Transaction } from '@scoutra/db';
import { z } from 'zod';

export const todayActionSchema = z
  .object({
    action: z.enum(['contacted', 'snooze', 'skip']),
    reason: z.string().trim().max(200).optional(),
  })
  .strict();

const SIGNAL_WEIGHT: Partial<Record<SignalKey, number>> = {
  public_request: 1,
  public_tender: 0.9,
  new_company: 0.8,
  new_location: 0.8,
  funding: 0.8,
  hiring: 0.7,
  new_domain: 0.6,
  no_website: 0.5,
  new_listing: 0.5,
  outdated_website: 0.4,
};

const SIGNAL_LABEL: Record<string, { fr: string; en: string }> = {
  public_request: { fr: 'Demande publiée', en: 'Public request' },
  public_tender: { fr: 'Appel d’offres', en: 'Public tender' },
  new_company: { fr: 'Entreprise récente', en: 'Newly created company' },
  new_location: { fr: 'Nouvel établissement', en: 'New location' },
  funding: { fr: 'Levée de fonds', en: 'Funding' },
  hiring: { fr: 'Recrute', en: 'Hiring' },
  new_domain: { fr: 'Nouveau domaine', en: 'New domain' },
  no_website: { fr: 'Pas de site web', en: 'No website' },
  new_listing: { fr: 'Nouveau dans l’index', en: 'New in the index' },
  outdated_website: { fr: 'Site vieillissant', en: 'Outdated website' },
};

/** Priorité = adéquation (score) × fraîcheur × force du signal, sur 100. */
export function priorityOf(score: number | null, signals: string[], ageDays: number): number {
  const strength = Math.max(0, ...signals.map((s) => SIGNAL_WEIGHT[s as SignalKey] ?? 0.3));
  const freshness = Math.max(0, 1 - ageDays / 30);
  return Math.round((score ?? 50) * 0.6 + strength * 25 + freshness * 15);
}

export async function todayQueue(
  tx: Transaction,
  actor: Actor,
  o: { locale: 'fr' | 'en'; limit: number; now?: Date },
) {
  const now = o.now ?? new Date();
  const p = schema.prospects;
  const rows = await tx
    .select()
    .from(p)
    .where(
      and(
        sql`${p.deliveredAt} is not null`,
        sql`${p.status} <> 'suppressed'`,
        eq(p.stageKey, 'new'),
        sql`${p.qualification} <> 'disqualified'`,
        actor.ownerOnly ? eq(p.ownerUserId, actor.ownerOnly) : undefined,
        // Traité, écarté, reporté à plus tard ou rejeté à la validation : sorti de la file.
        sql`not exists (select 1 from today_actions a where a.prospect_id = ${p.id}
              and (a.action in ('contacted', 'skip', 'rejected')
                or (a.action = 'snooze' and a.until > ${now})))`,
        // Mission avec validation humaine : seulement les prospects approuvés.
        sql`(not exists (select 1 from mission_runs r join missions m on m.id = r.mission_id
              where r.campaign_id = ${p.campaignId} and m.validate_prospects)
            or exists (select 1 from today_actions a where a.prospect_id = ${p.id}
              and a.action = 'approved'))`,
      ),
    )
    .orderBy(sql`${p.score} desc nulls last`, desc(p.deliveredAt))
    .limit(200);
  const ids = rows.map((r) => r.id);
  const campaigns = [...new Set(rows.map((r) => r.campaignId).filter((c): c is string => !!c))];
  const evidence = ids.length
    ? await tx
        .select()
        .from(schema.evidence)
        .where(
          and(
            inArray(schema.evidence.prospectId, ids),
            sql`${schema.evidence.fieldPath} like 'signals.%'`,
          ),
        )
    : [];
  const messages = ids.length
    ? await tx
        .select()
        .from(schema.messages)
        .where(
          and(
            inArray(schema.messages.prospectId, ids),
            inArray(schema.messages.status, ['draft', 'to_send', 'copied']),
          ),
        )
        .orderBy(desc(schema.messages.createdAt))
    : [];
  const missionRows = campaigns.length
    ? await tx
        .select({
          campaignId: schema.missionRuns.campaignId,
          id: schema.missions.id,
          name: schema.missions.name,
        })
        .from(schema.missionRuns)
        .innerJoin(schema.missions, eq(schema.missions.id, schema.missionRuns.missionId))
        .where(inArray(schema.missionRuns.campaignId, campaigns))
    : [];
  const items = rows.map((r) => {
    const signals = evidence.filter((e) => e.prospectId === r.id);
    const keys = signals.map((s) => s.fieldPath.slice('signals.'.length));
    const best = [...signals].sort(
      (a, b) =>
        (SIGNAL_WEIGHT[b.fieldPath.slice(8) as SignalKey] ?? 0) -
        (SIGNAL_WEIGHT[a.fieldPath.slice(8) as SignalKey] ?? 0),
    )[0];
    const type = best?.fieldPath.slice('signals.'.length);
    const label = type ? (SIGNAL_LABEL[type]?.[o.locale] ?? type) : null;
    const message = messages.find((m) => m.prospectId === r.id);
    const mission = missionRows.find((m) => m.campaignId === r.campaignId);
    const channels = allowedChannelsOf(r.channelDecisions);
    const age = r.deliveredAt ? (now.getTime() - r.deliveredAt.getTime()) / 86_400_000 : 30;
    return {
      id: r.id,
      prospectId: r.id,
      name: r.displayName,
      city: r.city,
      countryCode: r.countryCode,
      priority: priorityOf(r.score, keys, age),
      reason:
        label ??
        (o.locale === 'fr'
          ? `Correspond à votre cible (score ${r.score ?? '—'})`
          : `Matches your target (score ${r.score ?? '—'})`),
      signal: type ? { type, label: label!, at: best!.collectedAt } : null,
      channel: message?.channel ?? channels[0] ?? null,
      draft: message ? { subject: message.subject, body: message.body } : null,
      mission: mission ? { id: mission.id, name: mission.name } : null,
    };
  });
  items.sort((a, b) => b.priority - a.priority);
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const [done] = await tx
    .select({ n: sql<string>`count(*)` })
    .from(schema.todayActions)
    .where(
      and(
        eq(schema.todayActions.action, 'contacted'),
        gte(schema.todayActions.createdAt, dayStart),
        eq(schema.todayActions.userId, actor.userId),
      ),
    );
  const alerts = await tx
    .select()
    .from(schema.notifications)
    .where(and(eq(schema.notifications.userId, actor.userId), isNull(schema.notifications.readAt)))
    .orderBy(desc(schema.notifications.createdAt))
    .limit(5);
  return {
    items: items.slice(0, o.limit),
    total: items.length,
    doneToday: Number(done?.n ?? 0),
    generatedAt: now,
    alerts: alerts.map((a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
      at: a.createdAt,
      href: a.link,
    })),
  };
}

export async function todayAction(
  tx: Transaction,
  actor: Actor,
  prospectId: string,
  input: z.infer<typeof todayActionSchema>,
) {
  const p = schema.prospects;
  const [pr] = await tx
    .select({ id: p.id })
    .from(p)
    .where(
      and(eq(p.id, prospectId), actor.ownerOnly ? eq(p.ownerUserId, actor.ownerOnly) : undefined),
    );
  if (!pr) throw new AppError('not_found');
  await tx.insert(schema.todayActions).values({
    organizationId: actor.orgId,
    prospectId,
    userId: actor.userId,
    action: input.action,
    reason: input.reason,
    until: input.action === 'snooze' ? new Date(Date.now() + 20 * 3_600_000) : null,
  });
  if (input.action === 'contacted')
    await patchProspect(tx, actor, prospectId, { stage: 'contacted' });
}
