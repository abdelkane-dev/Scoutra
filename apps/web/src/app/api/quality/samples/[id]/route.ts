import { z } from 'zod';
import { dataScope } from '@scoutra/auth';
import { getSample, setVerdict, verdictInputSchema } from '@scoutra/crm';
import { withTenant } from '@scoutra/db';
import { scopeOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

const params = z.object({ id: z.uuid() });

export const GET = apiRoute({ action: 'quality:read', params }, async ({ params, ctx }) => {
  const db = await appDb();
  const out = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
    getSample(tx, scopeOf(ctx, dataScope(ctx.role)), params.id),
  );
  return json(out);
});

/** Verdict d'une fiche de l'échantillon. */
export const PATCH = apiRoute(
  { action: 'quality:manage', params, body: verdictInputSchema },
  async ({ params, body, ctx }) => {
    const who = { orgId: ctx.orgId, userId: ctx.user.id };
    const db = await appDb();
    return json(await withTenant(db, who, (tx) => setVerdict(tx, who, params.id, body)));
  },
);
