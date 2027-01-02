/**
 * Tables d'enrichissement : colonnes « champ » et « formule » (gratuites), « cascade » (index puis
 * site, arrêt au premier résultat) et « IA » (question sur la ligne, contenu traité en donnée non
 * fiable). Le coût annoncé est un plafond ; seul un résultat VÉRIFIÉ est débité (email accepté
 * par le serveur, téléphone au format contrôlé) : « non vérifié » et « catch-all » sont gratuits.
 */
import {
  DATA_POLICY_FR,
  allowedChannelsOf,
  canDisclose,
  checkContacts,
  externalData,
  type VerifyDeps,
} from '@scoutra/agents';
import { usageOfError, type LlmClient } from '@scoutra/ai';
import { AppError, isAppError, isIndividualKind, type VerificationLevel } from '@scoutra/core';
import { decryptSecret, encryptSecret, type EncryptedSecret, type Keyring } from '@scoutra/crypto';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  lockOrgQuotas,
  writeAudit,
  recordUsage,
  schema,
  sql,
  withTenant,
  type Database,
  type Transaction,
} from '@scoutra/db';
import { currentCostMode, planFor, publishTenantJob, tableRunJob, type Boss } from '@scoutra/queue';
import { z } from 'zod';
import { COSTS_MC, assertBalance, charge, type Mode } from './billing';
import { enrichCompany, type SiteReader } from './enrich';
import { suppressionFor } from './index-service';
import { isValueSuppressed } from './purge';
import { verifyDepsFrom } from './verify';

export const MAX_TABLES = 50;
export const MAX_ROWS = 2000;
export const MAX_COLUMNS = 30;
export const TABLE_BATCH = 25;
export const CASCADE_PROVIDERS = {
  scoutra_index: COSTS_MC.indexRecord,
  website: COSTS_MC.enrichedCompany,
};

const purpose = 'table_cell';

export const tableInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    source: z
      .object({ type: z.enum(['prospects', 'list', 'mission']), id: z.uuid().optional() })
      .strict(),
  })
  .strict();

export const columnInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    kind: z.enum(['field', 'cascade', 'ai', 'formula']),
    config: z
      .object({
        field: z.string().max(20).optional(),
        providers: z
          .array(z.string().regex(/^[a-z0-9_]{2,40}$/))
          .max(8)
          .optional(),
        prompt: z.string().trim().min(5).max(500).optional(),
        formula: z.string().trim().min(1).max(300).optional(),
      })
      .strict()
      .default({}),
  })
  .strict()
  .superRefine((c, ctx) => {
    const need = { cascade: 'providers', ai: 'prompt', formula: 'formula' } as const;
    const key = c.kind === 'field' ? undefined : need[c.kind];
    if (key && !c.config[key]?.length)
      ctx.addIssue({ code: 'custom', path: ['config', key], message: 'obligatoire' });
  });

export const runInputSchema = z
  .object({
    columnId: z.uuid(),
    limit: z.int().min(1).max(MAX_ROWS).optional(),
    batchSize: z.int().min(1).max(100).optional(),
  })
  .strict();

type Column = typeof schema.tableColumns.$inferSelect;
type ProspectRow = typeof schema.prospects.$inferSelect;
type Who = { orgId: string; userId: string };

const columnView = (c: Column) => ({ id: c.id, name: c.name, kind: c.kind, config: c.config });

async function tableOr404(tx: Transaction, id: string, ownerOnly: string | null) {
  const t = schema.dataTables;
  const [row] = await tx
    .select()
    .from(t)
    .where(and(eq(t.id, id), ownerOnly ? eq(t.createdBy, ownerOnly) : undefined));
  if (!row) throw new AppError('not_found');
  return row;
}

