/**
 * Envoi d'email VALIDÉ un par un par l'utilisateur depuis SA boîte : garde-fou pays avant envoi
 * (un particulier sans consentement est refusé), plafond quotidien par boîte, lien de
 * désinscription et List-Unsubscribe, journal. Aucun envoi en masse ni automatique.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { allowedChannelsOf, canDisclose, legalAudience, playbookFor } from '@scoutra/agents';
import { evaluate, legalFooter } from '@scoutra/compliance';
import { AppError, isIndividualKind } from '@scoutra/core';
import {
  decryptSecret,
  encryptSecret,
  sha256Hex,
  type EncryptedSecret,
  type Keyring,
} from '@scoutra/crypto';
import {
  emitEvent,
  isDomainSuppressed,
  logActivity,
  outputProspects,
  prospectWhere,
  removeContacts,
  stopSequencesFor,
  type Actor,
  requestPurge,
} from '@scoutra/crm';
import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  lockOrgQuotas,
  lt,
  schema,
  sql,
  withTenant,
  writeAudit,
  type Database,
  type Transaction,
} from '@scoutra/db';
import { z } from 'zod';
import {
  OAuthRevokedError,
  SHEETS_SCOPE,
  authorizationUrl,
  buildMime,
  createSheet,
  exchangeCode,
  newState,
  newVerifier,
  refreshTokens,
  revokeGoogleToken,
  safeMailHttp,
  sendMime,
  type MailHttp,
  type MailProvider,
  type OAuthApps,
  type Tokens,
} from './mail-provider';

export interface MailDeps {
  db: Database;
  keyring: Keyring;
  hashKey: Buffer;
  apps: OAuthApps;
  /** URL publique de l'application (redirections, désinscription). */
  baseUrl: string;
  http?: MailHttp;
}

type Who = { orgId: string; userId: string };
const tokenPurpose = 'mailbox_token';
export const redirectUri = (baseUrl: string, p: MailProvider) =>
  `${baseUrl.replace(/\/$/, '')}/api/oauth/${p}/callback`;

function appFor(deps: MailDeps, p: MailProvider) {
  const app = deps.apps[p];
  if (!app) throw new AppError('not_found', 'fournisseur non configuré');
  return app;
}

/** URL de consentement : état à usage unique et PKCE, liés à l'utilisateur. */
export async function startConnect(deps: MailDeps, o: Who, provider: MailProvider) {
  const app = appFor(deps, provider);
  const state = newState();
  const verifier = newVerifier();
  const t = schema.oauthStates;
  await withTenant(deps.db, o, async (tx) => {
    await tx.delete(t).where(lt(t.expiresAt, new Date()));
    await tx.insert(t).values({
      organizationId: o.orgId,
      userId: o.userId,
      provider,
      stateHash: sha256Hex(state),
      verifier: encryptSecret(
        verifier,
        { orgId: o.orgId, purpose: 'oauth_verifier' },
        deps.keyring,
      ),
      expiresAt: new Date(Date.now() + 10 * 60_000),
    });
  });
  return {
    url: authorizationUrl(provider, app, {
      redirectUri: redirectUri(deps.baseUrl, provider),
      state,
      verifier,
    }),
  };
}

const sealTokens = (deps: MailDeps, orgId: string, t: Tokens) =>
  encryptSecret(
    JSON.stringify({
      accessToken: t.accessToken,
      refreshToken: t.refreshToken,
      expiresAt: t.expiresAt,
    }),
    { orgId, purpose: tokenPurpose },
    deps.keyring,
  );

