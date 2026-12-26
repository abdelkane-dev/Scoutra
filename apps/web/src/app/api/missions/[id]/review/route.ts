import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { decideReview, reviewQueue } from '@scoutra/platform';
import { actorOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

const params = z.object({ id: z.uuid() });

export const GET = apiRoute({ action: 'prospect:read', params }, async ({ params: p, ctx }) => {
  const db = await appDb();
  const items = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
    reviewQueue(tx, p.id, actorOf(ctx).ownerOnly),
  );
  return json({ items });
});

export const POST = apiRoute(
  {
    action: 'prospect:write',
    params,
    body: z.object({ id: z.uuid(), decision: z.enum(['approve', 'reject']) }).strict(),
  },
  async ({ params: p, body, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    await withTenant(db, t, (tx) =>
      decideReview(tx, t, p.id, actorOf(ctx).ownerOnly, body.id, body.decision),
    );
    return json({ id: body.id, decision: body.decision });
  },
);
