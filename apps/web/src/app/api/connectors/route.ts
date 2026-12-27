import { can } from '@scoutra/auth/access';
import { withTenant } from '@scoutra/db';
import { catalog } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubDeps, tenantOf } from '@/server/hub';

export const dynamic = 'force-dynamic';

/** Catalogue des connecteurs et état des connexions (aucun secret). */
export const GET = apiRoute({ action: 'org:read' }, async ({ ctx }) => {
  const deps = await hubDeps();
  const manage = can(ctx.role, 'integration:manage');
  return json(await withTenant(deps.db, tenantOf(ctx), (tx) => catalog(deps, tx, manage)));
});
