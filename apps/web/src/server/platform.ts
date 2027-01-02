import 'server-only';
import { verifyDepsFrom, type PlatformDeps } from '@scoutra/platform';
import { cryptoKeys } from './campaigns';
import { appDb } from './db';
import { getEnv } from './env';
import { licenseStateFor } from './license';
import { getBoss } from './queue';

// Gardé entre les requêtes : son cache MX en dépend.
let verify: PlatformDeps['verify'];

/** Dépendances des services partagés (API publique, MCP). */
export async function platformDeps(): Promise<PlatformDeps> {
  const env = getEnv();
  return {
    db: await appDb(),
    boss: getBoss,
    mode: env.SCOUTRA_MODE,
    ...cryptoKeys(),
    verify: (verify ??= verifyDepsFrom(env.SCOUTRA_REACHER_URL)),
    ...(env.SCOUTRA_MODE === 'license'
      ? {
          licenseStatus: async (orgId: string, countryCode: string) =>
            licenseStateFor({ id: orgId, countryCode }, 1).status,
        }
      : {}),
  };
}
