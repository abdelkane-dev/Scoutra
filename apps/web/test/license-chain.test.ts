import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Chaîne complète d'une licence pays : keygen → sign (commandes réelles) → inscription de la clé
 * publique comme à la construction de l'image → décision de l'instance en mode licence.
 */
const root = fileURLToPath(new URL('../../../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'scoutra-lic-'));
const ORG = { id: '6a0f6f8e-1111-4222-8333-944444444444', countryCode: 'ML' };

const env: Record<string, unknown> = { SCOUTRA_MODE: 'license', NODE_ENV: 'production' };
vi.mock('server-only', () => ({}));
vi.mock('../src/server/env', () => ({ getEnv: () => env }));

const run = (command: string, args: string[], extra: Record<string, string> = {}) =>
  execFileSync(command, args, {
    cwd: dir,
    env: { ...process.env, INIT_CWD: dir, ...extra },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
const tsx = join(root, 'tools/license-cli/node_modules/.bin/tsx');
const cli = (...args: string[]) => run(tsx, [join(root, 'tools/license-cli/src/cli.ts'), ...args]);
const sign = (kid: string, keyDir: string, over: Record<string, string> = {}) => {
  const o = { 'org-id': ORG.id, country: 'ML', 'max-users': '5', days: '30', ...over };
  return cli(
    'sign',
    ...['--key', `${keyDir}/${kid}.key`, '--kid', kid, '--org', 'Client Démo'],
    ...Object.entries(o).flatMap(([k, v]) => [`--${k}`, v]),
  ).trim();
};

describe('chaîne de licence', () => {
  let state: (
    token: string,
    org?: typeof ORG,
    users?: number,
  ) => { status: string; reason?: string };
  let token: string;

  beforeAll(async () => {
    cli('keygen', '--kid', 'k-client', '--out', 'cles');
    cli('keygen', '--kid', 'k-client', '--out', 'autres');
    const pub = readFileSync(join(dir, 'cles/k-client.pub'), 'utf8').trim();
    const generated = join(dir, 'embedded-keys.ts');
    run(process.execPath, [join(root, 'scripts/embed-license-keys.mjs'), '--out', generated], {
      SCOUTRA_LICENSE_BUILD_KEYS: JSON.stringify({ 'k-client': pub }),
    });
    const { BUILD_PUBLIC_KEYS } = (await import(/* @vite-ignore */ generated)) as {
      BUILD_PUBLIC_KEYS: Record<string, string>;
    };
    vi.doMock('../../../packages/license/src/embedded-keys', () => ({ BUILD_PUBLIC_KEYS }));
    const { licenseStateFor } = await import('../src/server/license');
    state = (t, org = ORG, users = 1) => {
      env.SCOUTRA_LICENSE_TOKEN = t;
      return licenseStateFor(org, users);
    };
    token = sign('k-client', 'cles');
  }, 60_000);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('accepte la licence signée avec la clé de l’image', () => {
    expect(state(token)).toMatchObject({ status: 'valid' });
  });

  it('refuse falsification, autre clé, autre pays ou organisation, trop d’utilisateurs', () => {
    const [body, sig] = token.split('.') as [string, string];
    const forged = Buffer.from(
      Buffer.from(body, 'base64url').toString().replace('"maxUsers":5', '"maxUsers":500'),
    ).toString('base64url');
    expect(state(`${forged}.${sig}`).status).toBe('invalid');
    expect(state(sign('k-client', 'autres')).status).toBe('invalid');
    expect(state('').status).toBe('invalid');
    expect(state(token, { ...ORG, countryCode: 'SN' }).reason).toBe('country_mismatch');
    expect(state(token, { ...ORG, id: ORG.id.replace('6a', '7b') }).reason).toBe('org_mismatch');
    expect(state(token, ORG, 6)).toMatchObject({ status: 'read_only' });
  });

  it('passe en grâce puis en lecture seule après l’expiration', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() + 40 * 86_400_000);
      expect(state(token).status).toBe('grace');
      vi.setSystemTime(Date.now() + 40 * 86_400_000);
      expect(state(token)).toMatchObject({ status: 'read_only', reason: 'expired' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('une clé ajoutée par le client dans son environnement est ignorée', () => {
    env.NODE_ENV = 'development';
    cli('keygen', '--kid', 'k-pirate', '--out', 'pirate');
    const pub = readFileSync(join(dir, 'pirate/k-pirate.pub'), 'utf8').trim();
    env.SCOUTRA_LICENSE_PUBLIC_KEYS = JSON.stringify({ 'k-pirate': pub });
    expect(state(sign('k-pirate', 'pirate')).status).toBe('invalid');
    env.NODE_ENV = 'production';
  });

  it('la construction refuse une clé privée', () => {
    const key = readFileSync(join(dir, 'cles/k-client.key'), 'utf8');
    const out = join(dir, 'refus.ts');
    writeFileSync(out, '');
    expect(() =>
      run(process.execPath, [join(root, 'scripts/embed-license-keys.mjs'), '--out', out], {
        SCOUTRA_LICENSE_BUILD_KEYS: JSON.stringify({ k: key }),
      }),
    ).toThrow(/clé PRIVÉE/);
    expect(readFileSync(out, 'utf8')).toBe('');
  });
});
