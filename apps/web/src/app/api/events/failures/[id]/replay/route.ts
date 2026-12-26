import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { replayFailure } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubDeps, tenantOf } from '@/server/hub';

export const dynamic = 'force-dynamic';

const params = z.object({ id: z.uuid() });

export const POST = apiRoute(
  { action: 'integration:manage', params },
  async ({ params: p, ctx }) => {
    const deps = await hubDeps();
    await withTenant(deps.db, tenantOf(ctx), (tx) => replayFailure(tx, tenantOf(ctx), p.id));
    return json({ replayed: true });
  },
);
