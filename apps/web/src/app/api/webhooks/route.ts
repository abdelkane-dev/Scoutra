import { withTenant } from '@scoutra/db';
import {
  createWebhook,
  listWebhooks,
  suspendWebhooksForPlan,
  webhookInputSchema,
} from '@scoutra/platform';
import { cryptoKeys } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const GET = apiRoute({ action: 'integration:manage' }, async ({ ctx }) => {
  const db = await appDb();
  const items = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, async (tx) => {
    // L'état affiché suit l'offre, même sans événement depuis la rétrogradation.
    await suspendWebhooksForPlan(tx, ctx.orgId, getEnv().SCOUTRA_MODE);
    return listWebhooks(tx);
  });
  return json({ items });
});

/** Nouvelle adresse : le secret de signature n'est renvoyé qu'ici. */
export const POST = apiRoute(
  { action: 'integration:manage', body: webhookInputSchema },
  async ({ body, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    const out = await withTenant(db, t, (tx) =>
      createWebhook(tx, { ...t, keyring: cryptoKeys().keyring, mode: getEnv().SCOUTRA_MODE }, body),
    );
    return json(out, { status: 201 });
  },
);
