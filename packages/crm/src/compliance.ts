import { z } from 'zod';
import {
  AppError,
  domainChain,
  isFreeMailDomain,
  isIndividualKind,
  normalizeDomainName,
  normalizeSearch,
  PROSPECT_KINDS,
} from '@scoutra/core';
import { keyedHash, normalizeContactValue } from '@scoutra/crypto';
import {
  and,
  eq,
  inArray,
  isNotNull,
  like,
  or,
  schema,
  sql,
  writeAudit,
  type Transaction,
} from '@scoutra/db';
import { normalizePhone } from '@scoutra/agents';
import { emitEvent } from './outbox';
import { phoneHashes } from './phone';
import { requestPurge } from './purge';
import { removeContacts, type RemovalReason } from './removal';
import { stopSequencesFor } from './sequences';

/**
 * Conformité : oppositions (liste de suppression, empreintes seulement) et demandes des
 * personnes concernées (effacement en cascade, opposition, accès) avec délai légal suivi.
 */
export const suppressionInputSchema = z
  .object({
    kind: z.enum(['email', 'phone', 'domain']),
    value: z.string().trim().min(3).max(320),
    reason: z.enum(['opt_out', 'erasure', 'bounce', 'complaint']).default('opt_out'),
    note: z.string().trim().max(200).optional(),
  })
  .strict();

export function maskHint(kind: 'email' | 'phone' | 'domain', v: string): string {
  if (kind === 'domain') return v;
  if (kind === 'email') {
    const [l = '', d = ''] = v.split('@');
    return `${l.slice(0, 1)}•••@${d}`.slice(0, 120);
  }
  return `•••${v.slice(-2)}`;
}

/** Après un effacement : plus d'initiale ni de domaine, seulement l'extension (constat 19). */
export function erasedHint(kind: 'email' | 'phone', hint: string): string {
  return kind === 'email' ? `•••@•••.${hint.split('.').pop() ?? ''}` : '•••';
}

/** Pays de l'organisation : lecture par défaut d'un numéro saisi sans indicatif. */
async function orgCountry(tx: Transaction): Promise<string | undefined> {
  const [o] = await tx.select({ c: schema.organizations.countryCode }).from(schema.organizations);
  return o?.c;
}
const removalReason = (r: string): RemovalReason => (r === 'erasure' ? 'erasure' : 'opposition');

/** Valeur normalisée + empreinte (même calcul que l'insertion des contacts). */
export function subjectHash(
  kind: 'email' | 'phone' | 'domain',
  value: string,
  hashKey: Buffer,
  country?: string | null,
) {
  if (kind === 'domain') {
    const d = normalizeDomainName(value);
    if (!d)
      throw new AppError('invalid_input', 'domaine', [{ path: 'value', code: 'invalid_domain' }]);
    // Messagerie grand public : une opposition par domaine supprimerait les contacts de tiers.
    if (isFreeMailDomain(d))
      throw new AppError('invalid_input', 'domaine de messagerie grand public', [
        { path: 'value', code: 'webmail_domain' },
      ]);
    return { normalized: d, hash: keyedHash(d, hashKey, 'domain'), channel: 'email' as const };
  }
  const normalized =
    kind === 'phone' ? normalizePhone(value, country) : normalizeContactValue(kind, value);
  if (kind === 'email' && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(normalized))
    throw new AppError('invalid_input', 'email', [{ path: 'value', code: 'invalid_email' }]);
  if (kind === 'phone' && !/^\+?\d{6,16}$/.test(normalized))
    throw new AppError('invalid_input', 'téléphone', [{ path: 'value', code: 'invalid_phone' }]);
  return { normalized, hash: keyedHash(normalized, hashKey, `contact:${kind}`), channel: kind };
}

/**
 * Ajoute une opposition et applique ses effets : coordonnées correspondantes supprimées ; pour un
 * domaine, prospects de ce domaine marqués « opposition ». La valeur n'est jamais stockée.
 */
