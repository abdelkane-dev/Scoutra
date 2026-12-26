import { withTenant } from '@scoutra/db';
import { usageSummary } from '@scoutra/platform';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const GET = apiRoute({ action: 'apikey:manage' }, async ({ ctx }) => {
  const db = await appDb();
  return json(await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, usageSummary));
});