export async function listTables(tx: Transaction, ownerOnly: string | null) {
  const t = schema.dataTables;
  const tables = await tx
    .select()
    .from(t)
    .where(ownerOnly ? eq(t.createdBy, ownerOnly) : undefined)
    .orderBy(desc(t.updatedAt))
    .limit(MAX_TABLES);
  if (!tables.length) return [];
  const ids = tables.map((x) => x.id);
  const columns = await tx
    .select()
    .from(schema.tableColumns)
    .where(inArray(schema.tableColumns.tableId, ids))
    .orderBy(asc(schema.tableColumns.position));
  const counts = await tx
    .select({ id: schema.tableRows.tableId, n: count() })
    .from(schema.tableRows)
    .where(inArray(schema.tableRows.tableId, ids))
    .groupBy(schema.tableRows.tableId);
  return tables.map((x) => ({
    id: x.id,
    name: x.name,
    rowCount: counts.find((c) => c.id === x.id)?.n ?? 0,
    columns: columns.filter((c) => c.tableId === x.id).map(columnView),
    updatedAt: x.updatedAt,
  }));
}

export async function createTable(
  tx: Transaction,
  o: Who & { ownerOnly: string | null },
  input: z.infer<typeof tableInputSchema>,
) {
  await lockOrgQuotas(tx, o.orgId);
  const t = schema.dataTables;
  const [n] = await tx.select({ n: count() }).from(t);
  if ((n?.n ?? 0) >= MAX_TABLES) throw new AppError('quota_exceeded', 'tables');
  const p = schema.prospects;
  const { type, id } = input.source;
  const scope = and(
    sql`${p.deliveredAt} is not null and ${p.status} <> 'suppressed'`,
    o.ownerOnly ? eq(p.ownerUserId, o.ownerOnly) : undefined,
    type === 'list'
      ? sql`exists (select 1 from prospect_list_items i where i.prospect_id = ${p.id}
            ${id ? sql`and i.list_id = ${id}` : sql``})`
      : undefined,
    type === 'mission'
      ? sql`exists (select 1 from mission_runs r where r.campaign_id = ${p.campaignId}
            ${id ? sql`and r.mission_id = ${id}` : sql``})`
      : undefined,
  );
  const prospects = await tx
    .select({ id: p.id })
    .from(p)
    .where(scope)
    .orderBy(desc(p.deliveredAt))
    .limit(MAX_ROWS);
  const [table] = await tx
    .insert(t)
    .values({
      organizationId: o.orgId,
      createdBy: o.userId,
      name: input.name,
      source: input.source,
    })
    .returning();
  for (let i = 0; i < prospects.length; i += 500)
    await tx.insert(schema.tableRows).values(
      prospects.slice(i, i + 500).map((x, k) => ({
        organizationId: o.orgId,
        tableId: table!.id,
        prospectId: x.id,
        position: i + k,
      })),
    );
  // Colonne de départ : le nom.
  await tx.insert(schema.tableColumns).values({
    organizationId: o.orgId,
    tableId: table!.id,
    name: 'Nom',
    kind: 'field',
    config: { field: 'name' },
    position: 0,
  });
  return { id: table!.id, name: table!.name, rowCount: prospects.length, columns: [] };
}

export async function addColumn(
  tx: Transaction,
  o: Who & { ownerOnly: string | null },
  tableId: string,
  input: z.infer<typeof columnInputSchema>,
) {
  await tableOr404(tx, tableId, o.ownerOnly);
  await lockOrgQuotas(tx, o.orgId);
  const c = schema.tableColumns;
  const [n] = await tx.select({ n: count() }).from(c).where(eq(c.tableId, tableId));
  if ((n?.n ?? 0) >= MAX_COLUMNS) throw new AppError('quota_exceeded', 'colonnes');
  const [row] = await tx
    .insert(c)
    .values({
      organizationId: o.orgId,
      tableId,
      name: input.name,
      kind: input.kind,
      config: input.config,
      position: n?.n ?? 0,
    })
    .returning();
  return columnView(row!);
}