export async function finishConnect(
  deps: MailDeps,
  o: Who,
  provider: MailProvider,
  input: { code: string; state: string },
) {
  const app = appFor(deps, provider);
  const t = schema.oauthStates;
  // Consommé d'abord : un état ne sert qu'une fois, même en cas d'échec ensuite.
  const [row] = await withTenant(deps.db, o, (tx) =>
    tx
      .delete(t)
      .where(
        and(
          eq(t.stateHash, sha256Hex(input.state)),
          eq(t.userId, o.userId),
          eq(t.provider, provider),
          gte(t.expiresAt, new Date()),
        ),
      )
      .returning(),
  );
  if (!row) throw new AppError('invalid_input', 'état OAuth inconnu ou expiré');
  const verifier = decryptSecret(
    row.verifier as EncryptedSecret,
    { orgId: o.orgId, purpose: 'oauth_verifier' },
    deps.keyring,
  );
  const tokens = await exchangeCode(deps.http ?? safeMailHttp, provider, app, {
    code: input.code,
    verifier,
    redirectUri: redirectUri(deps.baseUrl, provider),
  });
  if (!tokens.email || !tokens.refreshToken)
    throw new AppError('invalid_input', 'autorisation incomplète');
  const m = schema.mailboxes;
  const values = {
    tokens: sealTokens(deps, o.orgId, tokens),
    scopes: tokens.scopes,
    status: 'connected',
  };
  await withTenant(deps.db, o, async (tx) => {
    const [box] = await tx
      .insert(m)
      .values({
        organizationId: o.orgId,
        userId: o.userId,
        provider,
        email: tokens.email!,
        ...values,
      })
      .onConflictDoUpdate({
        target: [m.organizationId, m.userId, m.provider, m.email],
        set: values,
      })
      .returning({ id: m.id });
    await writeAudit(tx, {
      orgId: o.orgId,
      actorType: 'user',
      actorUserId: o.userId,
      action: 'mailbox.connected',
      targetType: 'mailbox',
      targetId: box!.id,
      metadata: { provider },
    });
  });
}

const dayStart = () => new Date(new Date().setUTCHours(0, 0, 0, 0));

/** Empreinte de l'adresse d'envoi (plafond indépendant des reconnexions et des membres). */
const fromHashOf = (email: string) => sha256Hex(email.trim().toLowerCase());

async function sentToday(tx: Transaction, email: string) {
  const s = schema.sentEmails;
  const [r] = await tx
    .select({ n: count() })
    .from(s)
    .where(
      and(
        eq(s.fromHash, fromHashOf(email)),
        gte(s.createdAt, dayStart()),
        inArray(s.status, ['sending', 'sent']),
      ),
    );
  return r?.n ?? 0;
}

/** Boîtes de l'utilisateur seulement : personne n'envoie depuis la boîte d'un autre. */
export async function listMailboxes(tx: Transaction, userId: string) {
  const m = schema.mailboxes;
  const rows = await tx.select().from(m).where(eq(m.userId, userId)).orderBy(desc(m.createdAt));
  const out = [];
  for (const b of rows)
    out.push({
      id: b.id,
      provider: b.provider,
      email: b.email,
      status: b.status,
      sentToday: await sentToday(tx, b.email),
      dailyLimit: b.dailyLimit,
      canExportSheets: b.scopes.includes(SHEETS_SCOPE),
    });
  return out;
}

export async function deleteMailbox(tx: Transaction, o: Who, id: string) {
  const m = schema.mailboxes;
  const [row] = await tx
    .delete(m)
    .where(and(eq(m.id, id), eq(m.userId, o.userId)))
    .returning({ id: m.id, provider: m.provider, tokens: m.tokens });
  if (!row) throw new AppError('not_found');
  await writeAudit(tx, {
    orgId: o.orgId,
    actorType: 'user',
    actorUserId: o.userId,
    action: 'mailbox.disconnected',
    targetType: 'mailbox',
    targetId: id,
  });
  return row;
}

/**
 * Déconnexion : ligne supprimée puis jeton révoqué chez Google (revue B2). Microsoft n'offre pas
 * de révocation par jeton : l'utilisateur retire l'application depuis son compte.
 */
