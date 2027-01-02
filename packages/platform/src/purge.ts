/**
 * Nettoyage des copies après une opposition ou un effacement : cellules des tables
 * d'enrichissement et lignes des traitements en masse (entrée et résultat chiffré). Relit tout
 * contre la liste d'opposition : rejouable sans effet de bord.
 */
import {
  FREE_TEXT,
  emitEvent,
  freeTextPage,
  identityHash,
  isDomainSuppressed,
  rewriteRows,
  textsOf,
  type ConsumerHandler,
} from '@scoutra/crm';
import { decryptSecret, encryptSecret, type EncryptedSecret, type Keyring } from '@scoutra/crypto';
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  schema,
  sql,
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

/**
 * Compare un lot de textes à la liste d'opposition (une seule lecture par lot). `redact` masque
 * les coordonnées opposées ; `gone` dit si un texte est ou contient une valeur à ne plus garder.
 */
export async function suppressionMatcher(
  tx: Transaction,
  hashKey: Buffer,
  items: { text: string; countryCode?: string }[],
) {
  const parsed = items.map(({ text, countryCode }) => {
    const emails = (text.match(EMAIL) ?? []).slice(0, 20);
    const phones = (text.replace(EMAIL, ' ').match(PHONE) ?? []).slice(0, 20);
    const domain = DOMAIN.exec(text.trim())?.[1]?.toLowerCase() ?? null;
    return { websiteDomain: domain, emails, phones, countryCode };
  });
  const sup = await suppressionFor(tx, hashKey, parsed);
  const redact = (text: string) =>
    text
      .replace(EMAIL, (e) => (sup.contact('email', e) ? '•••' : e))
      .replace(PHONE, (p) => (sup.contact('phone', p) ? '•••' : p));
  const gone = (text: string) =>
    redact(text) !== text || sup.domain(DOMAIN.exec(text.trim())?.[1]?.toLowerCase() ?? null);
  return { redact, gone };
}

/** Vrai si la valeur d'une cellule ne doit pas (ou plus) être conservée. */
export async function isValueSuppressed(
  tx: Transaction,
  hashKey: Buffer,
  text: string,
  countryCode: string,
): Promise<boolean> {
  const m = await suppressionMatcher(tx, hashKey, [{ text, countryCode }]);
  return m.gone(text) || (await identitySuppressed(tx, hashKey, [text]));
}

interface Record_ {
  name?: string;
  website?: string | null;
  domain?: string;
  countryCode?: string;
  emails: string[];
  phones: string[];
}
export type StoredResult = { company: Record_ | null; website: Record_ | null };
type StoredInput = { domain?: string; name?: string; country?: string; redacted?: true };

/**
 * Résultat d'une ligne de traitement en masse confronté aux oppositions : `gone` (rien à garder)
 * ou coordonnées opposées retirées (`touched`, l'objet est modifié).
 */
export async function scrubResult(
  tx: Transaction,
  hashKey: Buffer,
  rawInput: unknown,
  result: StoredResult | null,
): Promise<{ gone: boolean; touched: boolean }> {
  const input = rawInput as StoredInput;
  const records = [result?.company, result?.website].filter((x): x is Record_ => !!x);
  const domains = [input.domain, ...records.map((x) => x.domain ?? x.website)];
  if (
    input.redacted ||
    (await isDomainSuppressed(tx, hashKey, domains)) ||
    (await identitySuppressed(tx, hashKey, [input.name, ...records.map((x) => x.name), ...domains]))
  )
    return { gone: true, touched: true };
  if (!records.length) return { gone: false, touched: false };
  const sup = await suppressionFor(
    tx,
    hashKey,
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
    const checked = x as { checks?: { value: string }[] };
    if (checked.checks)
      checked.checks = checked.checks.filter(
        (c) => emails.includes(c.value) || phones.includes(c.value),
      );
  }
  return { gone: false, touched };
}

/** Une page d'une étape ; renvoie le curseur de la page suivante de l'étape, ou null. */
type Step = (deps: PurgeDeps, orgId: string, after?: string) => Promise<string | null>;

const unreadable = (what: string, id: string | number) =>
  console.warn(`[purge] ${what} illisible, à vérifier : ${id}`);

