/**
 * Fournisseurs OAuth (Google, Microsoft) : portées MINIMALES, PKCE, échange et rafraîchissement
 * des jetons, envoi d'un message MIME, création d'une feuille Google. Aucune lecture de boîte.
 */
import { createHash, randomBytes } from 'node:crypto';
import { AppError, safeFetch } from '@scoutra/core';

export type MailProvider = 'google' | 'microsoft';

export interface OAuthApp {
  clientId: string;
  clientSecret: string;
  tenant?: string;
}
export type OAuthApps = Partial<Record<MailProvider, OAuthApp>>;

export function oauthAppsFromEnv(env: Record<string, string | undefined>): OAuthApps {
  const apps: OAuthApps = {};
  if (env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET)
    apps.google = {
      clientId: env.GOOGLE_OAUTH_CLIENT_ID,
      clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET,
    };
  if (env.MICROSOFT_OAUTH_CLIENT_ID && env.MICROSOFT_OAUTH_CLIENT_SECRET)
    apps.microsoft = {
      clientId: env.MICROSOFT_OAUTH_CLIENT_ID,
      clientSecret: env.MICROSOFT_OAUTH_CLIENT_SECRET,
      tenant: env.MICROSOFT_OAUTH_TENANT || 'common',
    };
  return apps;
}

export const SCOPES: Record<MailProvider, string[]> = {
  // drive.file : seulement les feuilles créées par Scoutra (plus étroit que « spreadsheets »).
  google: [
    'openid',
    'email',
    'https://www.googleapis.com/auth/gmail.send',
    'https://www.googleapis.com/auth/drive.file',
  ],
  microsoft: ['openid', 'email', 'offline_access', 'https://graph.microsoft.com/Mail.Send'],
};

export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const endpoints = (p: MailProvider, app: OAuthApp) =>
  p === 'google'
    ? {
        authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
        token: 'https://oauth2.googleapis.com/token',
      }
    : {
        authorize: `https://login.microsoftonline.com/${encodeURIComponent(app.tenant ?? 'common')}/oauth2/v2.0/authorize`,
        token: `https://login.microsoftonline.com/${encodeURIComponent(app.tenant ?? 'common')}/oauth2/v2.0/token`,
      };

export const newVerifier = () => randomBytes(32).toString('base64url');
export const newState = () => randomBytes(32).toString('base64url');

export function authorizationUrl(
  p: MailProvider,
  app: OAuthApp,
  o: { redirectUri: string; state: string; verifier: string },
): string {
  const u = new URL(endpoints(p, app).authorize);
  u.search = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: o.redirectUri,
    response_type: 'code',
    scope: SCOPES[p].join(' '),
    state: o.state,
    code_challenge: createHash('sha256').update(o.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    ...(p === 'google' ? { access_type: 'offline', prompt: 'consent' } : {}),
  }).toString();
  return u.toString();
}

export interface Tokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  scopes: string[];
  email: string | null;
}

export type MailHttp = (
  url: string,
  req: { headers: Record<string, string>; body: string },
) => Promise<{ status: number; json: unknown }>;

export const safeMailHttp: MailHttp = async (url, req) => {
  const res = await safeFetch(url, {
    method: 'POST',
    headers: req.headers,
    body: req.body,
    timeoutMs: 20_000,
    totalTimeoutMs: 25_000,
    maxBytes: 1024 * 1024,
  });
  let json: unknown;
  try {
    json = res.body.length ? JSON.parse(res.body.toString('utf8')) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json };
};

export class OAuthRevokedError extends Error {}

function idTokenEmail(idToken: unknown): string | null {
  if (typeof idToken !== 'string') return null;
  try {
    // Reçu directement du point de terminaison de jetons (TLS) : pas de signature à vérifier.
    const claims = JSON.parse(
      Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as { email?: string; preferred_username?: string };
    const email = (claims.email ?? claims.preferred_username ?? '').trim().toLowerCase();
    return /^[^\s@<>]+@[^\s@<>]+$/.test(email) ? email : null;
  } catch {
    return null;
  }
}

async function tokenRequest(
  http: MailHttp,
  p: MailProvider,
  app: OAuthApp,
  params: Record<string, string>,
): Promise<Tokens> {
  const res = await http(endpoints(p, app).token, {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: app.clientId,
      client_secret: app.clientSecret,
      ...params,
    }).toString(),
  });
  const j = (res.json ?? {}) as Record<string, unknown>;
  if (res.status !== 200 || typeof j.access_token !== 'string') {
    if (j.error === 'invalid_grant') throw new OAuthRevokedError('invalid_grant');
    throw new AppError('invalid_input', 'échange OAuth refusé');
  }
  return {
    accessToken: j.access_token,
    refreshToken: typeof j.refresh_token === 'string' ? j.refresh_token : null,
    expiresAt: Date.now() + Number(j.expires_in ?? 3600) * 1000,
    scopes: String(j.scope ?? '')
      .split(' ')
      .filter(Boolean),
    email: idTokenEmail(j.id_token),
  };
}

