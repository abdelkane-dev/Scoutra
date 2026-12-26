import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { testWebhook } from '@scoutra/platform';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(
  {
    action: 'integration:manage',
    params: z.object({ id: z.uuid() }),
    rateLimit: { max: 20, windowMs: 60_000 },
  },
  async ({ params: p, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    return json(await withTenant(db, t, (tx) => testWebhook(tx, t, p.id)));
  },
);
