/**
 * Webhooks entrants des connecteurs (rendez-vous, réponses). L'adresse porte un jeton signé qui
 * désigne la connexion ; chaque message est authentifié par la signature du fournisseur et
 * traité une seule fois.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  emitEvent,
  listStages,
  logActivity,
  phoneHashes,
  removeContacts,
  reportBounce,
  stopSequencesFor,
  stopSequencesOnReply,
  subjectHash,
  requestPurge,
} from '@scoutra/crm';
import {
  and,
  eq,
  inArray,
  isNull,
  schema,
  sql,
  withTenant,
  writeAudit,
  type Transaction,
} from '@scoutra/db';
import { z } from 'zod';
import { openAuth, type Connection, type HubDeps } from './core';
import { get, list, str } from './http';

const sign = (key: Buffer, payload: string) =>
  createHmac('sha256', key).update(`hook:${payload}`).digest('base64url');

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function hookToken(hashKey: Buffer, orgId: string, connectionId: string): string {
  const payload = Buffer.from(`${orgId}.${connectionId}`).toString('base64url');
  return `${payload}.${sign(hashKey, payload)}`;
}

export function readHookToken(hashKey: Buffer, token: string) {
  const parts = token.split('.');
  if (token.length > 300 || parts.length !== 2) return null;
  const [payload = '', mac = ''] = parts;
  if (!safeEqual(mac, sign(hashKey, payload))) return null;
  const [orgId = '', connectionId = ''] = Buffer.from(payload, 'base64url').toString().split('.');
  if (!z.uuid().safeParse(orgId).success || !z.uuid().safeParse(connectionId).success) return null;
  return { orgId, connectionId };
}

export const hookUrl = (deps: Pick<HubDeps, 'baseUrl' | 'hashKey'>, orgId: string, id: string) =>
  `${deps.baseUrl.replace(/\/$/, '')}/api/hooks/${hookToken(deps.hashKey, orgId, id)}`;

export interface InboundRequest {
  method: 'GET' | 'POST';
  /** Noms en minuscules. */
  headers: Record<string, string | undefined>;
  query: Record<string, string>;
  body: string;
}
export interface InboundReply {
  status: number;
  text: string;
}
const reply = (status: number, text: string): InboundReply => ({ status, text });

const hmacHex = (secret: string, data: string) =>
  createHmac('sha256', secret).update(data).digest('hex');

export function verifySignature(
  connector: string,
  auth: Record<string, unknown>,
  headers: Record<string, string | undefined>,
  body: string,
  now = Date.now(),
): boolean {
  if (connector === 'calendly') {
    const h = headers['calendly-webhook-signature'] ?? '';
    const parts = Object.fromEntries(h.split(',').map((p) => p.split('=', 2) as [string, string]));
    const key = str(auth.signingKey);
    if (!key || !parts.t || !parts.v1 || Math.abs(now / 1000 - Number(parts.t)) > 300) return false;
    return safeEqual(parts.v1, hmacHex(key, `${parts.t}.${body}`));
  }
  if (connector === 'calcom') {
    const key = str(auth.signingKey);
    return !!key && safeEqual(headers['x-cal-signature-256'] ?? '', hmacHex(key, body));
  }
  if (connector === 'whatsapp') {
    const key = str(auth.appSecret);
    return !!key && safeEqual(headers['x-hub-signature-256'] ?? '', `sha256=${hmacHex(key, body)}`);
  }
  return false;
}

export const OUTREACH: readonly string[] = ['lemlist', 'instantly', 'smartlead', 'brevo'];