const FIELD_ALIASES: Record<string, string> = {
  nom: 'name',
  name: 'name',
  pays: 'country',
  country: 'country',
  ville: 'city',
  city: 'city',
  site: 'website',
  website: 'website',
  email: 'email',
  'e-mail': 'email',
  telephone: 'phone',
  téléphone: 'phone',
  phone: 'phone',
  score: 'score',
  categorie: 'category',
  catégorie: 'category',
  category: 'category',
};
export const fieldOf = (name: string, field?: string) =>
  FIELD_ALIASES[(field ?? name).trim().toLowerCase()] ?? null;

/** Valeurs d'un prospect (coordonnées : livré et canal autorisé seulement). */
function baseValues(
  p: ProspectRow,
  contacts: { channel: string; value: () => string | null; status: string }[],
) {
  const allowed = allowedChannelsOf(p.channelDecisions);
  const contact = (channel: 'email' | 'phone') => {
    if (!canDisclose({ channel, delivered: !!p.deliveredAt, allowedChannels: allowed })) return '';
    return contacts.find((c) => c.channel === channel && c.status !== 'invalid')?.value() ?? '';
  };
  const attrs = (p.attributes ?? {}) as Record<string, unknown>;
  return {
    name: p.displayName,
    country: p.countryCode,
    city: p.city ?? '',
    website: p.websiteDomain ?? '',
    email: contact('email'),
    phone: contact('phone'),
    score: p.score === null ? '' : String(p.score),
    category: typeof attrs.category === 'string' ? attrs.category : '',
  } as Record<string, string>;
}

/** Formule : remplacement de `{champ}` ou `{Nom de colonne}` ; aucune évaluation de code. */
export function applyFormula(formula: string, values: Record<string, string>): string {
  const lower = new Map(Object.entries(values).map(([k, v]) => [k.toLowerCase(), v]));
  return formula
    .replace(/\{([^{}]{1,80})\}/g, (_, key: string) => {
      const k = key.trim().toLowerCase();
      return lower.get(FIELD_ALIASES[k] ?? k) ?? lower.get(k) ?? '';
    })
    .slice(0, 2000);
}

async function loadRows(
  tx: Transaction,
  orgId: string,
  keyring: Keyring,
  rows: (typeof schema.tableRows.$inferSelect)[],
) {
  const ids = rows.map((r) => r.prospectId);
  const prospects = ids.length
    ? await tx.select().from(schema.prospects).where(inArray(schema.prospects.id, ids))
    : [];
  const contacts = ids.length
    ? await tx.select().from(schema.contacts).where(inArray(schema.contacts.prospectId, ids))
    : [];
  return rows.flatMap((r) => {
    const p = prospects.find((x) => x.id === r.prospectId);
    if (!p || p.status === 'suppressed') return [];
    const values = baseValues(
      p,
      contacts
        .filter((c) => c.prospectId === p.id)
        .map((c) => ({
          channel: c.channel,
          status: c.verificationStatus,
          value: () => {
            try {
              return decryptSecret(
                c.valueEncrypted as EncryptedSecret,
                { orgId, purpose: `contact:${c.channel}` },
                keyring,
              );
            } catch {
              return null;
            }
          },
        })),
    );
    return [{ row: r, prospect: p, values }];
  });
}