export async function disconnectMailbox(deps: MailDeps, o: Who, id: string): Promise<void> {
  const row = await withTenant(deps.db, o, (tx) => deleteMailbox(tx, o, id));
  if (row.provider !== 'google') return;
  try {
    const { refreshToken } = JSON.parse(
      decryptSecret(
        row.tokens as EncryptedSecret,
        { orgId: o.orgId, purpose: tokenPurpose },
        deps.keyring,
      ),
    ) as { refreshToken: string };
    await revokeGoogleToken(deps.http ?? safeMailHttp, refreshToken);
  } catch {
    console.warn('[mail] révocation du jeton impossible');
  }
}

async function mailboxOr404(tx: Transaction, userId: string, id: string) {
  const m = schema.mailboxes;
  const [b] = await tx
    .select()
    .from(m)
    .where(and(eq(m.id, id), eq(m.userId, userId)))
    .for('update');
  if (!b) throw new AppError('not_found');
  return b;
}

/** Jeton d'accès valide (rafraîchi au besoin) ; autorisation retirée : boîte marquée expirée. */
async function accessToken(
  deps: MailDeps,
  orgId: string,
  box: typeof schema.mailboxes.$inferSelect,
): Promise<string> {
  const tokens = JSON.parse(
    decryptSecret(box.tokens as EncryptedSecret, { orgId, purpose: tokenPurpose }, deps.keyring),
  ) as { accessToken: string; refreshToken: string; expiresAt: number };
  if (tokens.expiresAt > Date.now() + 60_000) return tokens.accessToken;
  const provider = box.provider as MailProvider;
  const next = await refreshTokens(
    deps.http ?? safeMailHttp,
    provider,
    appFor(deps, provider),
    tokens.refreshToken,
  );
  await withTenant(deps.db, { orgId }, (tx) =>
    tx
      .update(schema.mailboxes)
      .set({
        tokens: sealTokens(deps, orgId, {
          ...next,
          refreshToken: next.refreshToken ?? tokens.refreshToken,
        }),
        status: 'connected',
      })
      .where(eq(schema.mailboxes.id, box.id)),
  );
  return next.accessToken;
}

const markExpired = (deps: MailDeps, orgId: string, id: string) =>
  withTenant(deps.db, { orgId }, (tx) =>
    tx.update(schema.mailboxes).set({ status: 'expired' }).where(eq(schema.mailboxes.id, id)),
  );

/** Destinataire autorisé pour ce prospect, ou la raison du refus. */
export async function recipientFor(
  deps: Pick<MailDeps, 'keyring' | 'hashKey'>,
  tx: Transaction,
  actor: Actor,
  prospectId: string,
) {
  const p = schema.prospects;
  const [pr] = await tx
    .select()
    .from(p)
    .where(and(prospectWhere(actor, {}), eq(p.id, prospectId)));
  if (!pr) throw new AppError('not_found');
  const [org] = await tx.select().from(schema.organizations);
  const refuse = (reason: string) => ({ ok: false as const, reason, pr, org: org! });
  if (pr.status === 'suppressed') return refuse('opposition');
  // Mission avec validation humaine : pas d'envoi avant approbation, jamais après rejet (B3).
  const [pending] = await tx
    .select({ id: schema.missionRuns.id })
    .from(schema.missionRuns)
    .innerJoin(schema.missions, eq(schema.missions.id, schema.missionRuns.missionId))
    .where(
      and(
        eq(schema.missionRuns.campaignId, pr.campaignId ?? '00000000-0000-0000-0000-000000000000'),
        eq(schema.missions.validateProspects, true),
        sql`not exists (select 1 from today_actions a where a.prospect_id = ${pr.id}
              and a.action = 'approved')`,
      ),
    )
    .limit(1);
  if (pending) return refuse('not_approved');
  if (isIndividualKind(pr.kind)) return refuse('individual_without_consent');
  const decision = evaluate({
    recipientCountry: pr.countryCode,
    senderCountry: org!.countryCode,
    audience: legalAudience(playbookFor(pr.prospectingModel as never), pr.kind),
    channel: 'email',
  });
  if (decision.outcome === 'deny') return refuse('channel_not_allowed');
  const allowed = allowedChannelsOf(pr.channelDecisions);
  if (!canDisclose({ channel: 'email', delivered: !!pr.deliveredAt, allowedChannels: allowed }))
    return refuse('channel_not_allowed');
  const contacts = await tx
    .select()
    .from(schema.contacts)
    .where(and(eq(schema.contacts.prospectId, pr.id), eq(schema.contacts.channel, 'email')));
  const contact = contacts.find(
    (c) => c.verificationStatus !== 'invalid' && c.verificationStatus !== 'disposable',
  );
  if (!contact) return refuse('no_email');
  const to = decryptSecret(
    contact.valueEncrypted as EncryptedSecret,
    { orgId: actor.orgId, purpose: 'contact:email' },
    deps.keyring,
  );
  const [blocked] = await tx
    .select({ id: schema.suppressionList.id })
    .from(schema.suppressionList)
    .where(eq(schema.suppressionList.valueHash, contact.valueHash));
  if (blocked || (await isDomainSuppressed(tx, deps.hashKey, [to.split('@')[1]])))
    return refuse('opposition');
  return { ok: true as const, pr, org: org!, to, valueHash: contact.valueHash, decision };
}

