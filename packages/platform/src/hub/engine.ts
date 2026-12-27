/**
 * Moteur de synchronisation : ce qui sort (droits des sources, oppositions, validation humaine),
 * mappage, déduplication, liens avec les fiches distantes, journal par exécution.
 */
import { legalAudience, playbookFor } from '@scoutra/agents';
import { evaluate } from '@scoutra/compliance';
import {
  PermanentDeliveryError,
  RetryLaterError,
  emitEvent,
  isDomainSuppressed,
  logActivity,
  outputProspects,
  phoneHashes,
  prospectWhere,
  subjectHash,
  type Actor,
  type ConsumerHandler,
  type DomainEvent,
} from '@scoutra/crm';
import { AppError, isIndividualKind } from '@scoutra/core';
import { decryptSecret, encryptSecret, sha256Hex, type EncryptedSecret } from '@scoutra/crypto';
import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lockOrgQuotas,
  schema,
  sql,
  withTenant,
  writeAudit,
  type Transaction,
} from '@scoutra/db';
import { connectorSyncJob, publishTenantJob } from '@scoutra/queue';
import { z } from 'zod';
import { recipientFor } from '../mail';
import { approvedTemplates, sendTemplate } from './adapters/messaging';
import {
  connectionOr404,
  connectorOf,
  execute,
  type Connection,
  type HubDeps,
  type Who,
} from './core';
import { ProviderError } from './http';
import type { Ctx, OutRecord, SourceField } from './types';

const base = (deps: HubDeps) => deps.baseUrl.replace(/\/$/, '');

// ---- Ce qui peut sortir ------------------------------------------------------------------------

export interface Candidate extends OutRecord {
  emails: string[];
}

/** Mission avec validation humaine : rien ne sort avant approbation (revue B3). */
async function pendingApproval(tx: Transaction, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const p = schema.prospects;
  const rows = await tx
    .select({ id: p.id })
    .from(p)
    .innerJoin(schema.missionRuns, eq(schema.missionRuns.campaignId, p.campaignId))
    .innerJoin(schema.missions, eq(schema.missions.id, schema.missionRuns.missionId))
    .where(
      and(
        inArray(p.id, ids),
        eq(schema.missions.validateProspects, true),
        sql`not exists (select 1 from today_actions a where a.prospect_id = ${p.id}
              and a.action = 'approved')`,
      ),
    );
  return new Set(rows.map((r) => r.id));
}

export async function outRecords(
  deps: HubDeps,
  tx: Transaction,
  orgId: string,
  ids: string[],
): Promise<{ records: Candidate[]; excluded: { ref: string; code: string }[] }> {
  const p = schema.prospects;
  const rows = ids.length ? await tx.select().from(p).where(inArray(p.id, ids)) : [];
  const excluded: { ref: string; code: string }[] = [];
  const waiting = await pendingApproval(tx, ids);
  const ok = rows.filter((r) => {
    const code =
      r.status === 'suppressed' || r.status === 'rejected'
        ? 'excluded'
        : !r.deliveredAt
          ? 'not_delivered'
          : waiting.has(r.id)
            ? 'not_approved'
            : null;
    if (code) excluded.push({ ref: r.id, code });
    return !code;
  });
  const { items } = await outputProspects(tx, ok, {
    orgId,
    channel: 'api',
    keyring: deps.keyring,
  });
  const out = new Set(items.map((i) => i.id));
  for (const r of ok) if (!out.has(r.id)) excluded.push({ ref: r.id, code: 'not_exportable' });
  return {
    excluded,
    records: items.map((i) => {
      const emails = i.contacts.filter((c) => c.channel === 'email').map((c) => c.value);
      return {
        prospectId: i.id,
        name: i.name,
        emails,
        email: emails[0],
        phone: i.contacts.find((c) => c.channel === 'phone')?.value,
        website: i.website ?? undefined,
        city: i.city ?? undefined,
        country: i.countryCode,
        score: i.score ?? undefined,
        url: `${base(deps)}/prospects/${i.id}`,
      };
    }),
  };
}

export function mapFields(
  record: OutRecord,
  mapping: Record<string, SourceField>,
): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [target, source] of Object.entries(mapping)) {
    const v = record[source];
    if (v !== undefined && v !== '') out[target] = v;
  }
  return out;
}

// ---- Journal -----------------------------------------------------------------------------------

export interface RunLog {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  log: { ref: string; action: string; code?: string }[];
}
const emptyLog = (): RunLog => ({ created: 0, updated: 0, skipped: 0, failed: 0, log: [] });

function note(
  run: RunLog,
  ref: string,
  action: 'created' | 'updated' | 'skipped' | 'failed',
  code?: string,
) {
  run[action]++;
  if (run.log.length < 200) run.log.push({ ref, action, ...(code ? { code } : {}) });
}

