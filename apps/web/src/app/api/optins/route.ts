import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { consentStatus, optInInputSchema, recordOptIn, revokeOptIn } from '@scoutra/platform';
import { AppError, apiRoute, json } from '@/server/http';
import { hubActor, hubDeps, tenantOf } from '@/server/hub';

export const dynamic = 'force-dynamic';

function prospectIdOf(url: URL): string {
  const r = z.uuid().safeParse(url.searchParams.get('prospectId'));
  if (!r.success)
    throw new AppError('invalid_input', 'validation', [
      { path: 'prospectId', code: 'invalid_format' },
    ]);
  return r.data;
}

/** Consentement préalable d'un prospect à recevoir des messages WhatsApp. */
export const GET = apiRoute({ action: 'message:write' }, async ({ req, ctx }) => {
  const id = prospectIdOf(req.nextUrl);
  const deps = await hubDeps();
  return json(
    await withTenant(deps.db, tenantOf(ctx), (tx) => consentStatus(tx, hubActor(ctx), id)),
  );
});

export const POST = apiRoute(
  { action: 'message:write', body: optInInputSchema },
  async ({ body, ctx }) => {
    const deps = await hubDeps();
    await withTenant(deps.db, tenantOf(ctx), (tx) => recordOptIn(tx, hubActor(ctx), body));
    return json({ recorded: true }, { status: 201 });
  },
);

export const DELETE = apiRoute({ action: 'message:write' }, async ({ req, ctx }) => {
  const id = prospectIdOf(req.nextUrl);
  const deps = await hubDeps();
  await withTenant(deps.db, tenantOf(ctx), (tx) => revokeOptIn(tx, hubActor(ctx), id));
  return json({ revoked: true });
});
