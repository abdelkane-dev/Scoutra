import { withTenant } from '@scoutra/db';
import { optInInputSchema, recordOptIn } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubActor, hubDeps, tenantOf } from '@/server/hub';

export const dynamic = 'force-dynamic';

/** Consentement préalable d'un prospect à recevoir des messages WhatsApp. */
export const POST = apiRoute(
  { action: 'message:write', body: optInInputSchema },
  async ({ body, ctx }) => {
    const deps = await hubDeps();
    await withTenant(deps.db, tenantOf(ctx), (tx) => recordOptIn(tx, hubActor(ctx), body));
    return json({ recorded: true }, { status: 201 });
  },
);