export async function checkSend(deps: MailDeps, actor: Actor, prospectId: string) {
  return withTenant(deps.db, { orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const r = await recipientFor(deps, tx, actor, prospectId);
    const boxes = (await listMailboxes(tx, actor.userId)).filter((b) => b.status === 'connected');
    const box = boxes[0];
    return {
      allowed: r.ok && !!box && box.sentToday < box.dailyLimit,
      reason: !r.ok ? r.reason : !box ? 'no_mailbox' : null,
      to: r.ok ? r.to : null,
      from: box?.email ?? null,
      limitReached: !!box && box.sentToday >= box.dailyLimit,
    };
  });
}

// ---- Désinscription -------------------------------------------------------------------------

const sign = (hashKey: Buffer, payload: string) =>
  createHmac('sha256', hashKey).update(`optout:${payload}`).digest('base64url');

export function optOutToken(hashKey: Buffer, orgId: string, valueHash: string): string {
  const payload = Buffer.from(`${orgId}.${valueHash}`).toString('base64url');
  return `${payload}.${sign(hashKey, payload)}`;
}

export function readOptOutToken(hashKey: Buffer, token: string) {
  const parts = token.split('.');
  // Exactement deux segments : rien ne peut être ajouté après la signature (revue M1).
  if (parts.length !== 2) return null;
  const [payload = '', mac = ''] = parts;
  const expected = Buffer.from(sign(hashKey, payload));
  const got = Buffer.from(mac);
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  const [orgId = '', valueHash = ''] = Buffer.from(payload, 'base64url').toString().split('.');
  if (!z.uuid().safeParse(orgId).success || !/^[0-9a-f]{64}$/.test(valueHash)) return null;
  return { orgId, valueHash };
}

/** Désinscription par le destinataire : opposition, coordonnées retirées, relances arrêtées. */
export async function applyOptOut(db: Database, o: { orgId: string; valueHash: string }) {
  await withTenant(db, { orgId: o.orgId }, async (tx) => {
    const inserted = await tx
      .insert(schema.suppressionList)
      .values({
        organizationId: o.orgId,
        valueHash: o.valueHash,
        channel: 'email',
        reason: 'opt_out',
        valueKind: 'email',
        displayHint: '•••',
      })
      .onConflictDoNothing()
      .returning({ id: schema.suppressionList.id });
    const c = schema.contacts;
    const gone = await removeContacts(tx, o.orgId, {
      reason: 'opposition',
      where: and(eq(c.valueHash, o.valueHash), eq(c.channel, 'email')),
    });
    // Lien rejoué : déjà appliqué, rien à refaire.
    if (!inserted[0] && !gone.length) return;
    await stopSequencesFor(tx, [...new Set(gone.map((g) => g.prospectId))]);
    await requestPurge(tx, o.orgId);
    if (inserted[0])
      await emitEvent(tx, o.orgId, 'suppression.added', { suppressionId: inserted[0].id });
    await writeAudit(tx, {
      orgId: o.orgId,
      actorType: 'system',
      action: 'compliance.opt_out_link',
      metadata: { contactsDeleted: gone.length },
    });
  });
}

