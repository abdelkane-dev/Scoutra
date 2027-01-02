import type { WorkerEnv } from '@scoutra/config';
import { evaluateLicense, loadPublicKeyring } from '@scoutra/license';
import type { MissionLicenseCheck } from '@scoutra/platform';

/**
 * Mode licence : même évaluation hors ligne que l'application web (signature, dates, pays,
 * organisation, membres). Sans jeton ou au-delà de la grâce, les passages programmés s'arrêtent.
 */
export function licenseCheckFromEnv(
  env: Pick<
    WorkerEnv,
    'SCOUTRA_MODE' | 'SCOUTRA_LICENSE_TOKEN' | 'SCOUTRA_LICENSE_PUBLIC_KEYS' | 'NODE_ENV'
  >,
  now: () => number = () => Date.now(),
): MissionLicenseCheck | undefined {
  if (env.SCOUTRA_MODE !== 'license') return undefined;
  const keyring = loadPublicKeyring(env.SCOUTRA_LICENSE_PUBLIC_KEYS, {
    allowEnvKeys: env.NODE_ENV !== 'production',
  });
  return (org, activeUsers) =>
    evaluateLicense(env.SCOUTRA_LICENSE_TOKEN ?? '', {
      keyring,
      now: Math.floor(now() / 1000),
      orgCountry: org.countryCode,
      orgId: org.id,
      activeUsers,
    }).status;
}
