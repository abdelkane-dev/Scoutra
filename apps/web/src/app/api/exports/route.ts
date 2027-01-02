import { z } from 'zod';
import {
  exportLogFilters,
  memberNames,
  notSuppressed,
  outputProspects,
  prospectWhere,
  savedFiltersSchema,
  toCsv,
  toXlsx,
} from '@scoutra/crm';
import {
  and,
  desc,
  eq,
  inArray,
  schema,
  sql,
  withTenant,
  writeAudit,
  type Transaction,
} from '@scoutra/db';
import { reverifyStale } from '@scoutra/platform';
import { actorOf, cryptoKeys } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';
import { platformDeps } from '@/server/platform';

export const dynamic = 'force-dynamic';

const MAX_ROWS = 5000;

/** Historique des exports de l'organisation. */
export const GET = apiRoute({ action: 'prospect:export' }, async ({ ctx }) => {
  const db = await appDb();
  const out = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, async (tx) => {
    const names = await memberNames(tx);
    const rows = await tx
      .select()
      .from(schema.exportLogs)
      .orderBy(desc(schema.exportLogs.createdAt))
      .limit(100);
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      format: r.format,
      rows: r.rows,
      by: r.userId ? (names.get(r.userId)?.name ?? null) : null,
      at: r.createdAt,
      filters: r.filters,
    }));
  });
  return json({ items: out });
});

/**
 * Export CSV ou XLSX (`format`) des prospects LIVRÉS correspondant aux critères (5 000 lignes au plus). Formules
 * neutralisées ; coordonnées seulement pour les canaux autorisés par le garde-fou ; prospects en opposition exclus ;
 * journalisé (sans le texte de recherche libre).
 */
export const POST = apiRoute(
  {
    action: 'prospect:export',
    body: z
      .object({
        name: z.string().trim().min(1).max(120),
        filters: savedFiltersSchema.default({}),
        listId: z.uuid().optional(),
        includeContacts: z.boolean().default(true),
        format: z.enum(['csv', 'xlsx']).default('csv'),
      })
      .strict(),
    rateLimit: { max: 10, windowMs: 60_000 },
  },
  async ({ body, ctx }) => {
    const actor = actorOf(ctx);
    const { keyring } = cryptoKeys();
    const db = await appDb();
    const p = schema.prospects;
    const select = (tx: Transaction) =>
      tx
        .select()
        .from(p)
        .where(
          and(
            prospectWhere(actor, body.filters),
            notSuppressed(),
            body.listId
              ? inArray(
                  p.id,
                  tx
                    .select({ id: schema.prospectListItems.prospectId })
                    .from(schema.prospectListItems)
                    .where(eq(schema.prospectListItems.listId, body.listId)),
                )
              : undefined,
          ),
        )
        .orderBy(sql`${p.score} desc nulls last`)
        .limit(MAX_ROWS);
    // Fraîcheur : revérification hors transaction (réseau) avant de sortir les coordonnées.
    if (body.includeContacts) {
      const ids = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, async (tx) =>
        (await select(tx)).map((r) => r.id),
      );
      const { verify } = await platformDeps();
      await reverifyStale(db, { orgId: ctx.orgId, keyring, verify: verify!, prospectIds: ids });
    }
    const file = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, async (tx) => {
      const rows = await select(tx);
      const names = await memberNames(tx);
      // Droits des sources : chaque champ exporté a une preuve d'une source exportable.
      const { items, restricted } = await outputProspects(tx, rows, {
        orgId: ctx.orgId,
        channel: 'export',
        keyring,
        includeContacts: body.includeContacts,
      });
      const header = [
        'name',
        'kind',
        'country',
        'city',
        'website',
        'score',
        'stage',
        'qualification',
        'owner',
        'email',
        'phone',
        'email_verification',
        'email_checked_at',
        'phone_verification',
        'phone_checked_at',
        'sources',
        'delivered_at',
        'licenses',
      ];
      const data = items.map((r) => [
        r.name,
        r.kind,
        r.countryCode,
        r.city,
        r.website,
        r.score,
        r.stage,
        r.qualification,
        r.ownerUserId ? (names.get(r.ownerUserId)?.name ?? '') : '',
        r.contacts.find((c) => c.channel === 'email')?.value ?? '',
        r.contacts.find((c) => c.channel === 'phone')?.value ?? '',
        r.contacts.find((c) => c.channel === 'email')?.verification ?? '',
        r.contacts.find((c) => c.channel === 'email')?.verifiedAt ?? '',
        r.contacts.find((c) => c.channel === 'phone')?.verification ?? '',
        r.contacts.find((c) => c.channel === 'phone')?.verifiedAt ?? '',
        r.sources.join(' '),
        r.deliveredAt,
        r.attributions.join(' | '),
      ]);
      const [log] = await tx
        .insert(schema.exportLogs)
        .values({
          organizationId: ctx.orgId,
          userId: ctx.user.id,
          name: body.name,
          format: body.format,
          rows: data.length,
          filters: {
            ...exportLogFilters(body.filters),
            listId: body.listId ?? null,
            includeContacts: body.includeContacts,
          },
        })
        .returning();
      await writeAudit(tx, {
        orgId: ctx.orgId,
        actorType: 'user',
        actorUserId: ctx.user.id,
        action: 'prospect.export',
        targetType: 'export',
        targetId: log!.id,
        metadata: { rows: data.length, includeContacts: body.includeContacts },
      });
      return {
        restricted,
        body: body.format === 'xlsx' ? new Uint8Array(toXlsx(header, data)) : toCsv(header, data),
      };
    });
    const filename = `${body.name.replace(/[^\w.-]+/g, '_').slice(0, 60) || 'export'}.${body.format}`;
    return new Response(file.body, {
      status: 200,
      headers: {
        'content-type':
          body.format === 'xlsx'
            ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${filename}"`,
        'cache-control': 'no-store',
        'x-scoutra-restricted': String(file.restricted),
        'x-content-type-options': 'nosniff',
      },
    });
  },
);