export async function openRun(
  deps: HubDeps,
  orgId: string,
  connectionId: string,
  kind: 'push' | 'pull' | 'event' | 'outreach' | 'inbound' | 'enrich' | 'suppress',
): Promise<string> {
  const [row] = await withTenant(deps.db, { orgId }, (tx) =>
    tx
      .insert(schema.syncRuns)
      .values({ organizationId: orgId, connectionId, kind })
      .returning({ id: schema.syncRuns.id }),
  );
  return row!.id;
}

async function closeRun(deps: HubDeps, orgId: string, id: string, run: RunLog, errorCode?: string) {
  await withTenant(deps.db, { orgId }, (tx) =>
    tx
      .update(schema.syncRuns)
      .set({
        ...run,
        status: errorCode ? 'failed' : run.failed ? 'partial' : 'success',
        errorCode: errorCode?.slice(0, 60) ?? null,
        finishedAt: new Date(),
      })
      .where(eq(schema.syncRuns.id, id)),
  );
}

/** Exécute un travail et clôt son entrée de journal, échec compris. */
async function journal(
  deps: HubDeps,
  orgId: string,
  runId: string,
  fn: (run: RunLog) => Promise<void>,
): Promise<RunLog> {
  const run = emptyLog();
  try {
    await fn(run);
  } catch (err) {
    await closeRun(deps, orgId, runId, run, (err as { code?: string }).code ?? 'error');
    throw err;
  }
  await closeRun(deps, orgId, runId, run);
  return run;
}

// ---- Envoi vers l'outil ------------------------------------------------------------------------

/** Un refus propre à une fiche n'arrête pas le lot ; une panne ou un jeton refusé, si. */
const itemError = (err: unknown): string => {
  if (err instanceof ProviderError) {
    if (err.code !== 'provider_rejected') throw err;
    return err.code;
  }
  return 'invalid_record';
};

async function pushOne(
  deps: HubDeps,
  conn: Connection,
  ctx: Ctx,
  record: OutRecord,
  run: RunLog,
): Promise<void> {
  const { manifest, adapter } = connectorOf(conn.connector);
  const l = schema.recordLinks;
  const scope = { orgId: conn.organizationId };
  const [link] = await withTenant(deps.db, scope, (tx) =>
    tx
      .select()
      .from(l)
      .where(and(eq(l.connectionId, conn.id), eq(l.prospectId, record.prospectId))),
  );
  const mapping =
    (ctx.config.mapping as Record<string, SourceField> | undefined) ?? manifest.mapping ?? {};
  const fields = mapFields(record, mapping);
  const hash = sha256Hex(JSON.stringify([record.email ?? '', fields]));
  if (link?.contentHash === hash) return note(run, record.prospectId, 'skipped', 'unchanged');
  try {
    const r = await adapter.push!(ctx, {
      record,
      fields,
      externalId: link?.externalId,
      overwrite: ctx.config.overwrite === true,
    });
    // Lien écrit aussitôt : une reprise ne crée jamais de doublon.
    await withTenant(deps.db, scope, (tx) =>
      tx
        .insert(l)
        .values({
          organizationId: conn.organizationId,
          connectionId: conn.id,
          prospectId: record.prospectId,
          externalId: r.externalId.slice(0, 200),
          contentHash: r.action === 'skipped' ? null : hash,
        })
        .onConflictDoUpdate({
          target: [l.organizationId, l.connectionId, l.prospectId],
          set: {
            externalId: r.externalId.slice(0, 200),
            contentHash: r.action === 'skipped' ? null : hash,
            syncedAt: new Date(),
          },
        }),
    );
    note(run, record.prospectId, r.action, r.action === 'skipped' ? 'exists' : undefined);
  } catch (err) {
    note(run, record.prospectId, 'failed', itemError(err));
  }
}

async function push(deps: HubDeps, conn: Connection, ids: string[], run: RunLog) {
  const { adapter } = connectorOf(conn.connector);
  if (!adapter.push) throw new AppError('invalid_input', 'envoi non pris en charge');
  const { records, excluded } = await withTenant(deps.db, { orgId: conn.organizationId }, (tx) =>
    outRecords(deps, tx, conn.organizationId, ids),
  );
  for (const e of excluded) note(run, e.ref, 'skipped', e.code);
  await execute(deps, conn, async (ctx) => {
    for (const r of records) await pushOne(deps, conn, ctx, r, run);
  });
}

// ---- Lecture des contacts existants ------------------------------------------------------------

const PULL_PAGES = 20;

