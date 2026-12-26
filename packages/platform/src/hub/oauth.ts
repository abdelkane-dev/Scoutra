/**
 * OAuth2 générique : état à usage unique, PKCE, adresse de retour FIXE, échange, rafraîchissement,
 * révocation. Les jetons ne sont envoyés qu'aux hôtes déclarés par le manifeste.
 */
import { createHash } from 'node:crypto';
import { AppError } from '@scoutra/core';
import { get, providerHttp, safeTransport, str, type Transport } from './http';
import type { Auth, Manifest } from './types';

export interface OAuthCredentials {
  clientId: string;
  clientSecret: string;
}

export const connectorRedirectUri = (baseUrl: string) =>
  `${baseUrl.replace(/\/$/, '')}/api/oauth/connectors/callback`;

export function oauthConfigured(env: Record<string, string | undefined>, m: Manifest): boolean {
  return !!m.oauth && !!env[m.oauth.env.id] && !!env[m.oauth.env.secret];
}

export function oauthApp(env: Record<string, string | undefined>, m: Manifest): OAuthCredentials {
  if (!oauthConfigured(env, m)) throw new AppError('not_found', 'application OAuth non configurée');
  return { clientId: env[m.oauth!.env.id]!, clientSecret: env[m.oauth!.env.secret]! };
}

export function authorizeUrl(
  m: Manifest,
  app: OAuthCredentials,
  o: { redirectUri: string; state: string; verifier: string },
): string {
  const u = new URL(m.oauth!.authorizeUrl);
  u.search = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: o.redirectUri,
    response_type: 'code',
    scope: m.oauth!.scopes.join(' '),
    state: o.state,
    code_challenge: createHash('sha256').update(o.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    ...m.oauth!.extraAuthorize,
  }).toString();
  return u.toString();
}

type Deps = { transport?: Transport };

async function tokenRequest(
  deps: Deps,
  m: Manifest,
  app: OAuthCredentials,
  params: Record<string, string>,
  previous?: Auth,
): Promise<Auth> {
  const spec = m.oauth!;
  const http = providerHttp({
    transport: deps.transport ?? safeTransport,
    hosts: [new URL(spec.tokenUrl).hostname],
    perMinute: 60,
    key: `token:${m.id}`,
  });
  const res = await http(spec.tokenUrl, {
    method: 'POST',
    headers: spec.basicClientAuth
      ? {
          authorization: `Basic ${Buffer.from(`${app.clientId}:${app.clientSecret}`).toString('base64')}`,
        }
      : {},
    form: {
      ...(spec.basicClientAuth ? {} : { client_id: app.clientId, client_secret: app.clientSecret }),
      ...params,
    },
    allow: [400, 401],
  });
  const accessToken = str(get(res.json, 'access_token'));
  if (res.status !== 200 || !accessToken)
    throw new AppError('invalid_input', 'échange OAuth refusé');
  const baseUrl = spec.baseUrlField ? str(get(res.json, spec.baseUrlField)) : undefined;
  return {
    accessToken,
    refreshToken: str(get(res.json, 'refresh_token')) ?? previous?.refreshToken ?? null,
    expiresAt: Date.now() + Number(get(res.json, 'expires_in') ?? 3600) * 1000,
    baseUrl: baseUrl?.replace(/\/$/, '') ?? previous?.baseUrl,
  };
}

export const exchangeOAuthCode = (
  deps: Deps,
  m: Manifest,
  app: OAuthCredentials,
  o: { code: string; verifier: string; redirectUri: string },
) =>
  tokenRequest(deps, m, app, {
    grant_type: 'authorization_code',
    code: o.code,
    code_verifier: o.verifier,
    redirect_uri: o.redirectUri,
  });

export const refreshOAuth = (deps: Deps, m: Manifest, app: OAuthCredentials, auth: Auth) =>
  tokenRequest(
    deps,
    m,
    app,
    { grant_type: 'refresh_token', refresh_token: auth.refreshToken ?? '' },
    auth,
  );

/** Révocation au mieux (certains fournisseurs n'en proposent pas). */
export async function revokeOAuth(
  deps: Deps,
  m: Manifest,
  app: OAuthCredentials,
  auth: Auth,
): Promise<void> {
  const url = m.oauth?.revokeUrl;
  const token = auth.refreshToken ?? auth.accessToken;
  if (!url || !token) return;
  const http = providerHttp({
    transport: deps.transport ?? safeTransport,
    hosts: [new URL(url).hostname],
    perMinute: 60,
    key: `revoke:${m.id}`,
  });
  if (url.endsWith('/refresh-tokens/'))
    await http(`${url}${encodeURIComponent(token)}`, { method: 'DELETE' });
  else
    await http(url, {
      method: 'POST',
      headers: m.oauth!.basicClientAuth
        ? {
            authorization: `Basic ${Buffer.from(`${app.clientId}:${app.clientSecret}`).toString('base64')}`,
          }
        : {},
      form: { token },
    });
}
