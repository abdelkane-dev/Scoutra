import type { Helpers, HttpOptions } from '../../types';

export async function scoutraRequest(
  self: { getCredentials(name: string): Promise<Record<string, unknown>>; helpers: Helpers },
  method: HttpOptions['method'],
  path: string,
  o: { qs?: Record<string, unknown>; body?: unknown; idempotencyKey?: string } = {},
): Promise<Record<string, unknown>> {
  const credentials = await self.getCredentials('scoutraApi');
  const base = String(credentials.baseUrl).replace(/\/+$/, '');
  const out = await self.helpers.httpRequestWithAuthentication.call(self, 'scoutraApi', {
    method,
    url: `${base}/api/public/v1${path}`,
    qs: o.qs,
    body: o.body,
    headers: o.idempotencyKey ? { 'Idempotency-Key': o.idempotencyKey } : undefined,
    json: true,
  });
  return out as Record<string, unknown>;
}

/** Retire les champs vides avant envoi. */
export const clean = (o: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null),
  );
