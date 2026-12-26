import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { deleteWebhook, patchWebhook, webhookPatchSchema } from '@scoutra/platform';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

const params = z.object({ id: z.uuid() });

export const PATCH = apiRoute(
  { action: 'integration:manage', params, body: webhookPatchSchema },
  async ({ params: p, body, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    return json(
      await withTenant(db, t, (tx) =>
        patchWebhook(tx, { ...t, mode: getEnv().SCOUTRA_MODE }, p.id, body),
      ),
    );
  },
);

export const DELETE = apiRoute(
  { action: 'integration:manage', params },
  async ({ params: p, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    await withTenant(db, t, (tx) => deleteWebhook(tx, t, p.id));
    return json({ id: p.id, deleted: true });
  },
);