export async function addSuppression(
  tx: Transaction,
  o: { orgId: string; userId: string; hashKey: Buffer; canManageDomains: boolean },
  i: z.infer<typeof suppressionInputSchema>,
) {
  // Un domaine entier touche les contacts de tous les membres : réservé à compliance:manage (2FA).
  if (i.kind === 'domain' && !o.canManageDomains) throw new AppError('forbidden');
  const country = await orgCountry(tx);
  const s = subjectHash(i.kind, i.value, o.hashKey, country);
  const [row] = await tx
    .insert(schema.suppressionList)
    .values({
      organizationId: o.orgId,
      valueHash: s.hash,
      channel: s.channel,
      reason: i.reason,
      valueKind: i.kind,
      displayHint: maskHint(i.kind, s.normalized),
      note: i.note,
      createdBy: o.userId,
    })
    .onConflictDoNothing()
    .returning();
  let contactsDeleted: number;
  let prospectsSuppressed = 0;
  const affected: string[] = [];
  if (i.kind === 'domain') {
    const rows = await tx
      .update(schema.prospects)
      .set({ status: 'suppressed', rejectionReason: 'opposition', updatedAt: sql`now()` })
      // Sous-domaines compris (audit B10).
      .where(
        or(
          eq(schema.prospects.websiteDomain, s.normalized),
          like(schema.prospects.websiteDomain, `%.${s.normalized.replace(/[\\%_]/g, '\\$&')}`),
        ),
      )
      .returning({ id: schema.prospects.id });
    prospectsSuppressed = rows.length;
    affected.push(...rows.map((r) => r.id));
    contactsDeleted = (
      await removeContacts(tx, o.orgId, {
        reason: removalReason(i.reason),
        prospectIds: rows.map((r) => r.id),
      })
    ).length;
  } else {
    const gone = await removeContacts(tx, o.orgId, {
      reason: removalReason(i.reason),
      where: and(
        eq(schema.contacts.channel, i.kind),
        i.kind === 'phone'
          ? inArray(schema.contacts.valueHash, phoneHashes(i.value, o.hashKey, country))
          : eq(schema.contacts.valueHash, s.hash),
      ),
    });
    contactsDeleted = gone.length;
    affected.push(...new Set(gone.map((g) => g.prospectId)));
  }
  // Séquences en cours des prospects concernés : arrêtées (plus aucune relance planifiée).
  const sequencesStopped = await stopSequencesFor(tx, affected);
  await writeAudit(tx, {
    orgId: o.orgId,
    actorType: 'user',
    actorUserId: o.userId,
    action: 'compliance.suppression_added',
    targetType: 'suppression',
    targetId: row?.id ?? 'existing',
    metadata: {
      kind: i.kind,
      reason: i.reason,
      contactsDeleted,
      prospectsSuppressed,
      sequencesStopped,
    },
  });
  // Destruction de données : journal dédié (qui, combien, quels prospects), sans valeur personnelle.
  if (contactsDeleted > 0)
    await writeAudit(tx, {
      orgId: o.orgId,
      actorType: 'user',
      actorUserId: o.userId,
      action: 'compliance.contacts_destroyed',
      targetType: 'suppression',
      targetId: row?.id ?? 'existing',
      metadata: {
        kind: i.kind,
        reason: i.reason,
        contactsDeleted,
        prospectIds: affected.slice(0, 200),
      },
    });
  if (row) await emitEvent(tx, o.orgId, 'suppression.added', { suppressionId: row.id });
  await requestPurge(tx, o.orgId);
  return {
    id: row?.id ?? null,
    duplicate: !row,
    contactsDeleted,
    prospectsSuppressed,
    sequencesStopped,
  };
}

