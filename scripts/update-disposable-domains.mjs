/**
 * Régénère la liste embarquée des domaines d'emails jetables (rien n'est téléchargé à l'exécution).
 * Source (CC0-1.0) : https://github.com/disposable-email-domains/disposable-email-domains
 *   node scripts/update-disposable-domains.mjs <disposable_email_blocklist.conf> <sha-du-commit>
 */
import { readFileSync, writeFileSync } from 'node:fs';

const [file, sha] = process.argv.slice(2);
if (!file || !/^[0-9a-f]{40}$/.test(sha ?? '')) {
  console.error('usage : node scripts/update-disposable-domains.mjs <liste.conf> <sha 40 hex>');
  process.exit(1);
}
const domains = [
  ...new Set(
    readFileSync(file, 'utf8')
      .split('\n')
      .map((l) => l.trim().toLowerCase())
      .filter((l) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(l)),
  ),
].sort();
writeFileSync(
  new URL('../packages/core/src/disposable-domains.generated.ts', import.meta.url),
  `// Généré par scripts/update-disposable-domains.mjs : ne pas modifier à la main.
// Source : disposable-email-domains/disposable-email-domains, commit ${sha}, licence CC0-1.0.
export const DISPOSABLE_LIST = \`
${domains.join('\n')}
\`;
`,
);
console.log(`${domains.length} domaines`);
