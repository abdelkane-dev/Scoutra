/** Points d'entrée de l'API publique v1 : chaque route déclare portée, action et schémas Zod. */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { dataScope } from '@scoutra/auth/access';
import { AppError, SIGNAL_KEYS, isoCountrySchema } from '@scoutra/core';
import {
  addSuppression,
  assertUnderLimit,
  listSignals,
  outputProspects,
  patchProspect,
  prospectPatchSchema,
  prospectWhere,
  suppressionInputSchema,
  bulkAction,
  WEBHOOK_EVENTS,
  type Actor,
} from '@scoutra/crm';
import { canOutput } from '@scoutra/connectors';
import { keyedHash } from '@scoutra/crypto';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  lt,
  lte,
  or,
  schema,
  searchPlaces,
  sql,
  walletBalanceMc,
  withTenant,
  writeAudit,
  type Transaction,
} from '@scoutra/db';
import { cancelCampaign, launchCampaign, planFor } from '@scoutra/queue';
import { z } from 'zod';
import { COSTS_MC, assertBalance, charge } from '../billing';
import { MAX_BULK_ITEMS, bulkInputSchema, bulkResults, createBulkJob, getBulkJob } from '../bulk';
import { campaignInputSchema, createCampaign } from '../campaigns';
import { enrichCompany, enrichInputSchema } from '../enrich';
import {
  ATTRIBUTION,
  countIndex,
  decodeCursor,
  encodeCursor,
  fullRecord,
  indexQuerySchema,
  placeCursorSchema,
  previewIndex,
  suppressionFor,
  toPlaceFilters,
  withIndexSlot,
} from '../index-service';
import { createMission, getMission, listMissions, listRuns, missionInputSchema } from '../missions';
import { todayQueue } from '../today';
import { usageSummary } from '../tokens';
import {
  EVENT_SCOPES,
  assertEventScopes,
  createWebhook,
  deleteWebhook,
  listWebhooks,
  webhookInputSchema,
} from '../webhooks';
import { route, type Caller, type Route } from './types';

export const actorFor = (c: Caller): Actor => ({
  orgId: c.orgId,
  userId: c.userId,
  ownerOnly: dataScope(c.role) === 'own' ? c.userId : null,
  canAssign: false,
});

const tenant = (c: Caller) => ({ orgId: c.orgId, userId: c.userId });

/** Journal d'audit des appels sensibles (écriture, lecture de coordonnées). */
export const apiAudit = (
  tx: Transaction,
  c: Caller,
  action: string,
  target?: { type: string; id: string },
  metadata: Record<string, unknown> = {},
) =>
  writeAudit(tx, {
    orgId: c.orgId,
    actorType: 'user',
    actorUserId: c.userId,
    action: `api.${action}`,
    targetType: target?.type,
    targetId: target?.id,
    metadata: { ...metadata, tokenId: c.tokenId },
  });

const idParam = (v: string | undefined) => {
  const r = z.uuid().safeParse(v);
  if (!r.success) throw new AppError('not_found');
  return r.data;
};

const timeCursor = z.object({ at: z.iso.datetime(), id: z.uuid() }).strict();
const page = {
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(300).optional(),
};

function cursorOf(raw: string | undefined) {
  const c = decodeCursor(raw, timeCursor);
  if (c === null)
    throw new AppError('invalid_input', 'curseur', [{ path: 'cursor', code: 'invalid' }]);
  return c;
}

/** Condition « après le curseur » (plus récent d'abord). */
function after(col: unknown, idCol: unknown, c: { at: string; id: string } | undefined) {
  if (!c) return undefined;
  const at = new Date(c.at);
  const t = col as typeof schema.prospects.createdAt;
  const i = idCol as typeof schema.prospects.id;
  return or(
    lt(sql`date_trunc('milliseconds', ${t})`, at),
    and(eq(sql`date_trunc('milliseconds', ${t})`, at), lt(i, c.id)),
  );
}

const nextCursor = (rows: { createdAt: Date; id: string }[], limit: number) => {
  const last = rows[limit - 1];
  return rows.length > limit && last
    ? encodeCursor({ at: last.createdAt.toISOString(), id: last.id })
    : null;
};