export async function getTable(
  tx: Transaction,
  o: {
    orgId: string;
    userId?: string;
    keyring: Keyring;
    hashKey: Buffer;
    ownerOnly: string | null;
  },
  id: string,
  page = { limit: 200, offset: 0 },
) {
  const table = await tableOr404(tx, id, o.ownerOnly);
  const columns = await tx
    .select()
    .from(schema.tableColumns)
    .where(eq(schema.tableColumns.tableId, id))
    .orderBy(asc(schema.tableColumns.position));
  const [n] = await tx
    .select({ n: count() })
    .from(schema.tableRows)
    .where(eq(schema.tableRows.tableId, id));
  const rows = await tx
    .select()
    .from(schema.tableRows)
    .where(eq(schema.tableRows.tableId, id))
    .orderBy(asc(schema.tableRows.position))
    .limit(page.limit)
    .offset(page.offset);
  const loaded = await loadRows(tx, o.orgId, o.keyring, rows);
  const cells = rows.length
    ? await tx
        .select()
        .from(schema.tableCells)
        .where(
          inArray(
            schema.tableCells.rowId,
            rows.map((r) => r.id),
          ),
        )
    : [];
  const decrypted = cells.map((c) => ({
    ...c,
    text: c.value
      ? decryptSecret(c.value as EncryptedSecret, { orgId: o.orgId, purpose }, o.keyring)
      : null,
  }));
  // Oppositions saisies après l'enrichissement : la valeur n'est plus montrée.
  const sup = await suppressionFor(
    tx,
    o.hashKey,
    decrypted
      .filter((c) => c.text)
      .map((c) => ({
        websiteDomain: null,
        emails: c.text!.includes('@') ? [c.text!] : [],
        phones: /^\+?[\d ().-]{6,}$/.test(c.text!) ? [c.text!] : [],
      })),
  );
  const visible = (v: string | null) =>
    v && ((v.includes('@') && sup.contact('email', v)) || sup.contact('phone', v)) ? null : v;
  const shown =
    columns.some((c) => c.kind === 'cascade' || c.kind === 'formula') ||
    columns.some((c) =>
      ['email', 'phone'].includes(fieldOf(c.name, (c.config as { field?: string }).field) ?? ''),
    );
  if (shown && loaded.length)
    await writeAudit(tx, {
      orgId: o.orgId,
      actorType: 'user',
      actorUserId: o.userId,
      action: 'prospect.contacts_viewed',
      targetType: 'data_table',
      targetId: table.id,
      metadata: { rows: loaded.length },
    });
  return {
    id: table.id,
    name: table.name,
    rowCount: n?.n ?? 0,
    columns: columns.map(columnView),
    updatedAt: table.updatedAt,
    rows: loaded.map(({ row, values }) => {
      const out: Record<string, unknown> = {};
      const named: Record<string, string> = { ...values };
      for (const c of columns) {
        const config = c.config as { field?: string; formula?: string };
        if (c.kind === 'field' || c.kind === 'formula') {
          const field = c.kind === 'field' ? fieldOf(c.name, config.field) : null;
          const value =
            c.kind === 'formula'
              ? applyFormula(config.formula ?? '', named)
              : field
                ? (values[field] ?? '')
                : '';
          out[c.id] = { value: value || null, state: value ? 'done' : 'empty' };
          named[c.name] = value;
          continue;
        }
        const cell = decrypted.find((x) => x.rowId === row.id && x.columnId === c.id);
        const value = visible(cell?.text ?? null);
        out[c.id] = cell
          ? { value, state: cell.state, source: cell.source, cost: cell.costMc / 1000 }
          : { value: null, state: 'empty' };
        named[c.name] = value ?? '';
      }
      return { id: row.id, cells: out };
    }),
  };
}

async function columnOr404(tx: Transaction, columnId: string, ownerOnly: string | null) {
  const [c] = await tx
    .select()
    .from(schema.tableColumns)
    .where(eq(schema.tableColumns.id, columnId));
  if (!c) throw new AppError('not_found');
  await tableOr404(tx, c.tableId, ownerOnly);
  return c;
}

/** Prix maximal d'une cellule de la colonne, en millicrédits. */
export function cellPriceMc(c: Pick<Column, 'kind' | 'config'>): number {
  if (c.kind === 'ai') return COSTS_MC.aiCell;
  if (c.kind !== 'cascade') return 0;
  const providers = (c.config as { providers?: string[] }).providers ?? [];
  return Math.max(
    0,
    ...providers.map((p) => CASCADE_PROVIDERS[p as keyof typeof CASCADE_PROVIDERS] ?? 0),
  );
}