export const dsrInputSchema = z
  .object({
    type: z.enum(['erasure', 'opposition', 'access', 'rectification']),
    /** `name`, `url`, `prospect` : un particulier sans coordonnée collectée reste identifiable. */
    kind: z.enum(['email', 'phone', 'name', 'url', 'prospect']),
    value: z.string().trim().min(3).max(320),
    /** Date de réception (par défaut maintenant) : le délai légal court à partir d'elle. */
    receivedAt: z.iso
      .datetime()
      .refine((v) => {
        const t = Date.parse(v);
        // Ni dans le futur (délai légal repoussé) ni à plus d'un an (constat 15).
        return t <= Date.now() + 5 * 60_000 && t >= Date.now() - 366 * 86_400_000;
      }, 'date de réception hors limites')
      .optional(),
  })
  .strict();

const LEGAL_DELAY_DAYS = 30;

type SubjectKind = z.infer<typeof dsrInputSchema>['kind'];

/** Forme comparable d'un identifiant de personne (nom sans accents, URL, identifiant de fiche). */
export function identityValue(kind: 'name' | 'url' | 'prospect' | 'key', value: string): string {
  if (kind === 'name') return normalizeSearch(value);
  const v = value.trim().toLowerCase();
  return kind === 'url' ? v.replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '') : v;
}

export function identityHash(
  kind: 'name' | 'url' | 'prospect' | 'key',
  value: string,
  hashKey: Buffer,
): string {
  return keyedHash(identityValue(kind, value), hashKey, `identity:${kind}`);
}

/** Vrai si la fiche (clé de dédoublonnage, URL, ou nom d'un particulier) a été effacée. */
export async function isIdentitySuppressed(
  tx: Transaction,
  hashKey: Buffer,
  c: { dedupeKey: string; urls?: (string | null | undefined)[]; personName?: string | null },
): Promise<boolean> {
  const hashes = [identityHash('key', c.dedupeKey, hashKey)];
  for (const u of c.urls ?? []) if (u) hashes.push(identityHash('url', u, hashKey));
  if (c.personName) hashes.push(identityHash('name', c.personName, hashKey));
  const [hit] = await tx
    .select({ id: schema.suppressionList.id })
    .from(schema.suppressionList)
    .where(inArray(schema.suppressionList.valueHash, hashes))
    .limit(1);
  return !!hit;
}

const INDIVIDUAL_KINDS = PROSPECT_KINDS.filter((k) => isIndividualKind(k));

/**
 * Efface des fiches entières (preuves, coordonnées, messages, historique, tâches en cascade) et
 * inscrit leurs identifiants en opposition pour qu'elles ne soient jamais recollectées.
 */
export async function eraseProspects(
  tx: Transaction,
  o: { orgId: string; userId: string; hashKey: Buffer },
  ids: string[],
): Promise<number> {
  if (ids.length === 0) return 0;
  const p = schema.prospects;
  const rows = await tx.select().from(p).where(inArray(p.id, ids));
  if (rows.length === 0) return 0;
  const found = rows.map((r) => r.id);
  const urls = await tx
    .select({ prospectId: schema.evidence.prospectId, url: schema.evidence.sourceUrl })
    .from(schema.evidence)
    .where(inArray(schema.evidence.prospectId, found));
  const hashes = new Set<string>();
  for (const r of rows) {
    hashes.add(identityHash('key', r.dedupeKey, o.hashKey));
    if (!isIndividualKind(r.kind)) continue;
    hashes.add(identityHash('name', r.displayName, o.hashKey));
    for (const u of urls)
      if (u.prospectId === r.id && u.url) hashes.add(identityHash('url', u.url, o.hashKey));
  }
  const contacts = await tx
    .select({ hash: schema.contacts.valueHash, channel: schema.contacts.channel })
    .from(schema.contacts)
    .where(inArray(schema.contacts.prospectId, found));
  await tx
    .insert(schema.suppressionList)
    .values([
      ...[...hashes].map((valueHash) => ({
        organizationId: o.orgId,
        valueHash,
        channel: 'email' as const,
        reason: 'erasure' as const,
        valueKind: 'identity',
        displayHint: '•••',
        createdBy: o.userId,
      })),
      ...contacts.map((c) => ({
        organizationId: o.orgId,
        valueHash: c.hash,
        channel: c.channel,
        reason: 'erasure' as const,
        valueKind: c.channel === 'phone' ? 'phone' : 'email',
        displayHint: '•••',
        createdBy: o.userId,
      })),
    ])
    .onConflictDoNothing();
  await scrubMentions(tx, rows);
  // Notifications liées (titre ou lien désignant le prospect) : supprimées avec lui.
  await tx.delete(schema.notifications).where(
    inArray(
      schema.notifications.link,
      found.map((x) => `/prospects/${x}`),
    ),
  );
  const gone = await tx.delete(p).where(inArray(p.id, found)).returning({ id: p.id });
  await requestPurge(tx, o.orgId);
  await writeAudit(tx, {
    orgId: o.orgId,
    actorType: 'user',
    actorUserId: o.userId,
    action: 'compliance.prospects_erased',
    targetType: 'prospect',
    targetId: found[0]!,
    metadata: { count: gone.length, prospectIds: found.slice(0, 200) },
  });
  return gone.length;
}

