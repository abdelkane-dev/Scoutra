import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { rotateWebhookSecret } from '@scoutra/platform';
import { cryptoKeys } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(
  {
    action: 'integration:manage',
    params: z.object({ id: z.uuid() }),
    rateLimit: { max: 20, windowMs: 60_000 },
  },
  async ({ params, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    return json(
      await withTenant(db, t, (tx) =>
        rotateWebhookSecret(tx, { ...t, keyring: cryptoKeys().keyring }, params.id),
      ),
    );
  },
);
