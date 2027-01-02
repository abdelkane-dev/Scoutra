import { describe, expect, it } from 'vitest';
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