const campaignOut = (c: typeof schema.campaigns.$inferSelect) => ({
  id: c.id,
  name: c.name,
  prompt: c.promptText,
  status: c.status,
  quality: c.quality,
  maxProspects: c.maxProspects,
  delivered: c.deliveredCount,
  credits: { reserved: c.reservedMc / 1000, consumed: c.consumedMc / 1000 },
  estimate: c.estimate,
  createdAt: c.createdAt,
  finishedAt: c.finishedAt,
});

async function campaignOr404(tx: Transaction, caller: Caller, id: string) {
  const owner = actorFor(caller).ownerOnly;
  const [c] = await tx
    .select()
    .from(schema.campaigns)
    .where(
      and(eq(schema.campaigns.id, id), owner ? eq(schema.campaigns.createdBy, owner) : undefined),
    );
  if (!c) throw new AppError('not_found');
  return c;
}

const prospectQuery = z
  .object({
    ...page,
    campaignId: z.uuid().optional(),
    country: isoCountrySchema.optional(),
    minScore: z.coerce.number().int().min(0).max(100).optional(),
  })
  .strict();

const indexSearchSchema = z
  .object({
    filters: indexQuerySchema,
    limit: z.int().min(1).max(100).default(25),
    cursor: z.string().max(300).optional(),
  })
  .strict();

export const EVENTS_SETTLE_MS = 60_000;

const cursorKey = (hashKey: Buffer) =>
  createHmac('sha256', hashKey).update('events-cursor').digest();