// ---- Envoi ----------------------------------------------------------------------------------

export const sendInputSchema = z
  .object({
    prospectId: z.uuid(),
    mailboxId: z.uuid(),
    subject: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(8000),
    language: z.enum(['fr', 'en']).default('fr'),
  })
  .strict();

/** UN message, à UN destinataire, à la demande explicite de l'utilisateur. */
export async function sendEmail(
  deps: MailDeps,
  actor: Actor,
  input: z.infer<typeof sendInputSchema>,
) {
  const t = { orgId: actor.orgId, userId: actor.userId };
  const s = schema.sentEmails;
  const contentHash = sha256Hex(`${input.subject}\n${input.body}`);
  // Réservation sous verrou de la boîte : plafond et doublon contrôlés sans course.
  const prep = await withTenant(deps.db, t, async (tx) => {
    const box = await mailboxOr404(tx, actor.userId, input.mailboxId);
    if (box.status !== 'connected') throw new AppError('conflict', 'boîte à reconnecter');
    const r = await recipientFor(deps, tx, actor, input.prospectId);
    if (!r.ok) throw new AppError('forbidden', r.reason);
    await lockOrgQuotas(tx, actor.orgId);
    if ((await sentToday(tx, box.email)) >= box.dailyLimit)
      throw new AppError('quota_exceeded', 'plafond quotidien de la boîte');
    const [dup] = await tx
      .select({ id: s.id })
      .from(s)
      .where(
        and(
          eq(s.prospectId, input.prospectId),
          eq(s.contentHash, contentHash),
          inArray(s.status, ['sending', 'sent']),
        ),
      );
    if (dup) throw new AppError('conflict', 'message déjà envoyé à ce prospect');
    const [row] = await tx
      .insert(s)
      .values({
        organizationId: actor.orgId,
        mailboxId: box.id,
        prospectId: input.prospectId,
        userId: actor.userId,
        contentHash,
        fromHash: fromHashOf(box.email),
      })
      .returning({ id: s.id });
    return { box, r, sentId: row!.id };
  });
  const unsubscribeUrl = `${deps.baseUrl.replace(/\/$/, '')}/api/email/optout?token=${optOutToken(
    deps.hashKey,
    actor.orgId,
    prep.r.valueHash,
  )}`;
  const footer = legalFooter(prep.r.decision.conditions.footer, input.language, {
    name: prep.r.org.name,
  });
  const link =
    input.language === 'fr'
      ? `Se désinscrire : ${unsubscribeUrl}`
      : `Unsubscribe: ${unsubscribeUrl}`;
  const body = [input.body, footer, link].filter(Boolean).join('\n\n');
  let providerId: string | null;
  try {
    const token = await accessToken(deps, actor.orgId, prep.box);
    providerId = await sendMime(
      deps.http ?? safeMailHttp,
      prep.box.provider as MailProvider,
      token,
      buildMime({
        from: prep.box.email,
        to: prep.r.to,
        subject: input.subject,
        body,
        unsubscribeUrl,
      }),
    );
  } catch (err) {
    await withTenant(deps.db, t, (tx) =>
      tx.update(s).set({ status: 'failed' }).where(eq(s.id, prep.sentId)),
    );
    if (err instanceof OAuthRevokedError) {
      await markExpired(deps, actor.orgId, prep.box.id);
      throw new AppError('conflict', 'boîte à reconnecter');
    }
    throw err;
  }
  await withTenant(deps.db, t, async (tx) => {
    await tx
      .update(s)
      .set({ status: 'sent', providerMessageId: providerId?.slice(0, 200) })
      .where(eq(s.id, prep.sentId));
    const [message] = await tx
      .insert(schema.messages)
      .values({
        organizationId: actor.orgId,
        prospectId: input.prospectId,
        campaignId: prep.r.pr.campaignId,
        channel: 'email',
        language: input.language,
        subject: input.subject,
        body: input.body,
        footer,
        generatedBy: 'user',
        status: 'sent_manually',
        sentAt: new Date(),
        complianceDecision: prep.r.decision,
        createdBy: actor.userId,
      })
      .returning({ id: schema.messages.id });
    await tx
      .update(schema.prospects)
      .set({ stageKey: 'contacted', stageChangedAt: sql`now()`, updatedAt: sql`now()` })
      .where(and(eq(schema.prospects.id, input.prospectId), eq(schema.prospects.stageKey, 'new')));
    await logActivity(tx, {
      orgId: actor.orgId,
      prospectId: input.prospectId,
      actorUserId: actor.userId,
      type: 'message_status',
      payload: { messageId: message!.id, to: 'sent_manually', channel: 'email' },
    });
    await emitEvent(tx, actor.orgId, 'message.sent', {
      prospectId: input.prospectId,
      messageId: message!.id,
    });
    await writeAudit(tx, {
      orgId: actor.orgId,
      actorType: 'user',
      actorUserId: actor.userId,
      action: 'email.sent',
      targetType: 'prospect',
      targetId: input.prospectId,
      metadata: { mailboxId: prep.box.id },
    });
  });
  return { sent: true, to: prep.r.to, from: prep.box.email };
}