/**
 * Nom d'un particulier ou titre de tâche recopié hors de la fiche : notifications (titre d'une
 * tâche échue, texte libre) et texte recherché des vues et recherches enregistrées.
 */
async function scrubMentions(
  tx: Transaction,
  rows: (typeof schema.prospects.$inferSelect)[],
): Promise<void> {
  const n = schema.notifications;
  const tasks = await tx
    .select({ title: schema.tasks.title })
    .from(schema.tasks)
    .where(
      inArray(
        schema.tasks.prospectId,
        rows.map((r) => r.id),
      ),
    );
  if (tasks.length)
    await tx.delete(n).where(
      inArray(
        n.title,
        tasks.map((t) => `Tâche échue : ${t.title}`.slice(0, 200)),
      ),
    );
  const names = rows.filter((r) => isIndividualKind(r.kind)).map((r) => r.displayName);
  for (const name of names.filter((x) => x.length >= 3)) {
    await tx.update(n).set({
      title: sql`replace(${n.title}, ${name}, '•••')`,
      body: sql`replace(${n.body}, ${name}, '•••')`,
    });
    for (const t of [schema.savedViews, schema.savedSearches])
      await tx
        .update(t)
        .set({ filters: sql`${t.filters} - 'q'` })
        .where(
          sql`length(${t.filters}->>'q') >= 3 and (position(lower(${t.filters}->>'q') in lower(${name})) > 0
              or position(lower(${name}) in lower(${t.filters}->>'q')) > 0)`,
        );
  }
}

/** Fiches désignées par une empreinte d'identité (nom d'un particulier, URL ou identifiant). */
async function findByIdentity(
  tx: Transaction,
  hashKey: Buffer,
  subject: { kind: 'name' | 'url' | 'prospect'; hash: string },
): Promise<string[]> {
  const p = schema.prospects;
  const matches = new Set<string>();
  const base = tx
    .select({ id: p.id, name: p.displayName, domain: p.websiteDomain, kind: p.kind })
    .from(p);
  const rows =
    subject.kind === 'name' ? await base.where(inArray(p.kind, INDIVIDUAL_KINDS)) : await base;
  for (const r of rows) {
    const values =
      subject.kind === 'name' ? [r.name] : subject.kind === 'prospect' ? [r.id] : [r.domain];
    if (values.some((v) => v && identityHash(subject.kind, v, hashKey) === subject.hash))
      matches.add(r.id);
  }
  if (subject.kind === 'url') {
    const urls = await tx
      .select({ prospectId: schema.evidence.prospectId, url: schema.evidence.sourceUrl })
      .from(schema.evidence)
      .where(isNotNull(schema.evidence.sourceUrl));
    for (const u of urls)
      if (u.url && identityHash('url', u.url, hashKey) === subject.hash) matches.add(u.prospectId);
  }
  return [...matches];
}