function sealEventCursor(id: number, orgId: string, hashKey: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', cursorKey(hashKey), iv, { authTagLength: 16 });
  c.setAAD(Buffer.from(orgId));
  const body = Buffer.concat([c.update(String(id)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}

function openEventCursor(raw: string | undefined, orgId: string, hashKey: Buffer): number {
  if (!raw) return 0;
  try {
    const b = Buffer.from(raw, 'base64url');
    const d = createDecipheriv('aes-256-gcm', cursorKey(hashKey), b.subarray(0, 12), {
      authTagLength: 16,
    });
    d.setAAD(Buffer.from(orgId));
    d.setAuthTag(b.subarray(12, 28));
    return Number(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString());
  } catch {
    throw new AppError('invalid_input', 'curseur', [{ path: 'after', code: 'invalid' }]);
  }
}

export const ROUTES: Route[] = [
  route({
    method: 'GET',
    path: '/usage',
    scope: 'usage:read',
    action: 'credits:read',
    summary: 'Crédits et consommation du mois',
    handler: async ({ deps, caller }) =>
      withTenant(deps.db, tenant(caller), async (tx) => ({
        data: {
          balance:
            deps.mode === 'license' ? null : (await walletBalanceMc(tx, caller.orgId)) / 1000,
          ...(await usageSummary(tx)),
        },
      })),
  }),

  // ---- Index ---------------------------------------------------------------------------------
  route({
    method: 'GET',
    path: '/index/count',
    scope: 'index:read',
    action: 'campaign:read',
    summary: 'Nombre d’entreprises correspondant aux filtres (gratuit)',
    query: indexQuerySchema,
    handler: async ({ deps, caller, query }) => ({
      data: await withIndexSlot(caller.orgId, () => countIndex(deps.db, query)),
    }),
  }),
  route({
    method: 'GET',
    path: '/index/preview',
    scope: 'index:read',
    action: 'campaign:read',
    summary: 'Aperçu gratuit (20 fiches, coordonnées masquées)',
    query: indexQuerySchema,
    handler: async ({ deps, caller, query }) =>
      withIndexSlot(caller.orgId, () =>
        withTenant(deps.db, tenant(caller), async (tx) => ({
          data: await previewIndex(deps.db, tx, deps.hashKey, query),
        })),
      ),
  }),
  route({
    method: 'POST',
    path: '/index/search',
    scope: 'index:read',
    action: 'prospect:read',
    spends: true,
    summary: 'Fiches complètes de l’index (0,1 crédit par fiche rendue)',
    body: indexSearchSchema,
    handler: async ({ deps, caller, body, requestId }) => {
      const at = decodeCursor(body.cursor, placeCursorSchema);
      if (at === null)
        throw new AppError('invalid_input', 'curseur', [{ path: 'cursor', code: 'invalid' }]);
      await assertBalance(deps.db, deps.mode, caller.orgId, COSTS_MC.indexRecord);
      const rows = await withIndexSlot(caller.orgId, () =>
        searchPlaces(deps.db, toPlaceFilters(body.filters), { limit: body.limit, after: at }),
      );
      const last = rows.at(-1);
      return withTenant(deps.db, tenant(caller), async (tx) => {
        const sup = await suppressionFor(tx, deps.hashKey, rows);
        const items = rows
          .filter((r) => !sup.domain(r.websiteDomain))
          .map((r) => fullRecord(r, caller.countryCode, sup));
        const cost = await charge(tx, deps.mode, {
          orgId: caller.orgId,
          amountMc: items.length * COSTS_MC.indexRecord,
          key: `api:index:${requestId}`,
          refType: 'api_token',
          refId: caller.tokenId,
        });
        if (items.length)
          await apiAudit(tx, caller, 'index_searched', undefined, { records: items.length });
        return {
          creditsMc: cost,
          data: {
            items,
            nextCursor:
              last && rows.length === body.limit
                ? encodeCursor({ confidence: last.confidence, id: last.id })
                : null,
            credits: cost / 1000,
            attribution: [ATTRIBUTION],
          },
        };
      });
    },
  }),

  // ---- Enrichissement -------------------------------------------------------------------------
  route({
    method: 'POST',
    path: '/companies/enrich',
    scope: 'index:read',
    action: 'prospect:read',
    spends: true,
    summary:
      'Enrichit une entreprise (0,1 crédit ; 1 si une coordonnée vérifiée est trouvée sur son site)',
    body: enrichInputSchema,
    handler: async ({ deps, caller, body, requestId }) => {
      await assertBalance(
        deps.db,
        deps.mode,
        caller.orgId,
        body.deep ? COSTS_MC.enrichedCompany : COSTS_MC.indexRecord,
      );
      const r = await enrichCompany(
        deps.db,
        {
          orgId: caller.orgId,
          senderCountry: caller.countryCode,
          hashKey: deps.hashKey,
          readSite: deps.readSite,
          verify: deps.verify,
        },
        body,
      );
      return withTenant(deps.db, tenant(caller), async (tx) => {
        const cost = await charge(tx, deps.mode, {
          orgId: caller.orgId,
          amountMc: r.costMc,
          key: `api:enrich:${requestId}`,
          refType: 'api_token',
          refId: caller.tokenId,
        });
        if (r.matched) await apiAudit(tx, caller, 'company_enriched');
        return {
          creditsMc: cost,
          data: {
            matched: r.matched,
            company: r.company,
            website: r.website,
            credits: cost / 1000,
          },
        };
      });
    },
  }),
  route({
    method: 'POST',
    path: '/bulk/enrich',
    scope: 'index:read',
    action: 'prospect:write',
    spends: true,
    summary: `Enrichissement en masse asynchrone (${MAX_BULK_ITEMS} lignes au plus)`,
    body: bulkInputSchema,
    handler: async ({ deps, caller, body }) => {
      await assertBalance(deps.db, deps.mode, caller.orgId, COSTS_MC.indexRecord);
      const job = await createBulkJob(deps.db, await deps.boss(), tenant(caller), body);
      await withTenant(deps.db, tenant(caller), (tx) =>
        apiAudit(
          tx,
          caller,
          'bulk_created',
          { type: 'bulk_job', id: job.id },
          { items: job.total },
        ),
      );
      return { status: 202, data: job };
    },
  }),
  route({
    method: 'GET',
    path: '/bulk/:id',
    scope: 'index:read',
    action: 'prospect:read',
    summary: 'État d’un traitement en masse',
    handler: async ({ deps, caller, params }) => ({
      data: await getBulkJob(deps.db, caller.orgId, idParam(params.id)),
    }),
  }),
  route({
    method: 'GET',
    path: '/bulk/:id/results',
    scope: 'index:read',
    action: 'prospect:read',
    summary: 'Résultats d’un traitement en masse (paginés)',
    query: z.object(page).strict(),
    handler: async ({ deps, caller, params, query }) => {
      const at = decodeCursor(query.cursor, z.object({ p: z.int().min(0) }).strict());
      if (at === null) throw new AppError('invalid_input', 'curseur');
      const r = await bulkResults(deps.db, deps.keyring, caller.orgId, idParam(params.id), {
        after: at ? at.p : -1,
        limit: query.limit,
        hashKey: deps.hashKey,
      });
      return {
        data: { items: r.items, nextCursor: r.next === null ? null : encodeCursor({ p: r.next }) },
      };
    },
  }),

  // ---- Campagnes ------------------------------------------------------------------------------
  route({
    method: 'POST',
    path: '/campaigns',
    scope: 'missions:write',
    action: 'campaign:write',
    summary: 'Crée une recherche (interprétation puis estimation ; lancement séparé)',
    body: campaignInputSchema,
    handler: async ({ deps, caller, body, locale }) => {
      const created = await createCampaign(
        deps.db,
        await deps.boss(),
        { ...tenant(caller), mode: deps.mode, locale },
        body,
      );
      await withTenant(deps.db, tenant(caller), (tx) =>
        apiAudit(tx, caller, 'campaign_created', { type: 'campaign', id: created.id }),
      );
      return { status: 202, data: created };
    },
  }),
  route({
    method: 'GET',
    path: '/campaigns',
    scope: 'missions:read',
    action: 'campaign:read',
    summary: 'Recherches, de la plus récente à la plus ancienne',
    query: z.object(page).strict(),
    handler: async ({ deps, caller, query }) => {
      const t = schema.campaigns;
      const owner = actorFor(caller).ownerOnly;
      const rows = await withTenant(deps.db, tenant(caller), (tx) =>
        tx
          .select()
          .from(t)
          .where(
            and(
              owner ? eq(t.createdBy, owner) : undefined,
              after(t.createdAt, t.id, cursorOf(query.cursor)),
            ),
          )
          .orderBy(desc(sql`date_trunc('milliseconds', ${t.createdAt})`), desc(t.id))
          .limit(query.limit + 1),
      );
      return {
        data: {
          items: rows.slice(0, query.limit).map(campaignOut),
          nextCursor: nextCursor(rows, query.limit),
        },
      };
    },
  }),
  route({
    method: 'GET',
    path: '/campaigns/:id',
    scope: 'missions:read',
    action: 'campaign:read',
    summary: 'Suivi d’une recherche',
    handler: async ({ deps, caller, params }) =>
      withTenant(deps.db, tenant(caller), async (tx) => ({
        data: campaignOut(await campaignOr404(tx, caller, idParam(params.id))),
      })),
  }),
  route({
    method: 'POST',
    path: '/campaigns/:id/launch',
    scope: 'missions:write',
    action: 'campaign:write',
    spends: true,
    summary: 'Lance une recherche en attente de confirmation (réserve les crédits)',
    body: z.object({ budgetCredits: z.int().min(1).max(1_000_000).optional() }).strict(),
    handler: async ({ deps, caller, params, body }) => {
      const id = idParam(params.id);
      const plan = await withTenant(deps.db, tenant(caller), async (tx) => {
        await campaignOr404(tx, caller, id);
        return (await planFor(tx, new Date())).plan;
      });
      const r = await launchCampaign(await deps.boss(), deps.db, {
        ...tenant(caller),
        campaignId: id,
        mode: deps.mode,
        plan,
        budgetCredits: body.budgetCredits,
      });
      await withTenant(deps.db, tenant(caller), (tx) =>
        apiAudit(tx, caller, 'campaign_launched', { type: 'campaign', id }),
      );
      return { status: 202, data: { id, status: 'running', reservedCredits: r.reservedMc / 1000 } };
    },
  }),
  route({
    method: 'POST',
    path: '/campaigns/:id/cancel',
    scope: 'missions:write',
    action: 'campaign:write',
    summary: 'Annule une recherche (le non consommé est remboursé)',
    handler: async ({ deps, caller, params }) => {
      const id = idParam(params.id);
      await withTenant(deps.db, tenant(caller), (tx) => campaignOr404(tx, caller, id));
      await cancelCampaign(await deps.boss(), deps.db, { ...tenant(caller), campaignId: id });
      return { status: 202, data: { id, status: 'cancelling' } };
    },
  }),

  // ---- Missions et file du jour ----------------------------------------------------------------
  route({
    method: 'GET',
    path: '/missions',
    scope: 'missions:read',
    action: 'campaign:read',
    summary: 'Missions',
    handler: async ({ deps, caller }) =>
      withTenant(deps.db, tenant(caller), async (tx) => ({
        data: { items: await listMissions(tx, actorFor(caller).ownerOnly) },
      })),
  }),
  route({
    method: 'POST',
    path: '/missions',
    scope: 'missions:write',
    action: 'campaign:write',
    spends: true,
    summary: 'Crée une mission (premier passage immédiat, plafond de crédits obligatoire)',
    body: missionInputSchema,
    handler: async ({ deps, caller, body }) =>
      withTenant(deps.db, tenant(caller), async (tx) => ({
        status: 201,
        data: await createMission(tx, { ...tenant(caller), mode: deps.mode }, body),
      })),
  }),
  route({
    method: 'GET',
    path: '/missions/:id',
    scope: 'missions:read',
    action: 'campaign:read',
    summary: 'Mission et passages récents',
    handler: async ({ deps, caller, params }) => {
      const id = idParam(params.id);
      return withTenant(deps.db, tenant(caller), async (tx) => {
        const owner = actorFor(caller).ownerOnly;
        return {
          data: {
            ...(await getMission(tx, id, owner)),
            runs: await listRuns(tx, id, owner),
          },
        };
      });
    },
  }),
  route({
    method: 'GET',
    path: '/today',
    scope: 'prospects:read',
    action: 'prospect:read',
    summary: 'File du jour : qui contacter et pourquoi',
    query: z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) }).strict(),
    handler: async ({ deps, caller, query, locale }) =>
      withTenant(deps.db, tenant(caller), async (tx) => {
        const queue = await todayQueue(tx, actorFor(caller), { locale, limit: query.limit });
        const rows = queue.items.length
          ? await tx
              .select()
              .from(schema.prospects)
              .where(sql`${schema.prospects.id} in ${queue.items.map((i) => i.prospectId)}`)
          : [];
        // Droits des sources : la file exposée à l'extérieur n'a que les champs redistribuables.
        const out = await outputProspects(tx, rows, {
          orgId: caller.orgId,
          channel: 'api',
          keyring: deps.keyring,
        });
        const allowed = new Map(out.items.map((i) => [i.id, i]));
        return {
          data: {
            items: queue.items.flatMap((i) => {
              const p = allowed.get(i.prospectId);
              return p
                ? [{ prospect: p, priority: i.priority, reason: i.reason, mission: i.mission }]
                : [];
            }),
            doneToday: queue.doneToday,
          },
        };
      }),
  }),

  // ---- Prospects et signaux -------------------------------------------------------------------
  route({
    method: 'GET',
    path: '/prospects',
    scope: 'prospects:read',
    action: 'prospect:read',
    summary: 'Prospects livrés (champs autorisés par les sources seulement)',
    query: prospectQuery,
    handler: async ({ deps, caller, query }) => {
      const p = schema.prospects;
      return withTenant(deps.db, tenant(caller), async (tx) => {
        const rows = await tx
          .select()
          .from(p)
          .where(
            and(
              prospectWhere(actorFor(caller), {
                campaignId: query.campaignId,
                countries: query.country ? [query.country] : undefined,
                minScore: query.minScore,
              }),
              after(p.createdAt, p.id, cursorOf(query.cursor)),
            ),
          )
          .orderBy(desc(sql`date_trunc('milliseconds', ${p.createdAt})`), desc(p.id))
          .limit(query.limit + 1);
        const out = await outputProspects(tx, rows.slice(0, query.limit), {
          orgId: caller.orgId,
          channel: 'api',
          keyring: deps.keyring,
        });
        if (out.items.some((i) => i.contacts.length))
          await apiAudit(tx, caller, 'contacts_viewed', undefined, { prospects: out.items.length });
        return { data: { ...out, nextCursor: nextCursor(rows, query.limit) } };
      });
    },
  }),
  route({
    method: 'GET',
    path: '/prospects/:id',
    scope: 'prospects:read',
    action: 'prospect:read',
    summary: 'Fiche d’un prospect',
    handler: async ({ deps, caller, params }) => {
      const id = idParam(params.id);
      const p = schema.prospects;
      return withTenant(deps.db, tenant(caller), async (tx) => {
        const [row] = await tx
          .select()
          .from(p)
          .where(and(prospectWhere(actorFor(caller), {}), eq(p.id, id)));
        const out = await outputProspects(tx, row ? [row] : [], {
          orgId: caller.orgId,
          channel: 'api',
          keyring: deps.keyring,
        });
        if (!out.items[0]) throw new AppError('not_found');
        if (out.items[0].contacts.length)
          await apiAudit(tx, caller, 'contacts_viewed', { type: 'prospect', id });
        return { data: out.items[0] };
      });
    },
  }),
  route({
    method: 'PATCH',
    path: '/prospects/:id',
    scope: 'prospects:write',
    action: 'prospect:write',
    summary: 'Étape, valeur, qualification ou note',
    body: prospectPatchSchema,
    handler: async ({ deps, caller, params, body }) => {
      const id = idParam(params.id);
      return withTenant(deps.db, tenant(caller), async (tx) => {
        const p = await patchProspect(tx, actorFor(caller), id, body);
        await apiAudit(tx, caller, 'prospect_updated', { type: 'prospect', id });
        return {
          data: {
            id,
            stage: p.stageKey,
            qualification: p.qualification,
            valueAmount: p.valueAmount,
          },
        };
      });
    },
  }),
  route({
    method: 'GET',
    path: '/signals',
    scope: 'prospects:read',
    action: 'signal:read',
    summary: 'Signaux d’achat collectés',
    query: z
      .object({
        type: z.enum(SIGNAL_KEYS).optional(),
        days: z.coerce.number().int().min(1).max(365).default(30),
        limit: z.coerce.number().int().min(1).max(200).default(100),
      })
      .strict(),
    handler: async ({ deps, caller, query }) =>
      withTenant(deps.db, tenant(caller), async (tx) => {
        const rows = await listSignals(tx, actorFor(caller), {
          types: query.type ? [query.type] : undefined,
          days: query.days,
          limit: query.limit,
        });
        const ids = [...new Set(rows.map((r) => r.prospectId))];
        const prospects = ids.length
          ? await tx
              .select()
              .from(schema.prospects)
              .where(sql`${schema.prospects.id} in ${ids}`)
          : [];
        const out = await outputProspects(tx, prospects, {
          orgId: caller.orgId,
          channel: 'api',
          keyring: deps.keyring,
          includeContacts: false,
        });
        const names = new Map(out.items.map((i) => [i.id, i.name]));
        // Seuls les signaux d'une source redistribuable, sur une fiche redistribuable.
        return {
          data: {
            items: rows
              .filter((r) => canOutput(r.source, 'api') && names.has(r.prospectId))
              .map((r) => ({ ...r, prospectName: names.get(r.prospectId)! })),
          },
        };
      }),
  }),

  // ---- Listes et oppositions ------------------------------------------------------------------
  route({
    method: 'GET',
    path: '/lists',
    scope: 'prospects:read',
    action: 'prospect:read',
    summary: 'Listes de prospects',
    handler: async ({ deps, caller }) =>
      withTenant(deps.db, tenant(caller), async (tx) => ({
        data: {
          items: await tx
            .select({
              id: schema.prospectLists.id,
              name: schema.prospectLists.name,
              size: count(schema.prospectListItems.id),
            })
            .from(schema.prospectLists)
            .leftJoin(
              schema.prospectListItems,
              eq(schema.prospectListItems.listId, schema.prospectLists.id),
            )
            .groupBy(schema.prospectLists.id)
            .orderBy(asc(schema.prospectLists.name)),
        },
      })),
  }),
  route({
    method: 'POST',
    path: '/lists',
    scope: 'lists:write',
    action: 'prospect:write',
    summary: 'Crée une liste',
    body: z.object({ name: z.string().trim().min(1).max(120) }).strict(),
    handler: async ({ deps, caller, body }) =>
      withTenant(deps.db, tenant(caller), async (tx) => {
        await assertUnderLimit(tx, caller.orgId, 'lists', caller.userId);
        const [r] = await tx
          .insert(schema.prospectLists)
          .values({ organizationId: caller.orgId, name: body.name, createdBy: caller.userId })
          .onConflictDoNothing()
          .returning();
        if (!r) throw new AppError('conflict', 'nom déjà utilisé');
        await apiAudit(tx, caller, 'list_created', { type: 'list', id: r.id });
        return { status: 201, data: { id: r.id, name: r.name, size: 0 } };
      }),
  }),
  route({
    method: 'POST',
    path: '/lists/:id/prospects',
    scope: 'lists:write',
    action: 'prospect:write',
    summary: 'Ajoute des prospects à une liste',
    body: z.object({ prospectIds: z.array(z.uuid()).min(1).max(500) }).strict(),
    handler: async ({ deps, caller, params, body }) => {
      const listId = idParam(params.id);
      return withTenant(deps.db, tenant(caller), async (tx) => ({
        data: await bulkAction(tx, actorFor(caller), {
          ids: body.prospectIds,
          action: { type: 'add_to_list', listId },
        }),
      }));
    },
  }),
  // ---- Événements (abonnement par interrogation : Zapier, Make, agents) -----------------------
  route({
    method: 'GET',
    path: '/events',
    scope: 'prospects:read',
    action: 'prospect:read_all',
    summary: 'Journal des événements (identifiants seulement), du plus ancien au plus récent',
    query: z
      .object({
        after: z.string().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(25),
        type: z.enum(WEBHOOK_EVENTS).optional(),
      })
      .strict(),
    handler: async ({ deps, caller, query }) => {
      // Seuls les types dont la clé possède la portée de lecture (comme les webhooks).
      const types = WEBHOOK_EVENTS.filter(
        (t) => caller.scopes.includes(EVENT_SCOPES[t]) && (!query.type || query.type === t),
      );
      const e = schema.domainEvents;
      const after = openEventCursor(query.after, caller.orgId, deps.hashKey);
      // Un événement dont la transaction se termine tard porte un numéro plus petit : on ne sert
      // que les événements stabilisés pour que le curseur ne le saute pas.
      const settled = new Date(Date.now() - EVENTS_SETTLE_MS);
      return withTenant(deps.db, tenant(caller), async (tx) => {
        const rows = types.length
          ? await tx
              .select()
              .from(e)
              .where(and(gt(e.id, after), inArray(e.type, types), lte(e.occurredAt, settled)))
              .orderBy(asc(e.id))
              .limit(query.limit)
          : [];
        return {
          data: {
            items: rows.map((r) => ({
              // Ni le numéro global ni le volume des autres clients ne sont visibles.
              id: keyedHash(`${caller.orgId}.${r.id}`, deps.hashKey, 'event-id').slice(0, 32),
              type: r.type,
              prospectId: r.subjectId,
              data: r.data,
              occurredAt: r.occurredAt,
            })),
            nextAfter: rows.length
              ? sealEventCursor(rows.at(-1)!.id, caller.orgId, deps.hashKey)
              : (query.after ?? null),
          },
        };
      });
    },
  }),

  // ---- Webhooks (utilisés par les déclencheurs n8n) ------------------------------------------
  route({
    method: 'GET',
    path: '/webhooks',
    scope: 'webhooks:manage',
    action: 'integration:manage',
    summary: 'Webhooks de l’organisation',
    handler: async ({ deps, caller }) =>
      withTenant(deps.db, tenant(caller), async (tx) => ({
        data: { items: await listWebhooks(tx) },
      })),
  }),
  route({
    method: 'POST',
    path: '/webhooks',
    scope: 'webhooks:manage',
    action: 'integration:manage',
    summary: 'Abonne une adresse HTTPS à des événements (secret montré une fois)',
    body: webhookInputSchema,
    handler: async ({ deps, caller, body }) => {
      // Recevoir des fiches exige la portée de lecture correspondante (revue H2).
      assertEventScopes(caller.scopes, body.events);
      return withTenant(deps.db, tenant(caller), async (tx) => ({
        status: 201,
        data: await createWebhook(
          tx,
          { ...tenant(caller), keyring: deps.keyring, mode: deps.mode, tokenId: caller.tokenId },
          body,
        ),
      }));
    },
  }),
  route({
    method: 'DELETE',
    path: '/webhooks/:id',
    scope: 'webhooks:manage',
    action: 'integration:manage',
    summary: 'Supprime un abonnement',
    handler: async ({ deps, caller, params }) => {
      const id = idParam(params.id);
      return withTenant(deps.db, tenant(caller), async (tx) => {
        await deleteWebhook(tx, tenant(caller), id);
        return { data: { id, deleted: true } };
      });
    },
  }),
  route({
    method: 'POST',
    path: '/suppressions',
    scope: 'suppressions:write',
    action: 'prospect:write',
    summary: 'Enregistre une opposition (email ou téléphone ; domaine : rôle administrateur)',
    body: suppressionInputSchema,
    handler: async ({ deps, caller, body }) => {
      const canManageDomains = caller.role === 'owner' || caller.role === 'admin';
      return withTenant(deps.db, tenant(caller), async (tx) => {
        const r = await addSuppression(
          tx,
          { ...tenant(caller), hashKey: deps.hashKey, canManageDomains },
          body,
        );
        return { status: r.duplicate ? 200 : 201, data: r };
      });
    },
  }),
];