export const exchangeCode = (
  http: MailHttp,
  p: MailProvider,
  app: OAuthApp,
  o: { code: string; verifier: string; redirectUri: string },
) =>
  tokenRequest(http, p, app, {
    grant_type: 'authorization_code',
    code: o.code,
    code_verifier: o.verifier,
    redirect_uri: o.redirectUri,
  });

export const refreshTokens = (
  http: MailHttp,
  p: MailProvider,
  app: OAuthApp,
  refreshToken: string,
) => tokenRequest(http, p, app, { grant_type: 'refresh_token', refresh_token: refreshToken });

export async function revokeGoogleToken(http: MailHttp, token: string): Promise<void> {
  await http('https://oauth2.googleapis.com/revoke', {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }).toString(),
  });
}

/** En-tête encodé RFC 2047 et sans retour à la ligne (aucune injection d'en-tête). */
export function headerValue(v: string): string {
  const clean = v.replace(/[\r\n\0]+/g, ' ').trim();
  return /^[\x20-\x7e]*$/.test(clean)
    ? clean
    : `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

export function buildMime(o: {
  from: string;
  to: string;
  subject: string;
  body: string;
  unsubscribeUrl: string;
}): string {
  const address = (a: string) => {
    if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+$/.test(a)) throw new AppError('invalid_input', 'adresse');
    return a;
  };
  return [
    `From: ${address(o.from)}`,
    `To: ${address(o.to)}`,
    `Subject: ${headerValue(o.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    `List-Unsubscribe: <${o.unsubscribeUrl}>`,
    'List-Unsubscribe-Post: List-Unsubscribe=One-Click',
    '',
    Buffer.from(o.body, 'utf8')
      .toString('base64')
      .replace(/(.{76})/g, '$1\r\n'),
  ].join('\r\n');
}

/** Envoie UN message depuis la boîte de l'utilisateur ; renvoie l'identifiant du fournisseur. */
export async function sendMime(
  http: MailHttp,
  p: MailProvider,
  accessToken: string,
  mime: string,
): Promise<string | null> {
  const auth = { authorization: `Bearer ${accessToken}` };
  const res =
    p === 'google'
      ? await http('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
          headers: { ...auth, 'content-type': 'application/json' },
          body: JSON.stringify({ raw: Buffer.from(mime, 'utf8').toString('base64url') }),
        })
      : await http('https://graph.microsoft.com/v1.0/me/sendMail', {
          headers: { ...auth, 'content-type': 'text/plain' },
          body: Buffer.from(mime, 'utf8').toString('base64'),
        });
  if (res.status < 200 || res.status >= 300) {
    if (res.status === 401) throw new OAuthRevokedError('unauthorized');
    throw new AppError('conflict', 'envoi refusé par le fournisseur');
  }
  return (res.json as { id?: string } | null)?.id ?? null;
}

/** Crée une feuille Google contenant les lignes (cellules en texte, jamais en formule). */
export async function createSheet(
  http: MailHttp,
  accessToken: string,
  title: string,
  rows: unknown[][],
): Promise<{ url: string; spreadsheetId: string }> {
  const cell = (v: unknown) => ({
    userEnteredValue:
      typeof v === 'number' ? { numberValue: v } : { stringValue: String(v ?? '').slice(0, 5000) },
  });
  const res = await http('https://sheets.googleapis.com/v4/spreadsheets', {
    headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      properties: { title: title.slice(0, 100) },
      sheets: [{ data: [{ rowData: rows.map((r) => ({ values: r.map(cell) })) }] }],
    }),
  });
  const j = res.json as { spreadsheetId?: string; spreadsheetUrl?: string } | null;
  if (res.status !== 200 || !j?.spreadsheetId || !j.spreadsheetUrl) {
    if (res.status === 401) throw new OAuthRevokedError('unauthorized');
    throw new AppError('conflict', 'création de la feuille refusée');
  }
  return { url: j.spreadsheetUrl, spreadsheetId: j.spreadsheetId };
}
