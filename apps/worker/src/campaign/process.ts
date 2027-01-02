import {
  draftMessage,
  extractSiteFacts,
  legalAudience,
  playbookFor,
  scoreProspect,
  siteShowsName,
  verifyEmail,
  verifyPhone,
  type Draft,
  type ScoringInput,
} from '@scoutra/agents';
import { DELIVERY_CREDITS, MILLICREDITS_PER_CREDIT, type DeliveryQuality } from '@scoutra/billing';
import { allowedChannels, type ComplianceDecision } from '@scoutra/compliance';
import { readWebsite, websiteManifest } from '@scoutra/connectors';
import {
  isIndividualKind,
  verificationLevel,
  type ContactChannel,
  type SignalKey,
  type VerificationStatus,
} from '@scoutra/core';
import { decryptSecret, type EncryptedSecret } from '@scoutra/crypto';
import {
  and,
  consumeCredits,
  lockOrgQuotas,
  count,
  eq,
  gte,
  recordUsage,
  schema,
  sql,
  withTenant,
} from '@scoutra/db';
import type { JobPayload } from '@scoutra/queue';
import { usageOfError, type Usage } from '@scoutra/ai';
import { emitEvent } from '@scoutra/crm';
import { Deferred, campaignCostMode, type prospectProcessJob } from '@scoutra/queue';
import { emit, latestSpec, loadOrg, planFor, recordLlm } from './context';
import { connectorCtx, resolveKeys, type CampaignDeps } from './deps';
import { insertContact } from './search';

const CHANNEL_PRIORITY: ContactChannel[] = [
  'email',
  'phone',
  'whatsapp',
  'website_form',
  'social_page',
];

/** Part du prix de livraison quand seule une adresse non vérifiée est disponible. */
export const UNVERIFIED_DELIVERY_RATIO = 0.5;

export function deliveryAmountMc(
  quality: DeliveryQuality,
  contacts: readonly { channel: ContactChannel; status: VerificationStatus }[],
): number {
  const full = DELIVERY_CREDITS[quality] * MILLICREDITS_PER_CREDIT;
  const levels = contacts.map((c) => ({
    channel: c.channel,
    level: verificationLevel(c.status),
  }));
  const verified = levels.some((c) => c.level === 'verified');
  const unverifiedEmail = levels.some((c) => c.channel === 'email' && c.level !== 'invalid');
  return !verified && unverifiedEmail ? Math.round(full * UNVERIFIED_DELIVERY_RATIO) : full;
}

/**
 * Un prospect : enrichissement → vérification → garde-fou → notation → livraison (débit de la
 * réservation, idempotent) → rédaction. Pas de résultat = pas de débit : un prospect écarté
 * (score, aucun canal autorisé, budget épuisé) ne consomme rien.
 */