/** Rapproche les fiches distantes des prospects : aucun doublon créé ensuite chez le client. */
async function pull(deps: HubDeps, conn: Connection, run: RunLog) {
  const { adapter } = connectorOf(conn.connector);
  if (!adapter.pull) throw new AppError('invalid_input', 'lecture non prise en charge');
  const scope = { orgId: conn.organizationId };
  let cursor: unknown = conn.cursor;
  await execute(deps, conn, async (ctx) => {
    for (let page = 0; page < PULL_PAGES; page++) {
      const r = await adapter.pull!(ctx, cursor);
      await withTenant(deps.db, scope, async (tx) => {
        for (const item of r.items) {
          if (!item.externalId) continue;
          const ids = await matchProspects(deps, tx, item);
          if (!ids.length) {
            run.skipped++;
            continue;
          }
          for (const prospectId of ids) {
            const added = await tx
              .insert(schema.recordLinks)
              .values({
                organizationId: conn.organizationId,
                connectionId: conn.id,
                prospectId,
                externalId: item.externalId.slice(0, 200),
              })
              .onConflictDoNothing()
              .returning({ id: schema.recordLinks.id });
            if (added.length) note(run, prospectId, 'updated', 'linked');
          }
        }
        await tx
          .update(schema.connections)
          .set({ cursor: r.cursor })
          .where(eq(schema.connections.id, conn.id));
      });
      cursor = r.cursor;
      if (cursor === null || cursor === undefined) break;
    }
  });
}

/**
 * Les fiches lues chez le client sont des PERSONNES : rapprochement par adresse seulement. Un
 * rapprochement par domaine lierait des inconnus à une entreprise (et pourrait les réécrire).
 */
async function matchProspects(
  deps: HubDeps,
  tx: Transaction,
  item: { email?: string },
): Promise<string[]> {
  if (!item.email) return [];
  let hash: string;
  try {
    ({ hash } = subjectHash('email', item.email, deps.hashKey));
  } catch {
    return [];
  }
  const rows = await tx
    .select({ id: schema.contacts.prospectId })
    .from(schema.contacts)
    .where(eq(schema.contacts.valueHash, hash))
    .limit(10);
  return [...new Set(rows.map((x) => x.id))];
}

// ---- Synchronisation demandée ------------------------------------------------------------------

export const syncInputSchema = z
  .object({
    kind: z.enum(['push', 'pull']),
    prospectIds: z.array(z.uuid()).min(1).max(500).optional(),
  })
  .strict();

export async function requestSync(
  deps: HubDeps,
  o: Who,
  id: string,
  input: z.infer<typeof syncInputSchema>,
) {
  if (!deps.boss) throw new AppError('internal', 'file indisponible');
  const conn = await withTenant(deps.db, o, (tx) => connectionOr404(tx, id));
  const { manifest, adapter } = connectorOf(conn.connector);
  // Les outils de campagne passent par la route dédiée (garde-fou avant envoi).
  if (manifest.category === 'outreach' || !adapter[input.kind])
    throw new AppError('invalid_input', 'synchronisation non prise en charge');
  if (conn.status !== 'connected') throw new AppError('conflict', 'connexion à rétablir');
  const runId = await openRun(deps, o.orgId, id, input.kind);
  await withTenant(deps.db, o, (tx) =>
    writeAudit(tx, {
      orgId: o.orgId,
      actorType: 'user',
      actorUserId: o.userId,
      action: `connection.sync_${input.kind}`,
      targetType: 'connection',
      targetId: id,
    }),
  );
  await publishTenantJob(
    await deps.boss(),
    deps.db,
    connectorSyncJob,
    { organizationId: o.orgId, runId, kind: input.kind, prospectIds: input.prospectIds },
    { userId: o.userId, refType: 'sync_run', refId: runId },
  );
  return { runId };
}

export async function runSync(
  deps: HubDeps,
  orgId: string,
  job: { runId: string; kind: 'push' | 'pull'; prospectIds?: string[] },
): Promise<void> {
  const [run] = await withTenant(deps.db, { orgId }, (tx) =>
    tx.select().from(schema.syncRuns).where(eq(schema.syncRuns.id, job.runId)),
  );
  if (!run || run.status !== 'running') return;
  const conn = await withTenant(deps.db, { orgId }, (tx) => connectionOr404(tx, run.connectionId));
  await journal(deps, orgId, job.runId, async (log) => {
    if (job.kind === 'pull') return pull(deps, conn, log);
    const ids =
      job.prospectIds ??
      (
        await withTenant(deps.db, { orgId }, (tx) =>
          tx
            .select({ id: schema.prospects.id })
            .from(schema.prospects)
            .where(isNotNull(schema.prospects.deliveredAt))
            .orderBy(desc(schema.prospects.deliveredAt))
            .limit(500),
        )
      ).map((r) => r.id);
    await push(deps, conn, ids, log);
  }).catch((err: unknown) => {
    // Le journal garde l'échec : pas de reprise automatique d'un lot entier.
    console.warn('[connecteur] synchronisation en échec :', (err as { code?: string }).code ?? '');
  });
}