/** Adresses d'un rebond DÉFINITIF dans la notification d'un outil de campagne. */
export function bouncedEmails(connector: string, payload: unknown): string[] {
  const events = (Array.isArray(payload) ? payload : [payload]).slice(0, 50);
  const read: Record<string, [string[], string[]]> = {
    // [champ du type, champ de l'adresse], types acceptés ci-dessous.
    lemlist: [['type'], ['leadEmail', 'email']],
    instantly: [['event_type'], ['lead_email', 'email']],
    smartlead: [['event_type'], ['sl_lead_email', 'to_email']],
    brevo: [['event'], ['email']],
  };
  const types: Record<string, RegExp> = {
    lemlist: /^emailsBounced$/,
    instantly: /^email_bounced$/,
    smartlead: /^EMAIL_BOUNCE$/,
    // Rebonds temporaires (`soft_bounce`) ignorés.
    brevo: /^(hard_?bounce|invalid_email)$/i,
  };
  const spec = read[connector];
  if (!spec) return [];
  const [typeKeys, emailKeys] = spec;
  return events.flatMap((e) => {
    const type = typeKeys.map((k) => str(get(e, k))).find(Boolean);
    if (!type || !types[connector]!.test(type)) return [];
    const email = emailKeys.map((k) => str(get(e, k))).find(Boolean);
    const parsed = z.email().safeParse(email?.trim().toLowerCase());
    return parsed.success ? [parsed.data] : [];
  });
}

async function outreachBounces(deps: HubDeps, tx: Transaction, conn: Connection, payload: unknown) {
  const touched: string[] = [];
  const emails = bouncedEmails(conn.connector, payload);
  for (const email of emails) {
    const results = await reportBounce(
      tx,
      {
        orgId: conn.organizationId,
        hashKey: deps.hashKey,
        keyring: deps.keyring,
        mode: deps.mode ?? 'saas',
        ownerOnly: null,
        source: `connector:${conn.connector}`,
      },
      { channel: 'email', value: email },
    );
    touched.push(...results.filter((r) => r.status !== 'duplicate').map((r) => r.prospectId));
  }
  // Rejeu sans effet : le journal des rebonds est unique par prospect et par valeur.
  if (emails.length) await journalInbound(tx, conn, touched);
}

export async function handleInbound(
  deps: HubDeps,
  token: string,
  req: InboundRequest,
): Promise<InboundReply> {
  const t = readHookToken(deps.hashKey, token);
  if (!t) return reply(404, 'not_found');
  const scope = { orgId: t.orgId };
  const [conn] = await withTenant(deps.db, scope, (tx) =>
    tx.select().from(schema.connections).where(eq(schema.connections.id, t.connectionId)),
  );
  const bounceTool = !!conn && OUTREACH.includes(conn.connector);
  if (!conn || (!bounceTool && !['calendly', 'calcom', 'whatsapp'].includes(conn.connector)))
    return reply(404, 'not_found');
  const auth = openAuth(deps, conn);
  if (req.method === 'GET') {
    // Vérification d'adresse demandée par Meta.
    const ok =
      conn.connector === 'whatsapp' &&
      req.query['hub.mode'] === 'subscribe' &&
      safeEqual(req.query['hub.verify_token'] ?? '', String(auth.verifyToken ?? ''));
    return ok
      ? reply(200, String(req.query['hub.challenge'] ?? '').slice(0, 200))
      : reply(403, 'forbidden');
  }
  // Outils de campagne : aucune signature vérifiable chez tous ; l'adresse secrète (jeton signé)
  // autorise, et le remboursement reste plafonné.
  if (!bounceTool && !verifySignature(conn.connector, auth, req.headers, req.body))
    return reply(401, 'invalid_signature');
  let payload: unknown;
  try {
    payload = JSON.parse(req.body);
  } catch {
    return reply(400, 'invalid_json');
  }
  await withTenant(deps.db, scope, (tx) =>
    bounceTool
      ? outreachBounces(deps, tx, conn, payload)
      : conn.connector === 'whatsapp'
        ? whatsappMessages(deps, tx, conn, payload)
        : booking(deps, tx, conn, payload),
  );
  return reply(200, 'ok');
}

/** Vrai la première fois seulement (rejeu du fournisseur ignoré). */
async function firstTime(tx: Transaction, conn: Connection, externalId: string) {
  const rows = await tx
    .insert(schema.inboundEvents)
    .values({
      organizationId: conn.organizationId,
      connectionId: conn.id,
      externalId: createHash('sha256').update(externalId).digest('hex'),
    })
    .onConflictDoNothing()
    .returning({ id: schema.inboundEvents.id });
  return rows.length > 0;
}

