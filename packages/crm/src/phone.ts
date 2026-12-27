import { phoneForms } from '@scoutra/agents';
import { keyedHash } from '@scoutra/crypto';

/** Empreintes de toutes les écritures d'un numéro (opposition, consentement, rapprochement). */
export const phoneHashes = (value: string, hashKey: Buffer, country?: string | null): string[] =>
  phoneForms(value, country).map((v) => keyedHash(v, hashKey, 'contact:phone'));
