import { generateKeyPairSync } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { eq, grantCredits, schema, withTenant } from '@scoutra/db';
import { rawPublicKey, signLicense } from '@scoutra/license';
import { createMission, missionInputSchema, runMission } from '@scoutra/platform';
import { createBoss, type Boss } from '@scoutra/queue';
import { licenseCheckFromEnv } from '../src/license';
import { handles, seedOrgAndOwner } from '../../../packages/db/test/helpers';

const info = inject('db');
const DAY = 86_400_000;

describe.skipIf(!info.available)('mode licence : missions programmées', () => {
  let h: ReturnType<typeof handles>;
  let boss: Boss;
  let O: { orgId: string; userId: string };
  let env: Parameters<typeof licenseCheckFromEnv>[0];
  const issued = Date.now();

  beforeAll(async () => {
    h = handles(info);
    boss = createBoss(info.appUrl);
    boss.on('error', () => undefined);
    await boss.start();
    O = await seedOrgAndOwner(h.auth, 'licensed', 'SN');
    await withTenant(h.app.db, O, (tx) =>
      grantCredits(tx, {
        orgId: O.orgId,
        origin: 'pack',
        amountMc: 100_000,
        expiresAt: new Date(issued + 400 * DAY),
        ref: 'test',
      }),
    );
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const iat = Math.floor(issued / 1000);
    const token = signLicense(
      {
        v: 1,
        lid: 'lic_TESTMISSION01',
        org: 'Client licence',
        orgId: O.orgId,
        country: 'SN',
        maxUsers: 5,
        features: ['research'],
        iat,
        nbf: iat - 60,
        exp: iat + 30 * 86_400,
        graceDays: 7,
        kid: 'test',
      },
      privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    );
    env = {
      SCOUTRA_MODE: 'license',
      NODE_ENV: 'test',
      SCOUTRA_LICENSE_TOKEN: token,
      SCOUTRA_LICENSE_PUBLIC_KEYS: JSON.stringify({ test: rawPublicKey(publicKey) }),
    };
  });
  afterAll(async () => {
    await boss.stop({ graceful: false });
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('licence expirée au-delà de la grâce : passage sauté, mission active ; valide : lancée', async () => {
    const T = <R>(fn: Parameters<typeof withTenant<R>>[2]) => withTenant(h.app.db, O, fn);
    const mission = await T((tx) =>
      createMission(
        tx,
        O,
        missionInputSchema.parse({
          objective: 'Pharmacies à Dakar',
          countries: ['SN'],
          perRun: 10,
        }),
      ),
    );
    const expired = licenseCheckFromEnv(env, () => issued + 40 * DAY);
    const deps = { db: h.app.db, boss, mode: 'license' as const };
    // Sans vérificateur en mode licence : refus par défaut.
    expect(await runMission(deps, O.orgId, mission.id)).toBe('license_read_only');
    await T((tx) =>
      tx
        .update(schema.missions)
        .set({ nextRunAt: new Date() })
        .where(eq(schema.missions.id, mission.id)),
    );
    expect(await runMission({ ...deps, license: expired }, O.orgId, mission.id)).toBe(
      'license_read_only',
    );
    const [after] = await T((tx) => tx.select().from(schema.missions));
    expect(after!.status).toBe('active');
    expect(after!.nextRunAt!.getTime()).toBeGreaterThan(Date.now());
    const runs = await T((tx) => tx.select().from(schema.missionRuns));
    expect(runs.every((r) => r.status === 'skipped' && r.log.includes('license_read_only'))).toBe(
      true,
    );
    expect(await T((tx) => tx.select().from(schema.campaigns))).toHaveLength(0);
    // Pendant la grâce puis licence valide : le passage est lancé.
    await T((tx) =>
      tx
        .update(schema.missions)
        .set({ nextRunAt: new Date() })
        .where(eq(schema.missions.id, mission.id)),
    );
    const valid = licenseCheckFromEnv(env, () => issued + DAY);
    expect(await runMission({ ...deps, license: valid }, O.orgId, mission.id)).toBe('launched');
  });

  it('SaaS : aucun vérificateur de licence', () => {
    expect(licenseCheckFromEnv({ ...env, SCOUTRA_MODE: 'saas' })).toBeUndefined();
  });
});