export async function createRequest(
  tx: Transaction,
  o: { orgId: string; hashKey: Buffer },
  i: z.infer<typeof dsrInputSchema>,
) {
  let subject: { hash: string; hint: string };
  if (i.kind === 'email' || i.kind === 'phone') {
    const s = subjectHash(i.kind, i.value, o.hashKey, await orgCountry(tx));
    subject = { hash: s.hash, hint: maskHint(i.kind, s.normalized) };
  } else {
    const hint =
      i.kind === 'name'
        ? identityValue('name', i.value)
            .split(' ')
            .map((w) => `${w.slice(0, 1)}•••`)
            .join(' ')
        : i.kind === 'url'
          ? `${identityValue('url', i.value).split('/')[0]}/•••`
          : 'fiche •••';
    subject = { hash: identityHash(i.kind, i.value, o.hashKey), hint: hint.slice(0, 120) };
  }
  const received = i.receivedAt ? new Date(i.receivedAt) : new Date();
  const [r] = await tx
    .insert(schema.dataSubjectRequests)
    .values({
      organizationId: o.orgId,
      type: i.type,
      subjectHash: subject.hash,
      subjectHint: subject.hint,
      receivedAt: received,
      dueAt: new Date(received.getTime() + LEGAL_DELAY_DAYS * 86_400_000),
      result: { kind: i.kind },
    })
    .returning();
  return r!;
}

/** Identifiants complémentaires quand la première valeur n'a rien permis de trouver. */
export const dsrProcessSchema = z
  .object({
    name: z.string().trim().min(3).max(300).optional(),
    url: z.string().trim().min(4).max(2048).optional(),
    prospectId: z.uuid().optional(),
  })
  .strict();

/**
 * Traitement d'une demande. Effacement : coordonnées correspondantes supprimées ; un prospect
 * PERSONNE est supprimé entièrement ; la valeur est ajoutée à la liste d'opposition. Si RIEN ne
 * permet d'identifier la personne, la demande passe « impossible à identifier » (`unidentified`),
 * jamais « traitée » (audit H1) ; elle peut être reprise avec un nom, une URL ou une fiche.
 */