async function pendingRows(tx: Transaction, column: Column, limit: number) {
  const r = schema.tableRows;
  return tx
    .select()
    .from(r)
    .where(
      and(
        eq(r.tableId, column.tableId),
        sql`not exists (select 1 from table_cells c where c.row_id = ${r.id}
              and c.column_id = ${column.id} and c.state in ('done', 'not_found', 'unverified', 'probable', 'running', 'queued'))`,
      ),
    )
    .orderBy(asc(r.position))
    .limit(limit);
}

/** Coût annoncé AVANT exécution : au plus `high` ; rien n'est débité sans résultat. */
export async function estimateColumn(tx: Transaction, columnId: string, ownerOnly: string | null) {
  const column = await columnOr404(tx, columnId, ownerOnly);
  const cells = (await pendingRows(tx, column, MAX_ROWS)).length;
  return { cells, low: 0, high: (cells * cellPriceMc(column)) / 1000 };
}

export async function runColumn(
  db: Database,
  boss: () => Promise<Boss>,
  o: Who & { mode: Mode; ownerOnly: string | null },
  tableId: string,
  input: z.infer<typeof runInputSchema>,
) {
  const queued = await withTenant(db, o, async (tx) => {
    const column = await columnOr404(tx, input.columnId, o.ownerOnly);
    if (column.tableId !== tableId) throw new AppError('not_found');
    if (column.kind !== 'cascade' && column.kind !== 'ai')
      throw new AppError('invalid_input', 'colonne calculée à la lecture');
    const rows = await pendingRows(tx, column, input.limit ?? MAX_ROWS);
    if (rows.length) {
      await tx
        .insert(schema.tableCells)
        .values(
          rows.map((r) => ({
            organizationId: o.orgId,
            rowId: r.id,
            columnId: column.id,
            state: 'queued',
          })),
        )
        .onConflictDoUpdate({
          target: [
            schema.tableCells.organizationId,
            schema.tableCells.rowId,
            schema.tableCells.columnId,
          ],
          set: { state: 'queued', updatedAt: new Date() },
        });
    }
    return { n: rows.length, price: cellPriceMc(column) };
  });
  if (queued.n) {
    await assertBalance(db, o.mode, o.orgId, queued.price);
    await publishTenantJob(
      await boss(),
      db,
      tableRunJob,
      { organizationId: o.orgId, columnId: input.columnId },
      { refType: 'table_column', refId: input.columnId, userId: o.userId },
    );
  }
  return { queued: queued.n };
}

const aiSchema = z.object({
  answer: z.string().max(500).nullable(),
  evidence: z.string().max(500).nullable(),
});

export interface TableDeps {
  db: Database;
  mode: Mode;
  keyring: Keyring;
  hashKey: Buffer;
  llm: LlmClient;
  readSite?: SiteReader;
  verify?: VerifyDeps;
}

interface Found {
  value: string | null;
  source: string | null;
  state: 'done' | 'not_found' | 'unverified' | 'probable' | 'error';
  costMc: number;
  usage?: { inputTokens: number; outputTokens: number; costMicroUsd: number };
}

const defaultVerify = verifyDepsFrom(undefined);
const STATE_OF: Record<Exclude<VerificationLevel, 'invalid'>, Found['state']> = {
  verified: 'done',
  probable: 'probable',
  unverified: 'unverified',
};

/**
 * Fournisseurs dans l'ordre, arrêt à la première valeur VÉRIFIÉE (seule débitée). À défaut, la
 * meilleure valeur non vérifiée est rendue gratuitement avec son statut ; une valeur refusée
 * (adresse inexistante ou jetable) n'est jamais rendue.
 */
