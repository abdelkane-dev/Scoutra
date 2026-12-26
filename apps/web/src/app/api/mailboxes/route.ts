import { withTenant } from '@scoutra/db';
import { listMailboxes, oauthAppsFromEnv } from '@scoutra/platform';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Mes boîtes d'envoi et les fournisseurs configurés sur cette installation. */
export const GET = apiRoute({ action: 'message:read' }, async ({ ctx }) => {
  const db = await appDb();
  const items = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
    listMailboxes(tx, ctx.user.id),
  );
  const providers = Object.keys(
    oauthAppsFromEnv(getEnv() as unknown as Record<string, string | undefined>),
  );
  return json({ items, providers });
});