export async function processRequest(
  tx: Transaction,
  o: { orgId: string; userId: string; hashKey: Buffer },
  id: string,
  extra: z.infer<typeof dsrProcessSchema> = {},
) {
  const [r] = await tx
    .select()
    .from(schema.dataSubjectRequests)
    .where(eq(schema.dataSubjectRequests.id, id))
    .for('update');
  if (!r) throw new AppError('not_found');
  if (r.status === 'done') throw new AppError('conflict', 'déjà traitée');
  const kind = ((r.result as { kind?: string }).kind ?? 'email') as SubjectKind;
  const channel = kind === 'email' || kind === 'phone' ? kind : null;
  const contacts = channel
    ? await tx
        .select({ id: schema.contacts.id, prospectId: schema.contacts.prospectId })
        .from(schema.contacts)
        .where(
          and(eq(schema.contacts.valueHash, r.subjectHash), eq(schema.contacts.channel, channel)),
        )
    : [];
  const matched = new Set(contacts.map((c) => c.prospectId));
  if (!channel)
    for (const x of await findByIdentity(tx, o.hashKey, {
      kind: kind as 'name' | 'url' | 'prospect',
      hash: r.subjectHash,
    }))
      matched.add(x);
  for (const [k, value] of [
    ['name', extra.name],
    ['url', extra.url],
    ['prospect', extra.prospectId],
  ] as const) {
    if (!value) continue;
    const hash = identityHash(k, value, o.hashKey);
    for (const x of await findByIdentity(tx, o.hashKey, { kind: k, hash })) matched.add(x);
  }
  const prospectIds = [...matched];
  const found = contacts.length > 0 || prospectIds.length > 0;
  let result: Record<string, unknown> = {
    kind,
    contactsFound: contacts.length,
    prospectsFound: prospectIds.length,
  };
  const hint =
    r.type === 'erasure' && channel ? erasedHint(channel, r.subjectHint ?? '') : r.subjectHint;
  if (r.type === 'erasure' || r.type === 'opposition') {
    let prospectsDeleted = 0;
    if (r.type === 'erasure' && prospectIds.length) {
      const persons = await tx
        .select({ id: schema.prospects.id, kind: schema.prospects.kind })
        .from(schema.prospects)
        .where(inArray(schema.prospects.id, prospectIds));
      // Fiche désignée explicitement (URL, identifiant) ou particulier : effacée entièrement.
      const explicit = !channel || !!extra.url || !!extra.prospectId;
      const erased = persons.filter((p) => explicit || isIndividualKind(p.kind)).map((p) => p.id);
      // Avant la suppression des fiches : leurs liens avec les outils disparaissent avec elles.
      await removeContacts(tx, o.orgId, { reason: 'erasure', prospectIds: erased });
      prospectsDeleted = await eraseProspects(tx, o, erased);
    } else if (r.type === 'opposition' && !channel && prospectIds.length) {
      await tx
        .update(schema.prospects)
        .set({ status: 'suppressed', rejectionReason: 'opposition', updatedAt: sql`now()` })
        .where(inArray(schema.prospects.id, prospectIds));
      await removeContacts(tx, o.orgId, { reason: 'opposition', prospectIds });
      await stopSequencesFor(tx, prospectIds);
    }
    if (contacts.length)
      await removeContacts(tx, o.orgId, {
        reason: removalReason(r.type),
        where: inArray(
          schema.contacts.id,
          contacts.map((c) => c.id),
        ),
      });
    // L'opposition est enregistrée même sans résultat : la valeur ne sera jamais collectée.
    if (channel || kind === 'name' || kind === 'url')
      await tx
        .insert(schema.suppressionList)
        .values({
          organizationId: o.orgId,
          valueHash: r.subjectHash,
          channel: channel ?? 'email',
          reason: r.type === 'erasure' ? 'erasure' : 'opt_out',
          valueKind: channel ?? 'identity',
          displayHint: hint,
          createdBy: o.userId,
        })
        .onConflictDoNothing();
    await requestPurge(tx, o.orgId);
    result = { ...result, contactsDeleted: contacts.length, prospectsDeleted, suppressed: true };
  }
  const status = found ? 'done' : 'unidentified';
  const [after] = await tx
    .update(schema.dataSubjectRequests)
    .set({
      status,
      completedAt: found ? new Date() : null,
      handledBy: o.userId,
      result,
      // Indice conservé tant que la demande peut encore être reprise.
      subjectHint: found ? hint : r.subjectHint,
    })
    .where(eq(schema.dataSubjectRequests.id, id))
    .returning();
  await writeAudit(tx, {
    orgId: o.orgId,
    actorType: 'user',
    actorUserId: o.userId,
    action: `compliance.request_${r.type}`,
    targetType: 'data_subject_request',
    targetId: id,
    metadata: { ...result, status },
  });
  return after!;
}

/**
 * Vrai si l'un des domaines (ou l'un de leurs domaines parents) est en opposition. Domaines
 * normalisés (minuscules, sans www.) ; comparaison par empreinte comme à l'ajout.
 */
export async function isDomainSuppressed(
  tx: Transaction,
  hashKey: Buffer,
  domains: Iterable<string | null | undefined>,
): Promise<boolean> {
  const hashes = new Set<string>();
  for (const raw of domains) {
    const d = normalizeDomainName(raw);
    if (d) for (const c of domainChain(d)) hashes.add(keyedHash(c, hashKey, 'domain'));
  }
  if (!hashes.size) return false;
  const [hit] = await tx
    .select({ id: schema.suppressionList.id })
    .from(schema.suppressionList)
    .where(inArray(schema.suppressionList.valueHash, [...hashes]))
    .limit(1);
  return !!hit;
}