async function cascade(
  deps: TableDeps,
  orgId: string,
  senderCountry: string,
  column: Column,
  values: Record<string, string>,
): Promise<Found> {
  const target = fieldOf(column.name) ?? 'email';
  const verify = deps.verify ?? defaultVerify;
  let fallback: Found | null = null;
  for (const provider of (column.config as { providers?: string[] }).providers ?? []) {
    if (provider !== 'scoutra_index' && provider !== 'website') continue;
    const input = {
      ...(values.website ? { domain: values.website } : {}),
      name: values.name,
      country: values.country,
      city: values.city || undefined,
      deep: provider === 'website',
    };
    const r = await enrichCompany(
      deps.db,
      { orgId, senderCountry, hashKey: deps.hashKey, readSite: deps.readSite, verify },
      input as never,
    );
    if (target === 'website') {
      const value = r.company?.website;
      if (value)
        return { value, source: provider, state: 'done', costMc: CASCADE_PROVIDERS[provider] };
      continue;
    }
    const checks =
      provider === 'website'
        ? (r.website?.checks ?? [])
        : await checkContacts(
            { emails: r.company?.emails ?? [], phones: r.company?.phones ?? [] },
            values.country,
            verify,
          );
    const channel = target === 'phone' ? 'phone' : 'email';
    for (const c of checks) {
      if (c.channel !== channel || c.level === 'invalid') continue;
      const found: Found = {
        value: c.value,
        source: provider,
        state: STATE_OF[c.level],
        costMc: c.level === 'verified' ? CASCADE_PROVIDERS[provider] : 0,
      };
      if (c.level === 'verified') return found;
      if (!fallback || (c.level === 'probable' && fallback.state === 'unverified'))
        fallback = found;
    }
  }
  return fallback ?? { value: null, source: null, state: 'not_found', costMc: 0 };
}

/** Refus d'un appel IA : garde-fou de coût réel ou plafond du jour (revue M4). */
async function aiBlocked(deps: TableDeps, orgId: string): Promise<string | null> {
  if (deps.mode === 'license') return null;
  return withTenant(deps.db, { orgId }, async (tx) => {
    const now = new Date();
    if ((await currentCostMode(tx, deps.mode, now)) === 'free_only') return 'cost_guard';
    const u = schema.usageEvents;
    const [today] = await tx
      .select({ n: count() })
      .from(u)
      .where(
        and(eq(u.source, 'table_column'), gte(u.createdAt, new Date(now.setUTCHours(0, 0, 0, 0)))),
      );
    const { plan } = await planFor(tx, new Date());
    return (today?.n ?? 0) >= plan.aiCellsPerDay ? 'daily_cap' : null;
  });
}

async function askAi(
  deps: TableDeps,
  column: Column,
  values: Record<string, string>,
): Promise<Found> {
  if (!deps.llm.available)
    return { value: null, source: 'ai_unavailable', state: 'error', costMc: 0 };
  // Jamais de coordonnée dans le prompt (minimisation).
  const { email: _e, phone: _p, ...safe } = values;
  const data = JSON.stringify(safe);
  const r = await deps.llm.generate({
    agent: 'table_column',
    tier: 'fast',
    effort: 'low',
    system: `Tu réponds à UNE question sur une entreprise à partir des seules données fournies. Si les données ne permettent pas de répondre, answer = null. evidence = extrait EXACT des données qui justifie la réponse, sinon null.\n\n${DATA_POLICY_FR}`,
    input: `Question (consigne de l'utilisateur) : ${externalData('question', (column.config as { prompt?: string }).prompt ?? '', 500)}\n${externalData('ligne', data, 4000)}`,
    schema: aiSchema,
    maxOutputTokens: 600,
  });
  const answer = r.output.answer?.trim() || null;
  const evidence = r.output.evidence?.trim();
  return {
    value: answer,
    source: 'ai',
    state: !answer
      ? 'not_found'
      : evidence && data.toLowerCase().includes(evidence.toLowerCase())
        ? 'done'
        : 'unverified',
    costMc: answer ? COSTS_MC.aiCell : 0,
    usage: r.usage,
  };
}

