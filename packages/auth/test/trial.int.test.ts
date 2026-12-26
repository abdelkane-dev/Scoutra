import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { schema, sql } from '@scoutra/db';
import { claimTrial, TRIALS_PER_COMPANY_DOMAIN } from '../src/trial';
import { handles } from '../../db/test/helpers';

const info = inject('db');

describe.skipIf(!info.available)('éligibilité à l’essai (B13)', () => {
  let h: ReturnType<typeof handles>;
  beforeAll(() => {
    h = handles(info);
  });
  afterAll(async () => {
    if (h) await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('un alias ou une variante à points ne redonne pas d’essai', async () => {
    expect(await claimTrial(h.auth.db, 'awa.trial@gmail.com')).toBe(true);
    for (const again of ['awatrial+2@gmail.com', 'A.W.A.Trial@googlemail.com'])
      expect(await claimTrial(h.auth.db, again)).toBe(false);
    expect(await claimTrial(h.auth.db, 'moussa@alias-b13.sn')).toBe(true);
    expect(await claimTrial(h.auth.db, 'MOUSSA+a@alias-b13.sn')).toBe(false);
  });

  it('au plus 3 essais par domaine d’entreprise, même en simultané ; sans limite sur Gmail', async () => {
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        claimTrial(h.auth.db, `p${i}@${i % 2 ? 'mail.' : ''}limite-b13.sn`),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(TRIALS_PER_COMPANY_DOMAIN);
    for (let i = 0; i < 5; i++)
      expect(await claimTrial(h.auth.db, `libre-b13-${i}@gmail.com`)).toBe(true);
  });

  it('la migration 0030 reprend les essais existants avec la même normalisation', async () => {
    await h.auth.db.insert(schema.users).values({
      name: 'Ancien',
      email: 'an.cien+promo@googlemail.com',
      trialUsedAt: new Date(),
    });
    const file = new URL('../../db/migrations/0030_trial_claims.sql', import.meta.url);
    const backfill = readFileSync(file, 'utf8').split('--> statement-breakpoint').at(-1)!;
    // Test uniquement : le SQL vient du fichier de migration du dépôt.
    await h.migrator.db.execute(sql.raw(backfill)); // eslint-disable-line no-restricted-properties
    expect(await claimTrial(h.auth.db, 'ancien@gmail.com')).toBe(false);
  });
});