const cellsStep: Step = (deps, orgId, after) =>
  withTenant(deps.db, { orgId }, async (tx) => {
    const c = schema.tableCells;
    const r = schema.tableRows;
    const p = schema.prospects;
    const rows = await tx
      .select({ id: c.id, value: c.value, status: p.status, country: p.countryCode })
      .from(c)
      .innerJoin(r, eq(r.id, c.rowId))
      .innerJoin(p, eq(p.id, r.prospectId))
      .where(and(after ? gt(c.id, after) : undefined, isNotNull(c.value)))
      .orderBy(asc(c.id))
      .limit(BATCH);
    const drop: string[] = [];
    const read: { id: string; text: string; countryCode: string }[] = [];
    for (const row of rows) {
      if (row.status === 'suppressed') {
        drop.push(row.id);
        continue;
      }
      try {
        const text = decryptSecret(
          row.value as EncryptedSecret,
          { orgId, purpose: 'table_cell' },
          deps.keyring,
        );
        read.push({ id: row.id, text, countryCode: row.country });
      } catch {
        unreadable('cellule', row.id);
      }
    }
    const match = await suppressionMatcher(tx, deps.hashKey, read);
    for (const x of read)
      if (match.gone(x.text) || (await identitySuppressed(tx, deps.hashKey, [x.text])))
        drop.push(x.id);
    if (drop.length) await tx.delete(c).where(inArray(c.id, drop));
    return rows.length < BATCH ? null : rows.at(-1)!.id;
  });

const bulkStep: Step = (deps, orgId, after) =>
  withTenant(deps.db, { orgId }, async (tx) => {
    const t = schema.bulkItems;
    const context = { orgId, purpose: 'bulk_result' };
    const rows = await tx
      .select()
      .from(t)
      .where(gt(t.id, Number(after ?? 0)))
      .orderBy(asc(t.id))
      .limit(BATCH);
    for (const row of rows) {
      let result: StoredResult | null = null;
      try {
        if (row.result)
          result = JSON.parse(
            decryptSecret(row.result as EncryptedSecret, context, deps.keyring),
          ) as StoredResult;
      } catch {
        unreadable('résultat', row.id);
        continue;
      }
      const { gone, touched } = await scrubResult(tx, deps.hashKey, row.input, result);
      if (!touched || ((row.input as StoredInput).redacted && !row.result)) continue;
      await tx
        .update(t)
        .set(
          gone
            ? { input: { redacted: true }, result: null }
            : { result: encryptSecret(JSON.stringify(result), context, deps.keyring) },
        )
        .where(eq(t.id, row.id));
    }
    return rows.length < BATCH ? null : String(rows.at(-1)!.id);
  });

/** Une étape par table de texte libre : coordonnées opposées masquées. */
const textStep =
  (index: number): Step =>
  (deps, orgId, after) =>
    withTenant(deps.db, { orgId }, async (tx) => {
      const rows = await freeTextPage(
        tx,
        index,
        (column) => sql`${column} ~ '@|[0-9][0-9 ().-]{4,}[0-9]'`,
        { after, limit: BATCH },
      );
      if (rows.length) {
        const [org] = await tx
          .select({ country: schema.organizations.countryCode })
          .from(schema.organizations);
        const match = await suppressionMatcher(
          tx,
          deps.hashKey,
          textsOf(rows, FREE_TEXT[index]!.keys).map((text) => ({
            text,
            countryCode: org?.country,
          })),
        );
        await rewriteRows(tx, index, rows, match.redact);
      }
      return rows.length < BATCH ? null : String(rows.at(-1)!.id);
    });

const STEPS: Step[] = [cellsStep, bulkStep, ...FREE_TEXT.map((_, i) => textStep(i))];

/** Passe complète immédiate (outils et tests) ; le worker, lui, avance page par page. */
export async function purgeCopies(deps: PurgeDeps, orgId: string): Promise<void> {
  for (const step of STEPS) {
    let after: string | null = null;
    do {
      after = await step(deps, orgId, after ?? undefined);
    } while (after);
  }
}

/**
 * Une livraison traite des pages pendant une durée bornée (sous le bail de la livraison), puis
 * passe la main à un événement de suite qui porte le curseur.
 */
export const purgeConsumer = (deps: PurgeDeps, budgetMs = 30_000): ConsumerHandler => ({
  io: async (orgId, e) => {
    const data = e.data as { step?: number; after?: string };
    let index = data.step ?? 0;
    let after = data.after;
    const end = Date.now() + budgetMs;
    do {
      const next = await STEPS[index]!(deps, orgId, after);
      after = next ?? undefined;
      if (!next) index++;
    } while (index < STEPS.length && Date.now() < end);
    if (index >= STEPS.length) return;
    await withTenant(deps.db, { orgId }, (tx) =>
      emitEvent(
        tx,
        orgId,
        'data.purge_requested',
        { step: index, ...(after ? { after } : {}) },
        { consumers: ['purge'], dedupeKey: `purge:${e.id}:next` },
      ),
    );
  },
});