// ---- Consommateur d'événements -----------------------------------------------------------------

const NOTICES: Record<string, string> = {
  'prospect.delivered': 'Nouveau prospect livré / New prospect delivered',
  'meeting.booked': 'Rendez-vous pris / Meeting booked',
  'message.replied': 'Réponse reçue / Reply received',
  'signal.detected': 'Signal détecté / Signal detected',
  'mission.run_completed': 'Passage de mission terminé / Mission run completed',
  'campaign.completed': 'Recherche terminée / Search completed',
  'credits.low': 'Crédits bientôt épuisés / Credits running low',
  'prospect.stage_changed': 'Changement d’étape / Stage changed',
};

export function noticeText(deps: HubDeps, e: Pick<DomainEvent, 'type' | 'subjectId'>): string {
  const link = e.subjectId ? `${base(deps)}/prospects/${e.subjectId}` : base(deps);
  return `Scoutra — ${NOTICES[e.type] ?? e.type} : ${link}`;
}

export function connectorConsumer(deps: HubDeps): ConsumerHandler {
  return {
    io: async (orgId, e, consumer, secret) => {
      const id = consumer.slice('connector:'.length);
      const [conn] = await withTenant(deps.db, { orgId }, (tx) =>
        tx.select().from(schema.connections).where(eq(schema.connections.id, id)),
      );
      if (!conn) throw new PermanentDeliveryError('connection_removed');
      if (conn.status !== 'connected')
        throw new PermanentDeliveryError(`connection_${conn.status}`);
      const { manifest, adapter } = connectorOf(conn.connector);
      if (e.type === 'contact.opposed') return opposition(deps, conn, e, secret);
      if (manifest.category === 'chat') {
        await execute(deps, conn, (ctx) => adapter.notify!(ctx, noticeText(deps, e)));
        return;
      }
      if (!e.subjectId) return;
      const prospectId = e.subjectId;
      if (e.type === 'prospect.delivered') {
        const runId = await openRun(deps, orgId, conn.id, 'event');
        await journal(deps, orgId, runId, (log) => push(deps, conn, [prospectId], log));
        return;
      }
      if (!adapter.note) return;
      const l = schema.recordLinks;
      const [link] = await withTenant(deps.db, { orgId }, (tx) =>
        tx
          .select()
          .from(l)
          .where(and(eq(l.connectionId, conn.id), eq(l.prospectId, prospectId))),
      );
      if (link)
        await execute(deps, conn, (ctx) =>
          adapter.note!(ctx, link.externalId, noticeText(deps, e)),
        );
    },
  };
}

/** Opposition ou effacement : la personne est retirée de l'outil, et la trace est journalisée. */
async function opposition(
  deps: HubDeps,
  conn: Connection,
  e: DomainEvent,
  secret: unknown,
): Promise<void> {
  const { manifest, adapter } = connectorOf(conn.connector);
  if (!e.subjectId) return;
  const orgId = conn.organizationId;
  const prospectId = e.subjectId;
  const data = e.data as { externalId?: string; reason?: string };
  const l = schema.recordLinks;
  const mine = and(eq(l.connectionId, conn.id), eq(l.prospectId, prospectId));
  const [link] = await withTenant(deps.db, { orgId }, (tx) => tx.select().from(l).where(mine));
  const emails = ((secret ?? []) as { channel: string; value: EncryptedSecret }[])
    .filter((c) => c.channel === 'email')
    .map((c) => decryptSecret(c.value, { orgId, purpose: 'contact:email' }, deps.keyring));
  const externalId = data.externalId ?? link?.externalId;
  if (externalId?.includes('@') && !emails.includes(externalId)) emails.push(externalId);
  const erase = data.reason === 'erasure';
  const text = erase
    ? 'Scoutra : demande d’effacement. Ne plus contacter et supprimer cette fiche.'
    : 'Scoutra : opposition à la prospection. Ne plus contacter.';
  const runId = await openRun(deps, orgId, conn.id, 'suppress');
  await journal(deps, orgId, runId, async (log) => {
    let manual = !adapter.suppress;
    if (adapter.suppress)
      await execute(deps, conn, async (ctx) => {
        for (const email of emails.length ? emails : [undefined]) {
          const r = await adapter.suppress!(ctx, {
            prospectId,
            externalId,
            email,
            erase,
            text,
          });
          if (r === 'manual') manual = true;
        }
      });
    note(
      log,
      prospectId,
      manual ? 'skipped' : 'updated',
      manual ? 'manual_action_required' : 'opposed',
    );
    await withTenant(deps.db, { orgId }, async (tx) => {
      // CRM : le lien est gardé pour ne pas recréer la fiche. Ailleurs, il disparaît.
      if (manifest.category !== 'crm') await tx.delete(l).where(mine);
      await writeAudit(tx, {
        orgId,
        actorType: 'system',
        action: 'connection.contact_opposed',
        targetType: 'connection',
        targetId: conn.id,
        metadata: { connector: conn.connector, manual, prospectId },
      });
      if (!manual) return;
      const admins = await tx
        .select({ userId: schema.members.userId })
        .from(schema.members)
        .where(inArray(schema.members.role, ['owner', 'admin']));
      if (admins.length)
        await tx.insert(schema.notifications).values(
          admins.map((a) => ({
            organizationId: orgId,
            userId: a.userId,
            title: `Opposition : retrait à terminer à la main dans ${manifest.name}`.slice(0, 200),
            link: '/integrations',
          })),
        );
    });
  });
}

