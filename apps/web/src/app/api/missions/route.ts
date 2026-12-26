import { actorOf } from '@/server/campaigns';
import { withTenant } from '@scoutra/db';
import { createMission, listMissions, missionInputSchema } from '@scoutra/platform';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const GET = apiRoute({ action: 'campaign:read' }, async ({ ctx }) => {
  const db = await appDb();
  const items = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
    listMissions(tx, actorOf(ctx).ownerOnly),
  );
  return json({ items });
});

export const POST = apiRoute(
  {
    action: 'campaign:write',
    body: missionInputSchema,
    rateLimit: { max: 20, windowMs: 60_000 },
  },
  async ({ body, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    return json(
      await withTenant(db, t, (tx) =>
        createMission(tx, { ...t, mode: getEnv().SCOUTRA_MODE }, body),
      ),
      { status: 201 },
    );
  },
);
