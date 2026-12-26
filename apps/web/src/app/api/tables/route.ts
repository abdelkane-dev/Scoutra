import { withTenant } from '@scoutra/db';
import { createTable, listTables, tableInputSchema } from '@scoutra/platform';
import { actorOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const GET = apiRoute({ action: 'prospect:read' }, async ({ ctx }) => {
  const db = await appDb();
  const items = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
    listTables(tx, actorOf(ctx).ownerOnly),
  );
  return json({ items });
});

export const POST = apiRoute(
  { action: 'prospect:write', body: tableInputSchema, rateLimit: { max: 20, windowMs: 60_000 } },
  async ({ body, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    const table = await withTenant(db, t, (tx) =>
      createTable(tx, { ...t, ownerOnly: actorOf(ctx).ownerOnly }, body),
    );
    return json(table, { status: 201 });
  },
);