export async function handleProcess(
  deps: CampaignDeps,
  p: JobPayload<typeof prospectProcessJob>,
  signal?: AbortSignal,
) {
  const orgId = p.organizationId;
  const loaded = await withTenant(deps.db, { orgId }, async (tx) => {
    const [c] = await tx
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, p.campaignId));
    const [pr] = await tx
      .select()
      .from(schema.prospects)
      .where(eq(schema.prospects.id, p.prospectId));
    if (c?.status === 'paused') return { paused: true as const };
    if (!c || !pr || c.status !== 'running' || pr.campaignId !== c.id) return null;
    // Déjà traité (ou en opposition). Un prospect DÉBITÉ mais resté `found` (panne avant la fin
    // du traitement) est repris : le débit est idempotent et ne sera pas refait (audit M1).
    if (pr.status !== 'found') return null;
    return {
      c,
      pr,
      spec: await latestSpec(tx, c.id),
      org: await loadOrg(tx),
      // Mission : son objectif décrit la CIBLE, pas l'offre ; validation humaine éventuelle.
      mission:
        (
          await tx
            .select({ validate: schema.missions.validateProspects })
            .from(schema.missionRuns)
            .innerJoin(schema.missions, eq(schema.missions.id, schema.missionRuns.missionId))
            .where(eq(schema.missionRuns.campaignId, c.id))
            .limit(1)
        )[0] ?? null,
      plan: await planFor(tx, deps.now()),
    };
  });
  // Campagne en pause : même tâche reportée d'une minute.
  if (loaded && 'paused' in loaded) {
    return new Deferred(60);
  }
  if (!loaded?.spec) return { skipped: true };
  const { c, pr, org } = loaded;
  const spec = loaded.spec.spec;
  const playbook = playbookFor(spec.model);
  // Réservation atteinte (ou nombre demandé livré) : on s'arrête AVANT toute dépense (constat 4).
  const perMc = DELIVERY_CREDITS[c.quality as DeliveryQuality] * MILLICREDITS_PER_CREDIT;
  const resumed = !!pr.deliveredAt;
  if (
    !resumed &&
    ((deps.mode === 'saas' && c.consumedMc + perMc > c.reservedMc) ||
      c.deliveredCount >= c.maxProspects)
  ) {
    await withTenant(deps.db, { orgId }, async (tx) => {
      await tx
        .update(schema.prospects)
        .set({ status: 'rejected', rejectionReason: 'budget_exhausted', updatedAt: deps.now() })
        // Jamais par-dessus une opposition saisie entre-temps (audit M2).
        .where(and(eq(schema.prospects.id, pr.id), eq(schema.prospects.status, 'found')));
      await emit(tx, orgId, c.id, 'prospect.updated', {
        prospectId: pr.id,
        status: 'rejected',
        score: null,
        reason: 'budget_exhausted',
      });
    });
    return { outcome: 'budget_exhausted' };
  }
  // Mode de coût réévalué avant CHAQUE appel IA (garde-fou organisation + borne de campagne).
  const costMode = () =>
    withTenant(deps.db, { orgId }, (tx) => campaignCostMode(tx, deps.mode, c, deps.now()));
  const key = await resolveKeys(deps, orgId);

  // Coûts IA des appels ÉCHOUÉS (refus, sortie invalide) : journalisés aussi (constat 11).
  const failedAi: { agent: string; usage: Usage }[] = [];
  const keepCost = (agent: string) => (err: unknown) => {
    const u = usageOfError(err);
    if (u) failedAi.push({ agent, usage: u });
  };

  // 1. Enrichissement (site public)
  const attrs = (pr.attributes ?? {}) as Record<string, unknown>;
  // Personne physique : pas de lecture de site ni de collecte de coordonnées (constat 1).
  const individual = isIndividualKind(pr.kind);
  const site =
    pr.websiteDomain && !individual
      ? await readWebsite(pr.websiteDomain, connectorCtx(deps, key, signal))
      : null;
  const ai =
    site && (await costMode()) === 'normal'
      ? await extractSiteFacts(site, deps.llm, signal).catch((e: unknown) => {
          keepCost('enrichment')(e);
          return null;
        })
      : null;

  // 2. Contacts du site + vérification
  const verified = await withTenant(deps.db, { orgId }, async (tx) => {
    if (site) {
      await recordUsage(tx, {
        orgId,
        campaignId: c.id,
        kind: 'crawl',
        provider: 'website',
        source: 'website',
        units: site.fetchedPages,
        costMicroUsd: site.fetchedPages * websiteManifest.costMicroUsdPerRequest,
      });
      const src = {
        code: 'website',
        url: `https://${site.domain}/`,
        legalBasis: 'legitimate_interest',
        country: pr.countryCode,
      };
      // Le site lui-même prouve le domaine, et le nom s'il l'affiche : droits de sortie par champ.
      if (site.reachable) {
        const proof = {
          organizationId: orgId,
          prospectId: pr.id,
          sourceCode: 'website',
          sourceUrl: src.url,
          collectedAt: deps.now(),
          legalBasis: 'legitimate_interest' as const,
          countryCode: pr.countryCode,
        };
        const rows = [{ ...proof, fieldPath: 'website_domain' }];
        if (siteShowsName(pr.displayName, [site.title, site.description]))
          rows.push({ ...proof, fieldPath: 'display_name' });
        await tx.insert(schema.evidence).values(rows);
      }
      for (const e of site.emails.slice(0, 3))
        await insertContact(deps, tx, {
          orgId,
          prospectId: pr.id,
          channel: 'email',
          value: e,
          source: src,
        });
      for (const ph of site.phones.slice(0, 2))
        await insertContact(deps, tx, {
          orgId,
          prospectId: pr.id,
          channel: 'phone',
          value: ph,
          source: src,
        });
      await recordLlm(tx, orgId, c.id, 'enrichment', ai?.usage, deps.llm.provider);
    }
    return tx.select().from(schema.contacts).where(eq(schema.contacts.prospectId, pr.id));
  });
  const contacts: {
    id: string;
    channel: ContactChannel;
    status: VerificationStatus;
    isRole: boolean;
  }[] = [];
  for (const ct of verified) {
    let value: string;
    try {
      value = decryptSecret(
        ct.valueEncrypted as EncryptedSecret,
        { orgId, purpose: `contact:${ct.channel}` },
        deps.keyring,
      );
    } catch {
      continue;
    }
    if (ct.channel === 'email') {
      const r = await verifyEmail(value, deps.verify);
      contacts.push({ id: ct.id, channel: 'email', status: r.status, isRole: r.isRoleAddress });
    } else if (ct.channel === 'phone') {
      const r = verifyPhone(value, pr.countryCode);
      contacts.push({
        id: ct.id,
        channel: 'phone',
        status: r.valid ? 'valid' : 'invalid',
        isRole: false,
      });
    }
  }

  // 3. Garde-fou juridique (déterministe) AVANT toute proposition de canal
  const audience = legalAudience(playbook, pr.kind);
  const candidates = new Set<ContactChannel>();
  for (const ct of contacts)
    if (ct.status !== 'invalid' && ct.status !== 'disposable') candidates.add(ct.channel);
  if (site?.reachable) candidates.add('website_form');
  if (attrs.publicSignalOnly || (site?.socialLinks.length ?? 0) > 0) candidates.add('social_page');
  const wanted = new Set<ContactChannel>([...playbook.channels, ...spec.channels]);
  const decisions = allowedChannels(
    { recipientCountry: pr.countryCode, senderCountry: org.countryCode, audience },
    [...candidates].filter((ch) => wanted.has(ch)),
  );

  // 4. Notation hybride
  const signals = (
    (attrs.signals as { key: SignalKey; observedAt?: string | null }[] | undefined) ?? []
  ).map((s) => ({ key: s.key, observedAt: s.observedAt ?? undefined }));
  for (const s of site?.signals ?? []) signals.push({ key: s.key, observedAt: s.observedAt });
  const evidenceCount = await withTenant(deps.db, { orgId }, async (tx) => {
    const [r] = await tx
      .select({ n: count() })
      .from(schema.evidence)
      .where(eq(schema.evidence.prospectId, pr.id));
    return r?.n ?? 0;
  });
  const allowedSet = new Set(decisions.map((d) => d.channel));
  const scoringInput: ScoringInput = {
    spec,
    now: deps.now(),
    prospect: {
      kind: pr.kind,
      displayName: pr.displayName,
      countryCode: pr.countryCode,
      city: pr.city,
      category: (attrs.category as string | null) ?? ai?.facts.category ?? null,
      description:
        ai?.facts.summary ?? site?.description ?? (attrs.snippet as string | null) ?? null,
      signals,
      contacts: [
        ...contacts
          .filter((ct) => allowedSet.has(ct.channel))
          .map((ct) => ({
            channel: ct.channel,
            status: ct.channel === 'phone' ? ('valid_phone' as const) : ct.status,
          })),
        ...decisions
          .filter((d) => d.decision.outcome === 'manual_only')
          .map((d) => ({ channel: d.channel, status: 'manual' as const })),
      ],
      evidenceCount,
      websiteReachable: site?.reachable,
    },
  };
  const scoringAi = (await costMode()) === 'normal';
  const scored = await scoreProspect(scoringInput, deps.llm, { allowAi: scoringAi, signal }).catch(
    async (e: unknown) => {
      keepCost('scoring')(e);
      return scoreProspect(scoringInput, deps.llm, { allowAi: false });
    },
  );

  // 5. Livraison (débit) puis rédaction
  // Sans aucune coordonnée vérifiée montrable, un prospect porté par un email « non vérifié » ou
  // « catch-all » n'est débité qu'au tarif réduit.
  const amountMc = deliveryAmountMc(
    c.quality as DeliveryQuality,
    contacts.filter((ct) => allowedSet.has(ct.channel)),
  );
  const quality = c.quality as DeliveryQuality;
  let outcome:
    | 'delivered'
    | 'low_score'
    | 'no_allowed_channel'
    | 'excluded'
    | 'budget_exhausted'
    | 'quota_reached' = 'delivered';
  if (resumed)
    outcome = 'delivered'; // déjà débité : la livraison est menée à son terme
  else if (scored.result.disqualified) outcome = 'excluded';
  else if (decisions.length === 0) outcome = 'no_allowed_channel';
  else if (scored.result.score < playbook.rules.minScore) outcome = 'low_score';

  let draft: Draft | null = null;
  let channelDecision: ComplianceDecision | null = null;
  if (outcome === 'delivered') {
    outcome = await withTenant(deps.db, { orgId }, async (tx) => {
      // Reprise : déjà livré par une tentative précédente → ni nouveau débit ni double comptage
      // (revue étape 2, constat 15).
      const [already] = await tx
        .select({ at: schema.prospects.deliveredAt, status: schema.prospects.status })
        .from(schema.prospects)
        .where(eq(schema.prospects.id, pr.id))
        .for('update');
      // Opposition saisie pendant le traitement : ni livraison ni débit (audit M2).
      if (!already || already.status === 'suppressed') return 'excluded' as const;
      if (already.at) return 'delivered' as const;
      const [fresh] = await tx
        .select({ delivered: schema.campaigns.deliveredCount })
        .from(schema.campaigns)
        .where(eq(schema.campaigns.id, c.id));
      if ((fresh?.delivered ?? 0) >= c.maxProspects) return 'quota_reached' as const;
      if (deps.mode === 'saas') {
        await lockOrgQuotas(tx, orgId); // plafond journalier atomique (constat 14)
        const dayStart = new Date(
          Date.UTC(deps.now().getUTCFullYear(), deps.now().getUTCMonth(), deps.now().getUTCDate()),
        );
        const [today] = await tx
          .select({ n: count() })
          .from(schema.prospects)
          .where(gte(schema.prospects.deliveredAt, dayStart));
        if ((today?.n ?? 0) >= loaded.plan.plan.dailyProspectCap) return 'quota_reached' as const;
        const r = await consumeCredits(tx, {
          orgId,
          campaignId: c.id,
          prospectId: pr.id,
          amountMc,
          key: `deliver:${c.id}:${pr.id}`,
        });
        if (r === 'budget_exhausted' || r === 'campaign_closed') return 'budget_exhausted' as const;
      }
      await tx
        .update(schema.campaigns)
        .set({ deliveredCount: sql`${schema.campaigns.deliveredCount} + 1` })
        .where(eq(schema.campaigns.id, c.id));
      await tx
        .update(schema.prospects)
        .set({ deliveredAt: deps.now() })
        .where(eq(schema.prospects.id, pr.id));
      return 'delivered' as const;
    });
  }
  const best = CHANNEL_PRIORITY.map((ch) => decisions.find((d) => d.channel === ch)).find(Boolean);
  if (outcome === 'delivered' && best) {
    channelDecision = best.decision;
    const input = {
      channel: best.channel,
      language: spec.language,
      quality,
      decision: best.decision,
      sender: {
        name: org.name,
        offer: loaded.mission ? '' : c.promptText.slice(0, 600),
        linkDomains: org.websiteDomain ? [org.websiteDomain] : [],
      },
      prospect: {
        displayName: pr.displayName,
        category: scoringInput.prospect.category,
        city: pr.city,
        description: scoringInput.prospect.description,
        signals: signals.map((s) => s.key),
      },
      reasons: scored.result.reasons.map((r) => r.finding),
    };
    // Une erreur d'IA ne prive jamais d'un prospect payé : repli sur le modèle de message.
    // Au-delà de la borne de coût : message modèle (aucun appel IA), le prospect reste livré.
    const draftLlm =
      (await costMode()) === 'free_only' ? { ...deps.llm, available: false } : deps.llm;
    draft = await draftMessage(input, draftLlm, signal).catch((e: unknown) => {
      keepCost('drafting')(e);
      return draftMessage(input, { ...deps.llm, available: false });
    });
  }

  await withTenant(deps.db, { orgId }, async (tx) => {
    // Statut relu sous verrou : une opposition n'est JAMAIS écrasée (audit M2).
    const [current] = await tx
      .select({ status: schema.prospects.status })
      .from(schema.prospects)
      .where(eq(schema.prospects.id, pr.id))
      .for('update');
    if (!current) return; // effacé pendant le traitement
    if (current.status === 'suppressed') {
      await tx.delete(schema.contacts).where(eq(schema.contacts.prospectId, pr.id));
      await recordLlm(tx, orgId, c.id, 'scoring', scored.usage, deps.llm.provider);
      await emit(tx, orgId, c.id, 'prospect.updated', {
        prospectId: pr.id,
        status: 'rejected',
        score: null,
        reason: 'excluded',
      });
      return;
    }
    for (const ct of contacts)
      await tx
        .update(schema.contacts)
        .set({ verificationStatus: ct.status, verifiedAt: deps.now(), isRoleAddress: ct.isRole })
        .where(eq(schema.contacts.id, ct.id));
    await recordLlm(tx, orgId, c.id, 'scoring', scored.usage, deps.llm.provider);
    for (const f of failedAi)
      await recordLlm(tx, orgId, c.id, `${f.agent}:failed`, f.usage, deps.llm.provider);
    const delivered = outcome === 'delivered';
    await tx
      .update(schema.prospects)
      .set({
        status: delivered ? 'drafted' : 'rejected',
        rejectionReason: delivered ? null : outcome,
        score: scored.result.score,
        scoreReasons: scored.result.reasons,
        channelDecisions: decisions.map((d) => ({
          channel: d.channel,
          outcome: d.decision.outcome,
          conditions: d.decision.conditions,
          ruleIds: d.decision.ruleIds,
          rulesetVersions: d.decision.rulesetVersions,
          reasons: d.decision.reasons,
          warnings: d.decision.warnings,
        })),
        attributes: {
          ...attrs,
          ...(ai ? { siteFacts: ai.facts } : {}),
          ...(site
            ? {
                siteTitle: site.title ?? null,
                siteDescription: site.description ?? null,
                https: site.https,
              }
            : {}),
        },
        updatedAt: deps.now(),
      })
      .where(eq(schema.prospects.id, pr.id));
    if (!delivered) {
      await tx
        .update(schema.campaigns)
        .set({ rejectedCount: sql`${schema.campaigns.rejectedCount} + 1` })
        .where(eq(schema.campaigns.id, c.id));
      // Minimisation (constat 20) : un prospect écarté ne garde aucune coordonnée (les preuves
      // liées aux contacts suivent par cascade) ; seuls nom, source et raison restent.
      await tx.delete(schema.contacts).where(eq(schema.contacts.prospectId, pr.id));
    }
    // Coordonnée retirée (opposition) pendant la rédaction : aucun brouillon pour ce canal.
    if (
      channelDecision &&
      (channelDecision.channel === 'email' || channelDecision.channel === 'phone')
    ) {
      const [still] = await tx
        .select({ id: schema.contacts.id })
        .from(schema.contacts)
        .where(
          and(
            eq(schema.contacts.prospectId, pr.id),
            eq(schema.contacts.channel, channelDecision.channel),
          ),
        )
        .limit(1);
      if (!still) draft = null;
    }
    const [existingMsg] =
      draft && channelDecision
        ? await tx
            .select({ id: schema.messages.id })
            .from(schema.messages)
            .where(and(eq(schema.messages.prospectId, pr.id), eq(schema.messages.campaignId, c.id)))
        : [];
    if (draft && channelDecision && !existingMsg) {
      const [m] = await tx
        .insert(schema.messages)
        .values({
          organizationId: orgId,
          prospectId: pr.id,
          campaignId: c.id,
          channel: channelDecision.channel,
          language: spec.language,
          subject: draft.subject,
          body: draft.body,
          footer: draft.footer,
          quality,
          generatedBy: draft.generatedBy,
          model: draft.usage?.model,
          complianceDecision: channelDecision,
        })
        .returning({ id: schema.messages.id });
      await recordLlm(tx, orgId, c.id, 'drafting', draft.usage, deps.llm.provider);
      await emit(tx, orgId, c.id, 'message.drafted', { prospectId: pr.id, messageId: m!.id });
      await emitEvent(tx, orgId, 'message.drafted', { prospectId: pr.id, messageId: m!.id });
    }
    if (delivered) {
      // Retenu : déclenche les automatisations internes (assigner, tâche, étape, notifier).
      await emitEvent(tx, orgId, 'prospect.found', {
        prospectId: pr.id,
        score: scored.result.score,
        signals: signals.map((x) => x.key),
      });
      // Validation humaine : annoncé à l'extérieur après approbation seulement (revue B3).
      if (!loaded.mission?.validate)
        await emitEvent(tx, orgId, 'prospect.delivered', { prospectId: pr.id });
      if (signals.length) await emitEvent(tx, orgId, 'signal.detected', { prospectId: pr.id });
    }
    await emit(tx, orgId, c.id, 'prospect.updated', {
      prospectId: pr.id,
      status: delivered ? 'drafted' : 'rejected',
      score: scored.result.score,
      reason: delivered ? null : outcome,
    });
  });
  return { outcome, score: scored.result.score };
}
