/**
 * Nettoyage des copies après une opposition ou un effacement : cellules des tables
 * d'enrichissement et lignes des traitements en masse (entrée et résultat chiffré). Relit tout
 * contre la liste d'opposition : rejouable sans effet de bord.
 */
import { identityHash, isDomainSuppressed, type ConsumerHandler } from '@scoutra/crm';
import { decryptSecret, encryptSecret, type EncryptedSecret, type Keyring } from '@scoutra/crypto';
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  schema,
  withTenant,
  type Database,
  type Transaction,
} from '@scoutra/db';
import { suppressionFor } from './index-service';

export interface PurgeDeps {
  db: Database;
  keyring: Keyring;
  hashKey: Buffer;
}

const BATCH = 200;
const EMAIL = /[^\s@<>()[\]",;:]+@[^\s@<>()[\]",;:]+\.[a-z]{2,}/gi;
const PHONE = /\+?\d[\d ().-]{4,}\d/g;
const DOMAIN = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\/\S*)?$/i;

/** Vrai si l'un de ces noms ou adresses web désigne une personne effacée ou opposée. */
async function identitySuppressed(
  tx: Transaction,
  hashKey: Buffer,
  values: (string | null | undefined)[],
): Promise<boolean> {
  const hashes = values.flatMap((v) =>
    v ? [identityHash('name', v, hashKey), identityHash('url', v, hashKey)] : [],
  );
  if (!hashes.length) return false;
  const [hit] = await tx
    .select({ id: schema.suppressionList.id })
    .from(schema.suppressionList)
    .where(inArray(schema.suppressionList.valueHash, hashes))
    .limit(1);
  return !!hit;
}

/** Vrai si le texte d'une cellule contient une valeur à ne plus conserver. */
async function textSuppressed(
  tx: Transaction,
  hashKey: Buffer,
  text: string,
  countryCode: string,
): Promise<boolean> {
  const emails = (text.match(EMAIL) ?? []).slice(0, 20);
  const phones = (text.replace(EMAIL, ' ').match(PHONE) ?? []).slice(0, 20);
  const domain = DOMAIN.exec(text.trim())?.[1]?.toLowerCase() ?? null;
  const sup = await suppressionFor(tx, hashKey, [
    { websiteDomain: domain, emails, phones, countryCode },
  ]);
  return (
    sup.domain(domain) ||
    emails.some((e) => sup.contact('email', e)) ||
    phones.some((p) => sup.contact('phone', p)) ||
    (await identitySuppressed(tx, hashKey, [text]))
  );
}

async function purgeCells(deps: PurgeDeps, orgId: string): Promise<number> {
  const c = schema.tableCells;
  const r = schema.tableRows;
  const p = schema.prospects;
  let after = '00000000-0000-0000-0000-000000000000';
  let removed = 0;
  for (;;) {
    const page = await withTenant(deps.db, { orgId }, async (tx) => {
      const rows = await tx
        .select({ id: c.id, value: c.value, status: p.status, country: p.countryCode })
        .from(c)
        .innerJoin(r, eq(r.id, c.rowId))
        .innerJoin(p, eq(p.id, r.prospectId))
        .where(and(gt(c.id, after), isNotNull(c.value)))
        .orderBy(asc(c.id))
        .limit(BATCH);
      const drop: string[] = [];
      for (const row of rows) {
        const text = decryptSecret(
          row.value as EncryptedSecret,
          { orgId, purpose: 'table_cell' },
          deps.keyring,
        );
        if (
          row.status === 'suppressed' ||
          (await textSuppressed(tx, deps.hashKey, text, row.country))
        )
          drop.push(row.id);
      }
      if (drop.length) await tx.delete(c).where(inArray(c.id, drop));
      return { last: rows.at(-1)?.id, size: rows.length, dropped: drop.length };
    });
    removed += page.dropped;
    if (page.size < BATCH) return removed;
    after = page.last!;
  }
}

interface Record_ {
  name?: string;
  website?: string | null;
  domain?: string;
  countryCode?: string;
  emails: string[];
  phones: string[];
}
type StoredResult = { company: Record_ | null; website: Record_ | null };
type StoredInput = { domain?: string; name?: string; country?: string; redacted?: true };

async function purgeBulk(deps: PurgeDeps, orgId: string): Promise<number> {
  const t = schema.bulkItems;
  const context = { orgId, purpose: 'bulk_result' };
  let after = 0;
  let changed = 0;
  for (;;) {
    const page = await withTenant(deps.db, { orgId }, async (tx) => {
      const rows = await tx.select().from(t).where(gt(t.id, after)).orderBy(asc(t.id)).limit(BATCH);
      let n = 0;
      for (const row of rows) {
        const input = row.input as StoredInput;
        const result = row.result
          ? (JSON.parse(
              decryptSecret(row.result as EncryptedSecret, context, deps.keyring),
            ) as StoredResult)
          : null;
        const records = [result?.company, result?.website].filter((x): x is Record_ => !!x);
        const domains = [input.domain, ...records.map((x) => x.domain ?? x.website)];
        const gone =
          (await isDomainSuppressed(tx, deps.hashKey, domains)) ||
          (await identitySuppressed(tx, deps.hashKey, [
            input.name,
            ...records.map((x) => x.name),
            ...domains,
          ]));
        if (gone) {
          if (input.redacted && !result) continue;
          await tx
            .update(t)
            .set({ input: { redacted: true }, result: null })
            .where(eq(t.id, row.id));
          n++;
          continue;
        }
        if (!result) continue;
        const sup = await suppressionFor(
          tx,
          deps.hashKey,
          records.map((x) => ({
            websiteDomain: x.domain ?? x.website ?? null,
            emails: x.emails,
            phones: x.phones,
            countryCode: x.countryCode ?? input.country,
          })),
        );
        let touched = false;
        for (const x of records) {
          const emails = x.emails.filter((e) => !sup.contact('email', e));
          const phones = x.phones.filter((v) => !sup.contact('phone', v));
          touched ||= emails.length !== x.emails.length || phones.length !== x.phones.length;
          Object.assign(x, { emails, phones });
        }
        if (!touched) continue;
        await tx
          .update(t)
          .set({ result: encryptSecret(JSON.stringify(result), context, deps.keyring) })
          .where(eq(t.id, row.id));
        n++;
      }
      return { last: rows.at(-1)?.id, size: rows.length, changed: n };
    });
    changed += page.changed;
    if (page.size < BATCH) return changed;
    after = page.last!;
  }
}

export async function purgeCopies(deps: PurgeDeps, orgId: string) {
  return { cells: await purgeCells(deps, orgId), bulkItems: await purgeBulk(deps, orgId) };
}

export const purgeConsumer = (deps: PurgeDeps): ConsumerHandler => ({
  io: async (orgId) => {
    await purgeCopies(deps, orgId);
  },
});