async function prospectsByHash(tx: Transaction, hashes: string[]) {
  const c = schema.contacts;
  const p = schema.prospects;
  return tx
    .selectDistinct({ id: p.id, stage: p.stageKey, status: p.status })
    .from(c)
    .innerJoin(p, eq(p.id, c.prospectId))
    .where(inArray(c.valueHash, hashes))
    .limit(10);
}

async function advance(
  tx: Transaction,
  conn: Connection,
  prospect: { id: string; stage: string },
  to: 'meeting' | 'replied',
  from: string[],
): Promise<boolean> {
  if (!from.includes(prospect.stage)) return false;
  if (!(await listStages(tx, conn.organizationId)).some((s) => s.key === to)) return false;
  await tx
    .update(schema.prospects)
    .set({ stageKey: to, stageChangedAt: sql`now()`, updatedAt: sql`now()` })
    .where(eq(schema.prospects.id, prospect.id));
  await logActivity(tx, {
    orgId: conn.organizationId,
    prospectId: prospect.id,
    type: 'stage_changed',
    payload: { from: prospect.stage, to, via: conn.connector },
  });
  await emitEvent(
    tx,
    conn.organizationId,
    'prospect.stage_changed',
    { prospectId: prospect.id, stage: to },
    { origin: `connector:${conn.id}` },
  );
  return true;
}

async function journalInbound(tx: Transaction, conn: Connection, ids: string[]) {
  await tx.insert(schema.syncRuns).values({
    organizationId: conn.organizationId,
    connectionId: conn.id,
    kind: 'inbound',
    status: 'success',
    updated: ids.length,
    skipped: ids.length ? 0 : 1,
    log: ids.map((ref) => ({ ref, action: 'updated' })),
    finishedAt: new Date(),
  });
  await tx
    .update(schema.connections)
    .set({ lastSuccessAt: new Date() })
    .where(eq(schema.connections.id, conn.id));
}

/** Rendez-vous pris : le prospect correspondant passe à l'étape « Rendez-vous ». */
async function booking(deps: HubDeps, tx: Transaction, conn: Connection, payload: unknown) {
  const calendly = conn.connector === 'calendly';
  if (
    get(payload, calendly ? 'event' : 'triggerEvent') !==
    (calendly ? 'invitee.created' : 'BOOKING_CREATED')
  )
    return;
  const externalId = str(get(payload, 'payload', calendly ? 'uri' : 'uid'));
  if (!externalId || !(await firstTime(tx, conn, externalId))) return;
  const emails = calendly
    ? [str(get(payload, 'payload', 'email'))]
    : list(get(payload, 'payload', 'attendees')).map((a) => str(get(a, 'email')));
  const hashes = emails.slice(0, 20).flatMap((e) => {
    try {
      return e ? [subjectHash('email', e, deps.hashKey).hash] : [];
    } catch {
      return [];
    }
  });
  const found = hashes.length ? await prospectsByHash(tx, hashes) : [];
  const touched: string[] = [];
  for (const p of found) {
    if (p.status === 'suppressed') continue;
    await advance(tx, conn, p, 'meeting', ['new', 'contacted', 'replied']);
    await stopSequencesOnReply(tx, p.id);
    await emitEvent(
      tx,
      conn.organizationId,
      'meeting.booked',
      { prospectId: p.id },
      { origin: `connector:${conn.id}` },
    );
    touched.push(p.id);
  }
  await journalInbound(tx, conn, touched);
}

const fold = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
/** Mots sans ambiguïté, où qu'ils soient dans la réponse. */
const STOP_ANYWHERE =
  /(^|\W)(stop|stopall|unsubscribe|opt[ -]?out|desabonne\w*|desinscri\w*|se desinscrire|descadastrar|abmelden|uitschrijven)($|\W)/;
/** Mots ambigus : seulement s'ils sont toute la réponse. */
const STOP_ALONE =
  /^(arret|arreter|arretez|alto|baja|parar|pare|sair|stopp|stoppen|remove|cancelar|توقف|الغاء الاشتراك|停止|退订)$/;

