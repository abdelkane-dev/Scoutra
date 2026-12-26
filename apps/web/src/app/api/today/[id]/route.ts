import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { todayAction, todayActionSchema } from '@scoutra/platform';
import { actorOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

/** `contacted` (étape « contacté »), `snooze` (demain) ou `skip`. */
export const POST = apiRoute(
  { action: 'prospect:write', params: z.object({ id: z.uuid() }), body: todayActionSchema },
  async ({ params, body, ctx }) => {
    const db = await appDb();
    await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
      todayAction(tx, actorOf(ctx), params.id, body),
    );
    return json({ id: params.id, action: body.action });
  },
);
