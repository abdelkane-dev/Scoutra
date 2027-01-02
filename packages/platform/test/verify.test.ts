import { describe, expect, it } from 'vitest';
import { reverifyDays } from '../src/reverify';
import { readReacher, verifyDepsFrom } from '../src/verify';

describe('lecture de Reacher', () => {
  it('catch-all jamais « valide » ; réponse inattendue : inconnue', () => {
    expect(readReacher({ is_reachable: 'safe', smtp: { is_catch_all: true } })).toBe('catch_all');
    expect(readReacher({ is_reachable: 'safe', misc: { is_disposable: true } })).toBe('invalid');
    expect(readReacher({ is_reachable: 'safe' })).toBe('safe');
    expect(readReacher({ is_reachable: 'autre' })).toBe('unknown');
    expect(readReacher(null)).toBe('unknown');
  });
  it('MX mis en cache, sans SMTP quand Reacher n’est pas configuré', async () => {
    let calls = 0;
    const deps = verifyDepsFrom(undefined, {
      resolveMx: async () => {
        calls++;
        return ['mx'];
      },
    });
    await deps.resolveMx('a.com');
    await deps.resolveMx('a.com');
    expect(calls).toBe(1);
    expect(deps.reacher).toBeUndefined();
  });
});

describe('âge de revérification', () => {
  it('90 jours par défaut, 0 désactive, valeur invalide ignorée', () => {
    expect(reverifyDays({})).toBe(90);
    expect(reverifyDays({ SCOUTRA_REVERIFY_DAYS: '0' })).toBe(0);
    expect(reverifyDays({ SCOUTRA_REVERIFY_DAYS: '30' })).toBe(30);
    expect(reverifyDays({ SCOUTRA_REVERIFY_DAYS: '-1' })).toBe(90);
  });
});