// ---- Outils de campagne du client --------------------------------------------------------------

export const outreachInputSchema = z
  .object({
    prospectIds: z.array(z.uuid()).min(1).max(50),
    /** Validation humaine explicite de cette liste. */
    confirm: z.literal(true),
    /** Exigé par les outils qui demandent un consentement (Mailchimp). */
    consentConfirmed: z.boolean().default(false),
  })
  .strict();

export async function pushToOutreach(
  deps: HubDeps,
  actor: Actor,
  id: string,
  input: z.infer<typeof outreachInputSchema>,
) {
  const scope = { orgId: actor.orgId, userId: actor.userId };
  const conn = await withTenant(deps.db, scope, (tx) => connectionOr404(tx, id));
  const { manifest } = connectorOf(conn.connector);
  if (manifest.category !== 'outreach')
    throw new AppError('invalid_input', 'outil de campagne attendu');
  if (conn.status !== 'connected') throw new AppError('conflict', 'connexion à rétablir');
  if (conn.connector === 'mailchimp' && !input.consentConfirmed)
    throw new AppError('invalid_input', 'consentement requis', [
      { path: 'consentConfirmed', code: 'consent_required' },
    ]);
  const ids = [...new Set(input.prospectIds)];
  const runId = await openRun(deps, actor.orgId, id, 'outreach');
  const work = journal(deps, actor.orgId, runId, async (log) => {
    const ready: OutRecord[] = [];
    await withTenant(deps.db, scope, async (tx) => {
      const { records, excluded } = await outRecords(deps, tx, actor.orgId, ids);
      for (const e of excluded) note(log, e.ref, 'skipped', e.code);
      for (const r of records) {
        // Garde-fou pays, opposition, particulier, validation : mêmes règles qu'un envoi direct.
        const check = await recipientFor(deps, tx, actor, r.prospectId);
        if (!check.ok) note(log, r.prospectId, 'skipped', check.reason);
        else if (!r.emails.includes(check.to)) note(log, r.prospectId, 'skipped', 'not_exportable');
        else ready.push({ ...r, email: check.to });
      }
      await writeAudit(tx, {
        orgId: actor.orgId,
        actorType: 'user',
        actorUserId: actor.userId,
        action: 'connection.outreach_push',
        targetType: 'connection',
        targetId: id,
        metadata: { connector: conn.connector, count: ready.length },
      });
    });
    if (!ready.length) return;
    await execute(deps, conn, async (ctx) => {
      for (const r of ready) await pushOne(deps, conn, ctx, r, log);
    });
  });
  return { runId, ...(await asUserCall(work)) };
}

/** Appel demandé par un utilisateur : panne ou refus du fournisseur en erreur lisible. */
async function asUserCall<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (err) {
    if (err instanceof RetryLaterError) throw new AppError('rate_limited');
    if (err instanceof ProviderError) throw new AppError('conflict', 'provider_refused');
    throw err;
  }
}

// ---- WhatsApp ----------------------------------------------------------------------------------

/** Fiche LIVRÉE et visible par l'acteur (`prospectWhere` exclut les autres). */
async function visibleProspect(tx: Transaction, actor: Actor, prospectId: string) {
  const [p] = await tx
    .select()
    .from(schema.prospects)
    .where(and(prospectWhere(actor, {}), eq(schema.prospects.id, prospectId)));
  if (!p) throw new AppError('not_found');
  return p;
}

async function phoneContact(tx: Transaction, prospectId: string) {
  const c = schema.contacts;
  const rows = await tx
    .select()
    .from(c)
    .where(and(eq(c.prospectId, prospectId), eq(c.channel, 'phone')));
  return rows.find((r) => r.verificationStatus !== 'invalid');
}

export const CONSENT_SOURCES = ['form', 'written', 'email', 'in_person', 'phone', 'other'] as const;

