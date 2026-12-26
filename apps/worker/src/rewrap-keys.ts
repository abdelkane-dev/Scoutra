/** `pnpm keys:rewrap` après une rotation de SCOUTRA_MASTER_KEY (voir docs/DEPLOIEMENT.md). */
import { loadEnv, workerEnvSchema } from '@scoutra/config';
import { keyringFromEnv } from '@scoutra/crypto';
import { assertRlsEnforcedRole, createDb } from '@scoutra/db';
import { rewrapAll } from '@scoutra/platform';

async function main() {
  const env = loadEnv(workerEnvSchema);
  const handle = createDb(env.DATABASE_URL, { max: 2, applicationName: 'scoutra-rewrap' });
  try {
    await assertRlsEnforcedRole(handle.pool);
    const r = await rewrapAll(handle.db, keyringFromEnv(env));
    console.info(
      `[clés] ${r.rewrapped} secret(s) ré-enveloppé(s) avec la version ${env.SCOUTRA_MASTER_KEY_VERSION}`,
    );
    if (r.unreadable) {
      console.error(
        `[clés] ${r.unreadable} secret(s) illisible(s) : NE RETIREZ PAS l'ancienne clé avant examen`,
      );
      process.exitCode = 2;
    }
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
