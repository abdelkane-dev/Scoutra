import { z } from 'zod';
import { dataScope } from '@scoutra/auth';
import { and, desc, eq, schema, withTenant } from '@scoutra/db';
import { LOCALE_COOKIE, negotiateLocale } from '@scoutra/i18n';
import { campaignInputSchema, createCampaign } from '@scoutra/platform';
import { campaignView, scopeOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';
import { apiRoute, json } from '@/server/http';
import { parseQuery } from '@/server/query';
import { getBoss } from '@/server/queue';

export const dynamic = 'force-dynamic';

const STATUSES = [
  'interpreting',
  'awaiting_confirmation',
  'running',
  'cancelling',
  'cancelled',
  'completed',
  'failed',
] as const;

const listQuery = z
  .object({
    status: z.enum(STATUSES).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).max(10_000).default(0),
  })
  .strict();

/** Liste des campagnes (membre : les siennes ; chef d'équipe, admin, lecture seule : toutes). */
export const GET = apiRoute({ action: 'campaign:read' }, async ({ req, ctx }) => {
  const q = parseQuery(req, listQuery);
  const owner = scopeOf(ctx, dataScope(ctx.role));
  const db = await appDb();
  const rows = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
    tx
      .select()
      .from(schema.campaigns)
      .where(
        and(
          owner ? eq(schema.campaigns.createdBy, owner) : undefined,
          q.status ? eq(schema.campaigns.status, q.status) : undefined,
        ),
      )
      .orderBy(desc(schema.campaigns.createdAt))
      .limit(q.limit + 1)
      .offset(q.offset),
  );
  return json({
    items: rows.slice(0, q.limit).map(campaignView),
    nextOffset: rows.length > q.limit ? q.offset + q.limit : null,
  });
});

/** Crée une campagne et lance l'interprétation (texte libre → fiche de cible + estimation). */
export const POST = apiRoute(
  { action: 'campaign:write', body: campaignInputSchema, rateLimit: { max: 20, windowMs: 60_000 } },
  async ({ req, body, ctx }) => {
    const locale = negotiateLocale(
      req.headers.get('accept-language'),
      req.cookies.get(LOCALE_COOKIE)?.value,
    );
    const created = await createCampaign(
      await appDb(),
      await getBoss(),
      {
        orgId: ctx.orgId,
        userId: ctx.user.id,
        mode: getEnv().SCOUTRA_MODE,
        locale: locale === 'en' ? 'en' : 'fr',
      },
      body,
    );
    return json(created, { status: 202 });
  },
);
