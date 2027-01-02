import { z } from 'zod';
import { BUILD_PUBLIC_KEYS } from './embedded-keys';
import type { PublicKeyring } from './token';

/**
 * Clés PUBLIQUES embarquées (kid → clé Ed25519 brute base64url), inscrites à la construction
 * (docs/licence.md) à partir de SCOUTRA_LICENSE_BUILD_KEYS. La clé privée reste hors ligne,
 * jamais dans le dépôt ni dans l'image. Plusieurs kid peuvent coexister (rotation).
 */
export const EMBEDDED_PUBLIC_KEYS: PublicKeyring = Object.freeze({ ...BUILD_PUBLIC_KEYS });

const envKeysSchema = z.record(
  z.string().regex(/^[A-Za-z0-9._-]{1,32}$/),
  z.string().regex(/^[A-Za-z0-9_-]{43}$/),
);

/**
 * Trousseau effectif. Une image construite avec des clés embarquées ne lit JAMAIS
 * l'environnement : le client le contrôle et signerait ses propres licences. Sans clé
 * embarquée (développement, recette), `SCOUTRA_LICENSE_PUBLIC_KEYS` (JSON kid→clé) est admise
 * hors production.
 */
export function loadPublicKeyring(
  envValue: string | undefined,
  opts: { allowEnvKeys?: boolean } = {},
): PublicKeyring {
  if (opts.allowEnvKeys === false || Object.keys(EMBEDDED_PUBLIC_KEYS).length > 0)
    return EMBEDDED_PUBLIC_KEYS;
  return Object.freeze(envValue ? envKeysSchema.parse(JSON.parse(envValue)) : {});
}
