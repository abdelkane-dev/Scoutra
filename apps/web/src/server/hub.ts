import 'server-only';
import { dataScope } from '@scoutra/auth/access';
import type { Actor } from '@scoutra/crm';
import type { HubDeps } from '@scoutra/platform';
import { cryptoKeys } from './campaigns';
import { appDb } from './db';
import { getEnv } from './env';
import { getBoss } from './queue';
import type { OrgContext } from './session';

export async function hubDeps(): Promise<HubDeps> {
  const env = getEnv();
  return {
    db: await appDb(),
    ...cryptoKeys(),
    baseUrl: new URL(env.BETTER_AUTH_URL).origin,
    env: env as unknown as Record<string, string | undefined>,
    boss: getBoss,
    mode: env.SCOUTRA_MODE,
  };
}

export const tenantOf = (ctx: OrgContext) => ({ orgId: ctx.orgId, userId: ctx.user.id });

export const hubActor = (ctx: OrgContext): Actor => ({
  orgId: ctx.orgId,
  userId: ctx.user.id,
  ownerOnly: dataScope(ctx.role) === 'own' ? ctx.user.id : null,
  canAssign: false,
});