// ---- Export Google Sheets -------------------------------------------------------------------

export async function exportToSheet(
  deps: MailDeps,
  actor: Actor,
  input: { mailboxId: string; name: string; campaignId?: string },
) {
  const t = { orgId: actor.orgId, userId: actor.userId };
  const { box, rows } = await withTenant(deps.db, t, async (tx) => {
    const box = await mailboxOr404(tx, actor.userId, input.mailboxId);
    if (box.provider !== 'google' || !box.scopes.includes(SHEETS_SCOPE))
      throw new AppError('conflict', 'autorisation Google Sheets absente');
    const p = schema.prospects;
    const found = await tx
      .select()
      .from(p)
      .where(prospectWhere(actor, { campaignId: input.campaignId }))
      .orderBy(desc(p.deliveredAt))
      .limit(2000);
    // Mêmes droits que l'export CSV : champs exportables seulement.
    const { items } = await outputProspects(tx, found, {
      orgId: actor.orgId,
      channel: 'export',
      keyring: deps.keyring,
    });
    await writeAudit(tx, {
      orgId: actor.orgId,
      actorType: 'user',
      actorUserId: actor.userId,
      action: 'prospect.export_sheet',
      metadata: { rows: items.length },
    });
    return {
      box,
      rows: [
        ['name', 'country', 'city', 'website', 'email', 'phone', 'score', 'licenses'],
        ...items.map((i) => [
          i.name,
          i.countryCode,
          i.city,
          i.website,
          i.contacts.find((c) => c.channel === 'email')?.value ?? '',
          i.contacts.find((c) => c.channel === 'phone')?.value ?? '',
          i.score,
          i.attributions.join(' | '),
        ]),
      ],
    };
  });
  try {
    const token = await accessToken(deps, actor.orgId, box);
    const sheet = await createSheet(deps.http ?? safeMailHttp, token, input.name, rows);
    return { url: sheet.url, rows: rows.length - 1 };
  } catch (err) {
    if (err instanceof OAuthRevokedError) {
      await markExpired(deps, actor.orgId, box.id);
      throw new AppError('conflict', 'boîte à reconnecter');
    }
    throw err;
  }
}
