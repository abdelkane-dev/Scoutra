/**
 * Rotation de la clé maître : ré-enveloppe chaque secret chiffré avec la clé courante, sans
 * toucher aux données. Ajouter ici ET dans app_rewrap_orgs toute nouvelle colonne chiffrée
 * (les réponses d'idempotence, gardées 24 h, ne sont pas reprises).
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
  const stale = (column: unknown) =>
    sql`${column} is not null and (${column}->>'keyVersion')::int <> ${version}`;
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
    // Autres secrets en colonne JSON (webhooks, boîtes d'envoi, résultats en masse, tables).
    await withTenant(db, { orgId }, async (tx) => {
      const w = schema.webhooks;
      for (const row of await tx.select({ id: w.id, v: w.secret }).from(w).where(stale(w.secret))) {
        const next = attempt(row.v as EncryptedSecret, orgId, 'webhook_secret');
        if (next) {
          await tx.update(w).set({ secret: next }).where(eq(w.id, row.id));
          report.rewrapped++;
        }
      }
      const m = schema.mailboxes;
      for (const row of await tx.select({ id: m.id, v: m.tokens }).from(m).where(stale(m.tokens))) {
        const next = attempt(row.v as EncryptedSecret, orgId, 'mailbox_token');
        if (next) {
          await tx.update(m).set({ tokens: next }).where(eq(m.id, row.id));
          report.rewrapped++;
        }
      }
      const n = schema.connections;
      for (const row of await tx
        .select({ id: n.id, v: n.auth, connector: n.connector })
        .from(n)
        .where(stale(n.auth))) {
        const next = attempt(row.v as EncryptedSecret, orgId, `connector:${row.connector}`);
        if (next) {
          await tx.update(n).set({ auth: next }).where(eq(n.id, row.id));
          report.rewrapped++;
        }
      }
      const d = schema.eventDeliveries;
      for (const row of await tx
        .select({ id: d.id, v: d.secret })
        .from(d)
        .where(sql`${d.secret} is not null`)) {
        const items = row.v as { channel: string; value: EncryptedSecret }[];
        if (items.every((i) => i.value.keyVersion === version)) continue;
        const next = items.map((i) => ({
          channel: i.channel,
          value: attempt(i.value, orgId, `contact:${i.channel}`) ?? i.value,
        }));
        await tx.update(d).set({ secret: next }).where(eq(d.id, row.id));
        report.rewrapped++;
      }
      const b = schema.bulkItems;
      for (const row of await tx.select({ id: b.id, v: b.result }).from(b).where(stale(b.result))) {
        const next = attempt(row.v as EncryptedSecret, orgId, 'bulk_result');
        if (next) {
          await tx.update(b).set({ result: next }).where(eq(b.id, row.id));
          report.rewrapped++;
        }
      }
      const c = schema.tableCells;
      for (const row of await tx.select({ id: c.id, v: c.value }).from(c).where(stale(c.value))) {
        const next = attempt(row.v as EncryptedSecret, orgId, 'table_cell');
        if (next) {
          await tx.update(c).set({ value: next }).where(eq(c.id, row.id));
          report.rewrapped++;
        }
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
