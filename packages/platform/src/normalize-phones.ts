/**
 * Migration de données (une fois) : les numéros collectés avant la normalisation passent en E.164
 * (empreinte comprise), les consentements suivent, et les numéros opposés sont retirés.
 */
import { normalizePhone } from '@scoutra/agents';
import { phoneHashes, removeContacts } from '@scoutra/crm';
import {
  decryptSecret,
  encryptSecret,
  keyedHash,
  type EncryptedSecret,
  type Keyring,
} from '@scoutra/crypto';
import {
  and,
  eq,
  inArray,
  phoneContactOrgs,
  schema,
  sql,
  withTenant,
  type Database,
} from '@scoutra/db';

const NAME = 'phones-e164';

export async function normalizePhones(
  db: Database,
  keyring: Keyring,
  hashKey: Buffer,
): Promise<{ updated: number; removed: number } | null> {
  const m = schema.dataMigrations;
  const [done] = await db.select().from(m).where(eq(m.name, NAME));
  if (done) return null;
  const report = { updated: 0, removed: 0 };
  const c = schema.contacts;
  for (const orgId of await phoneContactOrgs(db)) {
    await withTenant(db, { orgId }, async (tx) => {
      const rows = await tx
        .select({ contact: c, country: schema.prospects.countryCode })
        .from(c)
        .innerJoin(schema.prospects, eq(schema.prospects.id, c.prospectId))
        .where(eq(c.channel, 'phone'));
      for (const { contact, country } of rows) {
        let value: string;
        try {
          value = decryptSecret(
            contact.valueEncrypted as EncryptedSecret,
            { orgId, purpose: 'contact:phone' },
            keyring,
          );
        } catch {
          continue;
        }
        const next = normalizePhone(value, country);
        const hash = keyedHash(next, hashKey, 'contact:phone');
        const [blocked] = await tx
          .select({ id: schema.suppressionList.id })
          .from(schema.suppressionList)
          .where(inArray(schema.suppressionList.valueHash, phoneHashes(value, hashKey, country)));
        if (blocked) {
          await removeContacts(tx, orgId, { reason: 'opposition', where: eq(c.id, contact.id) });
          report.removed++;
          continue;
        }
        if (hash === contact.valueHash) continue;
        const o = schema.messagingOptins;
        await tx
          .update(o)
          .set({ valueHash: hash })
          .where(
            and(
              eq(o.prospectId, contact.prospectId),
              eq(o.valueHash, contact.valueHash),
              sql`not exists (select 1 from messaging_optins x where x.prospect_id =
                ${contact.prospectId} and x.value_hash = ${hash})`,
            ),
          );
        const [twin] = await tx
          .select({ id: c.id })
          .from(c)
          .where(and(eq(c.prospectId, contact.prospectId), eq(c.valueHash, hash)));
        if (twin) await tx.delete(c).where(eq(c.id, contact.id));
        else
          await tx
            .update(c)
            .set({
              valueEncrypted: encryptSecret(next, { orgId, purpose: 'contact:phone' }, keyring),
              valueHash: hash,
            })
            .where(eq(c.id, contact.id));
        report.updated++;
      }
    });
  }
  await db.insert(m).values({ name: NAME }).onConflictDoNothing();
  return report;
}