export const optInInputSchema = z
  .object({
    prospectId: z.uuid(),
    /** Où et comment le consentement a été recueilli. */
    proof: z.string().trim().min(10).max(300),
    source: z.enum(CONSENT_SOURCES).default('other'),
    givenAt: z.iso.datetime(),
  })
  .strict();

export async function recordOptIn(
  tx: Transaction,
  actor: Actor,
  input: z.input<typeof optInInputSchema>,
) {
  if (new Date(input.givenAt) > new Date())
    throw new AppError('invalid_input', 'date future', [{ path: 'givenAt', code: 'future' }]);
  const pr = await visibleProspect(tx, actor, input.prospectId);
  if (pr.status === 'suppressed') throw new AppError('forbidden', 'opposition');
  const contact = await phoneContact(tx, input.prospectId);
  if (!contact) throw new AppError('conflict', 'no_phone');
  const t = schema.messagingOptins;
  const givenAt = new Date(input.givenAt);
  // Un consentement antérieur à un retrait ne le remplace pas.
  const [withdrawn] = await tx
    .select({ at: t.revokedAt })
    .from(t)
    .where(
      and(
        eq(t.prospectId, input.prospectId),
        eq(t.valueHash, contact.valueHash),
        gte(t.revokedAt, givenAt),
      ),
    )
    .limit(1);
  if (withdrawn)
    throw new AppError('invalid_input', 'retrait plus récent', [
      { path: 'givenAt', code: 'before_revocation' },
    ]);
  const source = input.source ?? 'other';
  const [row] = await tx
    .insert(t)
    .values({
      organizationId: actor.orgId,
      prospectId: input.prospectId,
      valueHash: contact.valueHash,
      proof: input.proof,
      source,
      givenAt,
      recordedBy: actor.userId,
    })
    .returning({ id: t.id });
  await writeAudit(tx, {
    orgId: actor.orgId,
    actorType: 'user',
    actorUserId: actor.userId,
    action: 'whatsapp.optin_recorded',
    targetType: 'prospect',
    targetId: input.prospectId,
    metadata: { optinId: row!.id, source, givenAt: input.givenAt },
  });
}

/** Dernier consentement saisi pour ce numéro de la fiche : c'est lui qui fait foi. */
async function latestOptIn(tx: Transaction, prospectId: string, valueHash: string) {
  const o = schema.messagingOptins;
  const [row] = await tx
    .select({
      source: o.source,
      proof: o.proof,
      givenAt: o.givenAt,
      revokedAt: o.revokedAt,
    })
    .from(o)
    .where(and(eq(o.prospectId, prospectId), eq(o.valueHash, valueHash)))
    .orderBy(desc(o.recordedAt))
    .limit(1);
  return row ?? null;
}

/** Consentement WhatsApp du numéro actuel d'une fiche, pour l'afficher avant tout envoi. */
export async function consentStatus(tx: Transaction, actor: Actor, prospectId: string) {
  await visibleProspect(tx, actor, prospectId);
  const contact = await phoneContact(tx, prospectId);
  const consent = contact ? await latestOptIn(tx, prospectId, contact.valueHash) : null;
  return { hasPhone: !!contact, consent };
}

/** Retrait du consentement : plus aucun message sur cette fiche, la preuve reste datée. */
export async function revokeOptIn(tx: Transaction, actor: Actor, prospectId: string) {
  await visibleProspect(tx, actor, prospectId);
  const o = schema.messagingOptins;
  const rows = await tx
    .update(o)
    .set({ revokedAt: new Date() })
    .where(and(eq(o.prospectId, prospectId), isNull(o.revokedAt)))
    .returning({ id: o.id });
  if (!rows.length) throw new AppError('not_found');
  await writeAudit(tx, {
    orgId: actor.orgId,
    actorType: 'user',
    actorUserId: actor.userId,
    action: 'whatsapp.optin_revoked',
    targetType: 'prospect',
    targetId: prospectId,
  });
}

export async function listTemplates(deps: HubDeps, o: Who, id: string) {
  const conn = await withTenant(deps.db, o, (tx) => connectionOr404(tx, id));
  if (conn.connector !== 'whatsapp') throw new AppError('invalid_input', 'WhatsApp attendu');
  return asUserCall(execute(deps, conn, approvedTemplates));
}

export const whatsappInputSchema = z
  .object({
    prospectId: z.uuid(),
    template: z.string().regex(/^[a-z0-9_]{1,512}$/),
    language: z.string().regex(/^[a-z]{2}(_[A-Z]{2})?$/),
    parameters: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
    confirm: z.literal(true),
  })
  .strict();

