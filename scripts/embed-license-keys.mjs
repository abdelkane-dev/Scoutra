#!/usr/bin/env node
/**
 * Inscrit les clés PUBLIQUES de licence dans le code avant la construction :
 *   SCOUTRA_LICENSE_BUILD_KEYS='{"k2027":"<clé publique>"}' node scripts/embed-license-keys.mjs
 * `--out <fichier>` change la destination. Sans variable, le fichier versionné est laissé tel quel.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const out =
  values.out ?? fileURLToPath(new URL('../packages/license/src/embedded-keys.ts', import.meta.url));
const raw = process.env.SCOUTRA_LICENSE_BUILD_KEYS?.trim();

function fail(message) {
  process.stderr.write(`SCOUTRA_LICENSE_BUILD_KEYS : ${message}\n`);
  process.exit(1);
}

if (!raw || raw === '{}') process.exit(0);
// Une clé privée collée ici finirait dans l'image : refus immédiat (sans l'afficher).
if (/PRIVATE KEY/i.test(raw)) fail('clé PRIVÉE détectée. Seule la clé publique (.pub) est admise.');
let keys;
try {
  keys = JSON.parse(raw);
} catch {
  fail('JSON attendu, par exemple {"k2027":"<clé publique>"}');
}
if (!keys || typeof keys !== 'object' || Array.isArray(keys)) fail('objet JSON attendu');
const entries = Object.entries(keys);
for (const [kid, key] of entries) {
  if (!/^[A-Za-z0-9._-]{1,32}$/.test(kid)) fail('identifiant de clé (kid) invalide');
  if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(key))
    fail(`clé publique invalide pour « ${kid} » (43 caractères attendus)`);
}
const body = entries.map(([kid, key]) => `  ${JSON.stringify(kid)}: ${JSON.stringify(key)},\n`);
writeFileSync(
  out,
  '/** Généré par scripts/embed-license-keys.mjs : clés publiques de licence. */\n' +
    `export const BUILD_PUBLIC_KEYS: Readonly<Record<string, string>> = {\n${body.join('')}};\n`,
);
process.stdout.write(
  `Clés publiques de licence inscrites : ${entries.map(([k]) => k).join(', ')}\n`,
);
