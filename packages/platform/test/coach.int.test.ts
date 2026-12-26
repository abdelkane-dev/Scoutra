import { afterAll, describe, expect, inject, it } from 'vitest';
import { coachInputSchema, coachSuggest, indexQuerySchema, templatesFor } from '../src';
import { handles } from '../../db/test/helpers';

const info = inject('db');

describe('coach : modèles', () => {
  it('une offre de site web propose d’abord les cibles sans site', () => {
    expect(templatesFor({ offer: 'Je crée des sites web' })[0]!.trade).toBe('Agence web');
    expect(templatesFor({ offer: 'zzz' }).length).toBeGreaterThanOrEqual(3);
  });
});

describe.skipIf(!info.available)('coach : suggestions', () => {
  const h = info.available ? handles(info) : null;
  afterAll(async () => {
    if (h) await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('trois cibles prévisualisables, canal et premier message', async () => {
    const out = await coachSuggest(
      h!.app.db,
      coachInputSchema.parse({
        profile: 'beginner',
        offer: 'un site web',
        audience: 'restaurants',
        city: 'Dakar',
        countries: ['SN'],
      }),
    );
    expect(out).toHaveLength(3);
    for (const s of out) {
      expect(indexQuerySchema.safeParse(s.target).success).toBe(true);
      expect(s.firstMessage).toContain('un site web');
      expect(['email', 'phone']).toContain(s.channel);
    }
  });
});
