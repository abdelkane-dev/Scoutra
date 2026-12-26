import { withTenant } from '@scoutra/db';
import { listFailures } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubDeps, tenantOf } from '@/server/hub';

export const dynamic = 'force-dynamic';

/** File des échecs : événements qu'un consommateur n'a pas pu traiter. */
export const GET = apiRoute({ action: 'integration:manage' }, async ({ ctx }) => {
  const deps = await hubDeps();
  return json({ items: await withTenant(deps.db, tenantOf(ctx), listFailures) });
});
