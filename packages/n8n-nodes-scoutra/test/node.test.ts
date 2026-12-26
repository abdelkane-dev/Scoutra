import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Scoutra } from '../nodes/Scoutra/Scoutra.node';
import { verifySignature } from '../nodes/Scoutra/ScoutraTrigger.node';

describe('nœud n8n', () => {
  it('recherche : appelle l’API et émet une ligne par entreprise', async () => {
    const calls: { url: string; body?: unknown }[] = [];
    const params: Record<string, unknown> = { operation: 'searchIndex', country: 'SN', limit: 2 };
    const out = await new Scoutra().execute.call({
      getInputData: () => [{ json: {} }],
      getNodeParameter: (n: string, _i: number, f?: unknown) => params[n] ?? f,
      getCredentials: async () => ({ baseUrl: 'https://app.test.invalid/' }),
      continueOnFail: () => false,
      helpers: {
        httpRequestWithAuthentication: async (_c: string, o: { url: string; body?: unknown }) => {
          calls.push(o);
          return { items: [{ name: 'A' }, { name: 'B' }] };
        },
      },
    });
    expect(calls[0]).toMatchObject({
      url: 'https://app.test.invalid/api/public/v1/index/search',
      body: { filters: { country: 'SN' }, limit: 2 },
    });
    expect(out[0]!.map((i) => i.json.name)).toEqual(['A', 'B']);
  });

  it('déclencheur : signature exigée et datée', () => {
    const key = Buffer.alloc(32, 1);
    const sig = `v1,${createHmac('sha256', key).update('id1.1000.{}').digest('base64')}`;
    const h = { 'webhook-id': 'id1', 'webhook-timestamp': '1000', 'webhook-signature': sig };
    const secret = `whsec_${key.toString('base64')}`;
    expect(verifySignature(secret, h, '{}', 1100)).toBe(true);
    expect(verifySignature(secret, h, '{ }', 1100)).toBe(false);
    expect(verifySignature(secret, h, '{}', 2000)).toBe(false);
  });
});
