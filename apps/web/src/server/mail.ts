import 'server-only';
import { oauthAppsFromEnv, type MailDeps } from '@scoutra/platform';
import { cryptoKeys } from './campaigns';
import { appDb } from './db';
import { getEnv } from './env';

export async function mailDeps(): Promise<MailDeps> {
  const env = getEnv();
  return {
    db: await appDb(),
    ...cryptoKeys(),
    baseUrl: new URL(env.BETTER_AUTH_URL).origin,
    apps: oauthAppsFromEnv(env as unknown as Record<string, string | undefined>),
  };
}