/** Un lot de cellules en attente. Solde épuisé : les cellules restantes passent en erreur. */
export async function runTableBatch(
  deps: TableDeps,
  orgId: string,
  columnId: string,
): Promise<'done' | 'more'> {
  const cells = schema.tableCells;
  const loaded = await withTenant(deps.db, { orgId }, async (tx) => {
    const [column] = await tx
      .select()
      .from(schema.tableColumns)
      .where(eq(schema.tableColumns.id, columnId));
    if (!column) return null;
    const pending = await tx
      .select()
      .from(cells)
      .where(and(eq(cells.columnId, columnId), inArray(cells.state, ['queued', 'running'])))
      .limit(TABLE_BATCH);
    if (!pending.length) return null;
    await tx
      .update(cells)
      .set({ state: 'running' })
      .where(
        inArray(
          cells.id,
          pending.map((c) => c.id),
        ),
      );
    const rows = await tx
      .select()
      .from(schema.tableRows)
      .where(
        inArray(
          schema.tableRows.id,
          pending.map((c) => c.rowId),
        ),
      );
    const [org] = await tx
      .select({ country: schema.organizations.countryCode })
      .from(schema.organizations);
    return {
      column,
      pending,
      rows: await loadRows(tx, orgId, deps.keyring, rows),
      country: org!.country,
    };
  });
  if (!loaded) return 'done';
  for (const cell of loaded.pending) {
    const row = loaded.rows.find((r) => r.row.id === cell.rowId);
    let found: Found = { value: null, source: null, state: 'error', costMc: 0 };
    let exhausted = false;
    try {
      if (row) {
        // Solde vérifié AVANT le travail : pas de résultat produit sans pouvoir le débiter.
        await assertBalance(deps.db, deps.mode, orgId, cellPriceMc(loaded.column));
        const blocked = loaded.column.kind === 'ai' ? await aiBlocked(deps, orgId) : null;
        found = blocked
          ? { value: null, source: blocked, state: 'error', costMc: 0 }
          : loaded.column.kind === 'ai'
            ? await askAi(deps, loaded.column, row.values)
            : // Un particulier n'est jamais traité comme une entreprise (revue B7).
              isIndividualKind(row.prospect.kind)
              ? { value: null, source: 'individual', state: 'not_found', costMc: 0 }
              : await cascade(deps, orgId, loaded.country, loaded.column, row.values);
      }
    } catch (err) {
      // Un appel IA en échec est compté aussi (coût réel et plafond du jour).
      const usage = usageOfError(err);
      if (usage) found = { ...found, usage };
      exhausted = isAppError(err) && err.code === 'insufficient_credits';
      if (exhausted)
        found = { value: null, source: 'insufficient_credits', state: 'error', costMc: 0 };
    }
    await withTenant(deps.db, { orgId }, async (tx) => {
      const cost = await charge(tx, deps.mode, {
        orgId,
        amountMc: found.costMc,
        key: `cell:${cell.id}`,
        refType: 'table_cell',
        refId: cell.id,
      });
      if (found.usage)
        await recordUsage(tx, {
          orgId,
          kind: 'llm',
          provider: deps.llm.provider,
          source: 'table_column',
          inputTokens: found.usage.inputTokens,
          outputTokens: found.usage.outputTokens,
          costMicroUsd: found.usage.costMicroUsd,
        });
      // Opposition arrivée pendant le calcul : la valeur n'est pas écrite.
      if (
        found.value &&
        row &&
        (await isValueSuppressed(tx, deps.hashKey, found.value, row.prospect.countryCode))
      )
        found = { ...found, value: null, state: 'not_found' };
      await tx
        .update(cells)
        .set({
          state: found.state,
          source: found.source,
          costMc: cost,
          value: found.value ? encryptSecret(found.value, { orgId, purpose }, deps.keyring) : null,
          updatedAt: new Date(),
        })
        .where(eq(cells.id, cell.id));
      if (exhausted)
        await tx
          .update(cells)
          .set({ state: 'error', source: 'insufficient_credits' })
          .where(and(eq(cells.columnId, columnId), inArray(cells.state, ['queued', 'running'])));
    });
    if (exhausted) return 'done';
  }
  return loaded.pending.length === TABLE_BATCH ? 'more' : 'done';
}