/** UN modèle approuvé, à UN destinataire consentant, à la demande de l'utilisateur. */
export async function sendWhatsApp(
  deps: HubDeps,
  actor: Actor,
  id: string,
  input: z.infer<typeof whatsappInputSchema>,
) {
  const scope = { orgId: actor.orgId, userId: actor.userId };
  const conn = await withTenant(deps.db, scope, (tx) => connectionOr404(tx, id));
  if (conn.connector !== 'whatsapp') throw new AppError('invalid_input', 'WhatsApp attendu');
  if (conn.status !== 'connected') throw new AppError('conflict', 'connection_lost');
  const approved = await asUserCall(execute(deps, conn, approvedTemplates));
  if (!approved.some((t) => t.name === input.template && t.language === input.language))
    throw new AppError('invalid_input', 'modèle non approuvé', [
      { path: 'template', code: 'not_approved_template' },
    ]);
  const body = `[${input.template}] ${input.parameters.join(' | ')}`.trim();
  const m = schema.messages;
  const prep = await withTenant(deps.db, scope, async (tx) => {
    const pr = await visibleProspect(tx, actor, input.prospectId);
    const refuse = (reason: string) => new AppError('forbidden', reason);
    if (pr.status === 'suppressed' || pr.status === 'rejected') throw refuse('opposition');
    if ((await pendingApproval(tx, [pr.id])).size) throw refuse('not_approved');
    const contact = await phoneContact(tx, pr.id);
    if (!contact) throw refuse('no_phone');
    const latest = await latestOptIn(tx, pr.id, contact.valueHash);
    const optin = latest && !latest.revokedAt;
    if (!optin) throw refuse(isIndividualKind(pr.kind) ? 'individual_without_consent' : 'no_optin');
    const to = decryptSecret(
      contact.valueEncrypted as EncryptedSecret,
      { orgId: actor.orgId, purpose: 'contact:phone' },
      deps.keyring,
    );
    // Sans indicatif, Meta compléterait avec celui de l'expéditeur : envoi refusé.
    if (!/^\+\d{8,15}$/.test(to)) throw refuse('invalid_phone');
    const [blocked] = await tx
      .select({ id: schema.suppressionList.id })
      .from(schema.suppressionList)
      .where(
        inArray(schema.suppressionList.valueHash, phoneHashes(to, deps.hashKey, pr.countryCode)),
      );
    if (blocked || (await isDomainSuppressed(tx, deps.hashKey, [pr.websiteDomain ?? undefined])))
      throw refuse('opposition');
    const [org] = await tx.select().from(schema.organizations);
    const decision = evaluate({
      recipientCountry: pr.countryCode,
      senderCountry: org!.countryCode,
      audience: legalAudience(playbookFor(pr.prospectingModel as never), pr.kind),
      channel: 'whatsapp',
      legalBasis: 'consent',
      consentProof: true,
    });
    if (decision.outcome === 'deny') throw refuse('channel_not_allowed');
    await lockOrgQuotas(tx, actor.orgId);
    const day = new Date(new Date().setUTCHours(0, 0, 0, 0));
    const sentToday = and(
      eq(m.channel, 'whatsapp'),
      gte(m.createdAt, day),
      sql`${m.status} <> 'discarded'`,
    );
    const [used] = await tx.select({ n: count() }).from(m).where(sentToday);
    if ((used?.n ?? 0) >= Number((conn.config as { dailyLimit?: number }).dailyLimit ?? 30))
      throw new AppError('quota_exceeded', 'plafond quotidien WhatsApp');
    const [dup] = await tx
      .select({ id: m.id })
      .from(m)
      .where(and(sentToday, eq(m.prospectId, pr.id), eq(m.body, body)));
    if (dup) throw new AppError('conflict', 'already_sent');
    const [row] = await tx
      .insert(m)
      .values({
        organizationId: actor.orgId,
        prospectId: pr.id,
        campaignId: pr.campaignId,
        channel: 'whatsapp',
        language: input.language.slice(0, 2),
        body,
        generatedBy: 'user',
        status: 'draft',
        complianceDecision: decision,
        createdBy: actor.userId,
      })
      .returning({ id: m.id });
    return { to, messageId: row!.id };
  });
  try {
    await execute(deps, conn, (ctx) =>
      sendTemplate(ctx, {
        to: prep.to,
        template: { name: input.template, language: input.language },
        parameters: input.parameters,
      }),
    );
  } catch (err) {
    await withTenant(deps.db, scope, (tx) =>
      tx.update(m).set({ status: 'discarded' }).where(eq(m.id, prep.messageId)),
    );
    return asUserCall(Promise.reject(err));
  }
  await withTenant(deps.db, scope, async (tx) => {
    await tx
      .update(m)
      .set({ status: 'sent_manually', sentAt: new Date() })
      .where(eq(m.id, prep.messageId));
    await tx
      .update(schema.prospects)
      .set({ stageKey: 'contacted', stageChangedAt: sql`now()`, updatedAt: sql`now()` })
      .where(and(eq(schema.prospects.id, input.prospectId), eq(schema.prospects.stageKey, 'new')));
    await logActivity(tx, {
      orgId: actor.orgId,
      prospectId: input.prospectId,
      actorUserId: actor.userId,
      type: 'message_status',
      payload: { messageId: prep.messageId, to: 'sent_manually', channel: 'whatsapp' },
    });
    await emitEvent(tx, actor.orgId, 'message.sent', {
      prospectId: input.prospectId,
      messageId: prep.messageId,
    });
    await writeAudit(tx, {
      orgId: actor.orgId,
      actorType: 'user',
      actorUserId: actor.userId,
      action: 'whatsapp.sent',
      targetType: 'prospect',
      targetId: input.prospectId,
    });
  });
  return { sent: true as const, messageId: prep.messageId };
}

