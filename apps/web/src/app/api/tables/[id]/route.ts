import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { getTable } from '@scoutra/platform';
import { actorOf, cryptoKeys } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';
import { parseQuery } from '@/server/query';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(
  { action: 'prospect:read', params: z.object({ id: z.uuid() }) },
  async ({ req, params, ctx }) => {
    const page = parseQuery(
      req,
      z
        .object({
          limit: z.coerce.number().int().min(1).max(500).default(200),
          offset: z.coerce.number().int().min(0).max(5000).default(0),
        })
        .strict(),
    );
    const db = await appDb();
    return json(
      await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
        getTable(
          tx,
          {
            orgId: ctx.orgId,
            userId: ctx.user.id,
            ...cryptoKeys(),
            ownerOnly: actorOf(ctx).ownerOnly,
          },
          params.id,
          page,
        ),
      ),
    );
  },
);
