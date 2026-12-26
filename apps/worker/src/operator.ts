import { z } from 'zod';
import { loadEnv, migrateEnvSchema } from '@scoutra/config';
import { createDb, setPlatformOperator } from '@scoutra/db';

/**
 * Promotion d'un opérateur de la plateforme (mode SaaS uniquement), avec le rôle propriétaire :
 * `pnpm operator:grant <email>` (retrait : `pnpm operator:grant <email> --revoke`).
 */
async function main() {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const revoke = args.includes('--revoke');
  const email = z.email().safeParse(args.find((a) => !a.startsWith('--')));
  if (!email.success) throw new Error('Usage : pnpm operator:grant <email> [--revoke]');
  if (!revoke && process.env.SCOUTRA_MODE === 'license')
    throw new Error('La console opérateur n’existe pas en mode licence.');
  const env = loadEnv(migrateEnvSchema);
  const handle = createDb(env.DATABASE_MIGRATOR_URL, {
    max: 1,
    applicationName: 'scoutra-operator',
  });
  try {
    const r = await setPlatformOperator(handle.db, email.data, !revoke);
    if (!r) throw new Error('Aucun compte avec cet email.');
    console.info(revoke ? '[operator] rôle retiré' : '[operator] rôle accordé');
    if (!revoke && !r.twoFactorEnabled)
      console.warn('[operator] activer la 2FA sur ce compte : la console la refuse sans elle.');
    if (!revoke && r.socialAccounts > 0)
      console.warn('[operator] ce compte a une connexion sociale : la console la refuse.');
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