// ---- Enrichissement avec la clé du client ------------------------------------------------------

export const enrichConnectionSchema = z.object({ prospectId: z.uuid() }).strict();

export async function enrichProspect(
  deps: HubDeps,
  actor: Actor,
  id: string,
  input: z.infer<typeof enrichConnectionSchema>,
) {
  const scope = { orgId: actor.orgId, userId: actor.userId };
  const { conn, pr } = await withTenant(deps.db, scope, async (tx) => {
    const conn = await connectionOr404(tx, id);
    const pr = await visibleProspect(tx, actor, input.prospectId);
    if (pr.status === 'suppressed' || pr.status === 'rejected')
      throw new AppError('forbidden', 'opposition');
    if (pr.websiteDomain && (await isDomainSuppressed(tx, deps.hashKey, [pr.websiteDomain])))
      throw new AppError('forbidden', 'opposition');
    return { conn, pr };
  });
  const { adapter } = connectorOf(conn.connector);
  if (!adapter.enrich) throw new AppError('invalid_input', 'enrichissement non pris en charge');
  if (isIndividualKind(pr.kind)) throw new AppError('forbidden', 'individual');
  if (!pr.websiteDomain) throw new AppError('conflict', 'no_website');
  const found = await asUserCall(
    execute(deps, conn, (ctx) =>
      adapter.enrich!(ctx, {
        domain: pr.websiteDomain!,
        name: pr.displayName,
        country: pr.countryCode,
      }),
    ),
  );
  let added = 0;
  await withTenant(deps.db, scope, async (tx) => {
    for (const c of found.contacts.slice(0, 10)) {
      let s: ReturnType<typeof subjectHash>;
      try {
        s = subjectHash(c.channel, c.value, deps.hashKey, pr.countryCode);
      } catch {
        continue;
      }
      const [blocked] = await tx
        .select({ id: schema.suppressionList.id })
        .from(schema.suppressionList)
        .where(
          inArray(
            schema.suppressionList.valueHash,
            c.channel === 'phone' ? phoneHashes(c.value, deps.hashKey, pr.countryCode) : [s.hash],
          ),
        );
      if (blocked) continue;
      const [row] = await tx
        .insert(schema.contacts)
        .values({
          organizationId: actor.orgId,
          prospectId: pr.id,
          channel: c.channel,
          valueEncrypted: encryptSecret(
            s.normalized,
            { orgId: actor.orgId, purpose: `contact:${c.channel}` },
            deps.keyring,
          ),
          valueHash: s.hash,
          isRoleAddress: c.channel === 'email',
        })
        .onConflictDoNothing()
        .returning({ id: schema.contacts.id });
      if (!row) continue;
      added++;
      await tx.insert(schema.evidence).values({
        organizationId: actor.orgId,
        prospectId: pr.id,
        contactId: row.id,
        fieldPath: 'contact',
        sourceCode: conn.connector,
        collectedAt: new Date(),
        legalBasis: 'legitimate_interest',
        countryCode: pr.countryCode,
      });
    }
    if (Object.keys(found.attributes).length)
      await tx
        .update(schema.prospects)
        .set({
          attributes: sql`${schema.prospects.attributes} || ${JSON.stringify({
            [`enrichment_${conn.connector}`]: found.attributes,
          })}::jsonb`,
          updatedAt: sql`now()`,
        })
        .where(eq(schema.prospects.id, pr.id));
    await writeAudit(tx, {
      orgId: actor.orgId,
      actorType: 'user',
      actorUserId: actor.userId,
      action: 'prospect.enriched_connector',
      targetType: 'prospect',
      targetId: pr.id,
      metadata: { connector: conn.connector, contacts: added },
    });
  });
  return { contactsAdded: added, attributes: found.attributes };
}
