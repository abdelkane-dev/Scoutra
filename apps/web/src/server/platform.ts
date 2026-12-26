import 'server-only';
import type { PlatformDeps } from '@scoutra/platform';
import { cryptoKeys } from './campaigns';
import { appDb } from './db';
import { getEnv } from './env';
import { licenseStateFor } from './license';
import { getBoss } from './queue';

/** Dépendances des services partagés (API publique, MCP). */
export async function platformDeps(): Promise<PlatformDeps> {
  const env = getEnv();
  return {
    db: await appDb(),
    boss: getBoss,
    mode: env.SCOUTRA_MODE,
    ...cryptoKeys(),
    ...(env.SCOUTRA_MODE === 'license'
      ? {
          licenseStatus: async (orgId: string, countryCode: string) =>
            licenseStateFor({ id: orgId, countryCode }, 1).status,
        }
      : {}),
  };
}