/**
 * Demande de ne plus être contacté, en plusieurs langues. Au moindre doute on s'oppose : une
 * opposition de trop se corrige, un message de trop non.
 */
export function isOptOut(text: string): boolean {
  const t = fold(text).replace(/^[\s.,!?*_"'«»-]+|[\s.,!?*_"'«»-]+$/g, '');
  return (
    STOP_ANYWHERE.test(t) ||
    STOP_ALONE.test(t) ||
    /ne (plus )?(me |m.)(contacte|ecrive|ecri)|do not (contact|message)|don.t (contact|message)/.test(
      t,
    )
  );
}

/** Texte d'une réponse : message libre, bouton de modèle ou choix interactif. */
const answers = (m: unknown): string[] =>
  [
    get(m, 'text', 'body'),
    get(m, 'button', 'text'),
    get(m, 'button', 'payload'),
    get(m, 'interactive', 'button_reply', 'title'),
    get(m, 'interactive', 'button_reply', 'id'),
    get(m, 'interactive', 'list_reply', 'title'),
    get(m, 'interactive', 'list_reply', 'id'),
  ].flatMap((v) => (typeof v === 'string' && v ? [v] : []));

/** Réponse reçue sur WhatsApp ; une demande d'arrêt retire le consentement et s'oppose. */
async function whatsappMessages(
  deps: HubDeps,
  tx: Transaction,
  conn: Connection,
  payload: unknown,
) {
  const messages = list(get(payload, 'entry'))
    .flatMap((e) => list(get(e, 'changes')))
    .flatMap((c) => list(get(c, 'value', 'messages')))
    .slice(0, 50);
  for (const m of messages) {
    const id = str(get(m, 'id'));
    const from = str(get(m, 'from'))?.replace(/\D/g, '');
    if (!id || !from || from.length < 6 || from.length > 16) continue;
    if (!(await firstTime(tx, conn, id))) continue;
    // Meta donne le numéro international sans « + ».
    const number = `+${from}`;
    const hashes = phoneHashes(number, deps.hashKey);
    const found = await prospectsByHash(tx, hashes);
    if (answers(m).some(isOptOut)) {
      const o = schema.messagingOptins;
      const revoked = await tx
        .update(o)
        .set({ revokedAt: new Date() })
        .where(and(inArray(o.valueHash, hashes), isNull(o.revokedAt)))
        .returning({ id: o.id });
      let added = false;
      // Une ligne par écriture du numéro (E.164 et nationale) : toute nouvelle collecte est bloquée.
      for (const valueHash of hashes) {
        const [row] = await tx
          .insert(schema.suppressionList)
          .values({
            organizationId: conn.organizationId,
            valueHash,
            channel: 'phone',
            reason: 'opt_out',
            valueKind: 'phone',
            displayHint: '•••',
          })
          .onConflictDoNothing()
          .returning({ id: schema.suppressionList.id });
        added ||= !!row;
        if (row && valueHash === hashes[0])
          await emitEvent(tx, conn.organizationId, 'suppression.added', { suppressionId: row.id });
      }
      const gone = await removeContacts(tx, conn.organizationId, {
        reason: 'opposition',
        where: inArray(schema.contacts.valueHash, hashes),
      });
      await stopSequencesFor(
        tx,
        found.map((p) => p.id),
      );
      if (added || revoked.length || gone.length) await requestPurge(tx, conn.organizationId);
      await writeAudit(tx, {
        orgId: conn.organizationId,
        actorType: 'system',
        action: 'compliance.opt_out_whatsapp',
      });
    } else {
      for (const p of found) {
        if (p.status === 'suppressed') continue;
        await advance(tx, conn, p, 'replied', ['new', 'contacted']);
        await stopSequencesOnReply(tx, p.id);
        await emitEvent(
          tx,
          conn.organizationId,
          'message.replied',
          { prospectId: p.id },
          { origin: `connector:${conn.id}` },
        );
      }
    }
    await journalInbound(
      tx,
      conn,
      found.map((p) => p.id),
    );
  }
}
