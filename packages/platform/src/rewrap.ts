/**
 * Rotation de la clé maître : ré-enveloppe chaque secret chiffré avec la clé courante, sans
 * toucher aux données. Ajouter ici toute nouvelle colonne chiffrée.
 */
import { rewrapSecret, type EncryptedSecret, type Keyring } from '@scoutra/crypto';
import {
  and,
  asc,
  eq,
  gt,
  ne,
  rewrapOrgs,
  schema,
  sql,
  withTenant,
  type Database,
} from '@scoutra/db';

const BATCH = 500;

export interface RewrapReport {
  rewrapped: number;
  /** Secrets illisibles avec les clés fournies : laissés tels quels, à signaler. */
  unreadable: number;
}

export async function rewrapAll(db: Database, keyring: Keyring): Promise<RewrapReport> {
  const report: RewrapReport = { rewrapped: 0, unreadable: 0 };
  const version = keyring.current;
  const attempt = (secret: EncryptedSecret, orgId: string, purpose: string) => {
    try {
      return rewrapSecret(secret, { orgId, purpose }, keyring);
    } catch {
      report.unreadable++;
      return null;
    }
  };
  for (const orgId of await rewrapOrgs(db, version)) {
    await withTenant(db, { orgId }, async (tx) => {
      const keys = await tx
        .select()
        .from(schema.apiCredentials)
        .where(ne(schema.apiCredentials.keyVersion, version));
      for (const k of keys) {
        const next = attempt(
          { v: 1, keyVersion: k.keyVersion, wrappedDek: k.wrappedDek, ciphertext: k.ciphertext },
          orgId,
          `api_credential:${k.provider}`,
        );
        if (!next) continue;
        await tx
          .update(schema.apiCredentials)
          .set({ wrappedDek: next.wrappedDek, keyVersion: next.keyVersion })
          .where(eq(schema.apiCredentials.id, k.id));
        report.rewrapped++;
      }
    });
    // Coordonnées : par lots, curseur sur l'identifiant (les illisibles ne bouclent pas).
    let after = '00000000-0000-0000-0000-000000000000';
    for (;;) {
      const last = await withTenant(db, { orgId }, async (tx) => {
        const contacts = await tx
          .select({
            id: schema.contacts.id,
            channel: schema.contacts.channel,
            value: schema.contacts.valueEncrypted,
          })
          .from(schema.contacts)
          .where(
            and(
              gt(schema.contacts.id, after),
              sql`(${schema.contacts.valueEncrypted}->>'keyVersion')::int <> ${version}`,
            ),
          )
          .orderBy(asc(schema.contacts.id))
          .limit(BATCH);
        for (const c of contacts) {
          const next = attempt(c.value as EncryptedSecret, orgId, `contact:${c.channel}`);
          if (!next) continue;
          await tx
            .update(schema.contacts)
            .set({ valueEncrypted: next })
            .where(eq(schema.contacts.id, c.id));
          report.rewrapped++;
        }
        return contacts.at(-1)?.id;
      });
      if (!last) break;
      after = last;
    }
  }
  return report;
}
