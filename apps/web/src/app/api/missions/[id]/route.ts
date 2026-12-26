import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { getMission, missionPatchSchema, patchMission } from '@scoutra/platform';
import { actorOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

const params = z.object({ id: z.uuid() });

export const GET = apiRoute({ action: 'campaign:read', params }, async ({ params: p, ctx }) => {
  const db = await appDb();
  return json(
    await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
      getMission(tx, p.id, actorOf(ctx).ownerOnly),
    ),
  );
});

export const PATCH = apiRoute(
  { action: 'campaign:write', params, body: missionPatchSchema },
  async ({ params: p, body, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    return json(
      await withTenant(db, t, (tx) => patchMission(tx, t, p.id, actorOf(ctx).ownerOnly, body)),
    );
  },
);
