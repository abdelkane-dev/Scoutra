import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import {
  configInputSchema,
  connectionOr404,
  connectionView,
  disconnect,
  updateConnection,
} from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubDeps, tenantOf } from '@/server/hub';

export const dynamic = 'force-dynamic';

const params = z.object({ id: z.uuid() });

export const GET = apiRoute(
  { action: 'integration:manage', params },
  async ({ params: p, ctx }) => {
    const deps = await hubDeps();
    const c = await withTenant(deps.db, tenantOf(ctx), (tx) => connectionOr404(tx, p.id));
    return json(connectionView(c));
  },
);

/** Réglages et mappage des champs. */
export const PATCH = apiRoute(
  { action: 'integration:manage', params, body: configInputSchema },
  async ({ params: p, body, ctx }) =>
    json(await updateConnection(await hubDeps(), tenantOf(ctx), p.id, body.config)),
);

export const DELETE = apiRoute(
  { action: 'integration:manage', params },
  async ({ params: p, ctx }) => {
    await disconnect(await hubDeps(), tenantOf(ctx), p.id);
    return json({ deleted: true });
  },
);
