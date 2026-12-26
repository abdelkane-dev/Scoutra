import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { mockLlmClient } from '@scoutra/ai';
import { PLANS } from '@scoutra/billing';
import { CircuitBreaker, type HttpClient } from '@scoutra/connectors';
import { createKeyring } from '@scoutra/crypto';
import { eq, getCreditBalance, grantCredits, schema, withTenant } from '@scoutra/db';
import {
  cancelCampaign,
  createBoss,
  launchCampaign,
  startInterpretation,
  type Boss,
} from '@scoutra/queue';
import { registerCampaignWorkers, type CampaignDeps } from '../src/campaign';
import { handleProcess } from '../src/campaign/process';
import { handles, seedOrgAndOwner } from '../../../packages/db/test/helpers';

const info = inject('db');
let draftCalls = 0;
/** Action injectée pendant la notation (simule une opposition saisie en cours de traitement). */
let duringScoring: (() => Promise<unknown>) | undefined;
let deps: CampaignDeps;
const fx = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../packages/connectors/test/fixtures/${name}`, import.meta.url)),
    'utf8',
  );

/** Réponses enregistrées (synthétiques) : aucun appel réseau réel. */
const http: HttpClient = {
  async request(url) {
    const routes: [RegExp, number, string][] = [
      [/recherche-entreprises/, 200, fx('recherche-entreprises.json')],
      [/overpass/, 200, fx('overpass.json')],
      [/crt\.sh/, 200, '[]'],
      [/lebaobab\.example\.sn\/robots\.txt/, 404, ''],
      [
        /lebaobab\.example\.sn\/$/,
        200,
        fx('site-home.html').replaceAll('batir.example.sn', 'lebaobab.example.sn'),
      ],
      [/./, 404, ''],
    ];
    const r = routes.find(([re]) => re.test(url))!;
    return { status: r[1], text: () => r[2], json: <T>() => JSON.parse(r[2]) as T };
  },
  internal() {
    return Promise.reject(new Error('aucun service interne en test'));
  },
};

async function waitFor<T>(
  fn: () => Promise<T | null | undefined | false>,
  timeoutMs = 45_000,
): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('délai dépassé');
    await new Promise((r) => setTimeout(r, 250));
  }
}

describe.skipIf(!info.available)(
  'orchestration d’une campagne (pg-boss + RLS, modèle simulé)',
  () => {
    let h: ReturnType<typeof handles>;
    let boss: Boss;
    let A: { orgId: string; userId: string };
    let B: { orgId: string; userId: string };
    const llm = mockLlmClient(
      (req) => {
        if (req.agent === 'interpreter')
          return {
            model: 'b2b',
            kinds: ['company'],
            summary: 'Restaurants à Dakar',
            language: 'fr',
            countries: ['SN'],
            regions: ['Dakar'],
            keywords: ['restaurant'],
            sectors: ['i_hospitality'],
            roles: [],
            companySizeMin: null,
            companySizeMax: null,
            signals: [],
            exclusions: [],
            channels: ['email', 'phone'],
            clarifyingQuestions: [],
            confidence: 0.9,
          };
        if (req.agent === 'enrichment')
          return {
            summary: 'Restaurant à Dakar',
            category: 'restaurant',
            services: [],
            languages: ['fr'],
            sizeHint: 'small',
            audience: 'consumers',
          };
        if (req.agent === 'scoring') return { adjustment: 5, reason: 'activité correspondante' };
        // Constat 11 : la première rédaction renvoie une sortie invalide (appel facturé).
        if (req.agent === 'drafting' && draftCalls++ === 0) return { body: '' };
        return {
          subject: 'Proposition pour votre restaurant',
          body: 'Bonjour, nous accompagnons les restaurants de Dakar pour leurs fournitures.',
          hooks: [],
        };
      },
      { costMicroUsd: 50 },
    );

    const slow: typeof llm = {
      ...llm,
      generate: async (...args: Parameters<typeof llm.generate>) => {
        await duringScoring?.();
        return llm.generate(...args);
      },
    } as typeof llm;

    async function newCampaign(org: { orgId: string; userId: string }, maxProspects = 5) {
      const [c] = await withTenant(h.app.db, org, (tx) =>
        tx
          .insert(schema.campaigns)
          .values({
            organizationId: org.orgId,
            createdBy: org.userId,
            name: 'Test',
            promptText: 'Restaurants à Dakar au Sénégal',
            prospectingModel: 'b2b',
            status: 'interpreting',
            maxProspects,
          })
          .returning(),
      );
      return c!.id;
    }
    const campaign = (org: { orgId: string }, id: string) =>
      withTenant(
        h.app.db,
        org,
        async (tx) =>
          (await tx.select().from(schema.campaigns).where(eq(schema.campaigns.id, id)))[0]!,
      );

    beforeAll(async () => {
      h = handles(info);
      A = await seedOrgAndOwner(h.auth, 'camp-a', 'SN');
      B = await seedOrgAndOwner(h.auth, 'camp-b', 'SN');
      boss = createBoss(info.appUrl);
      boss.on('error', () => undefined);
      await boss.start();
      deps = {
        db: h.app.db,
        boss,
        llm,
        http,
        config: {},
        searchProviders: ['searxng'],
        mode: 'saas',
        breaker: new CircuitBreaker(),
        limiter: () => true,
        keyring: createKeyring(1, { 1: randomBytes(32).toString('base64') }),
        hashKey: randomBytes(32),
        platformKey: () => undefined,
        verify: { resolveMx: async (d) => (d.endsWith('example.sn') ? ['mx.' + d] : []) },
        now: () => new Date(),
      };
      await registerCampaignWorkers(deps);
      // A : première organisation de son propriétaire → éligible à l'essai.
      await h.auth.db
        .update(schema.organizations)
        .set({ trialEligible: true })
        .where(eq(schema.organizations.id, A.orgId));
      await withTenant(h.app.db, A, (tx) =>
        grantCredits(tx, {
          orgId: A.orgId,
          origin: 'trial',
          amountMc: 50_000,
          expiresAt: new Date(Date.now() + 864e5),
          ref: 'trial:test',
        }),
      );
    });
    afterAll(async () => {
      await boss.stop({ graceful: false });
      await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
    });

    it('interprétation → estimation → lancement → recherche → livraison → clôture et remboursement', async () => {
      const id = await newCampaign(A);
      await startInterpretation(boss, h.app.db, { ...A, campaignId: id, locale: 'fr' });
      const ready = await waitFor(async () => {
        const c = await campaign(A, id);
        return c.status === 'awaiting_confirmation' ? c : null;
      });
      expect(ready.estimate).toMatchObject({ credits: { low: 3, high: 5 } });
      expect(ready.degraded).toBe(true); // aucune clé : sources gratuites seulement

      await withTenant(h.app.db, A, (tx) =>
        tx.insert(schema.automations).values({
          organizationId: A.orgId,
          name: 'Livré',
          trigger: 'delivered',
          action: 'create_task',
          actionArg: 'Premier contact',
        }),
      );
      // Constat 5 : le quota de la formule est revérifié au lancement.
      await withTenant(h.app.db, A, (tx) =>
        tx.update(schema.campaigns).set({ maxProspects: 9999 }).where(eq(schema.campaigns.id, id)),
      );
      await expect(
        launchCampaign(boss, h.app.db, {
          ...A,
          campaignId: id,
          mode: 'saas',
          plan: PLANS.research,
        }),
      ).rejects.toMatchObject({ code: 'quota_exceeded' });
      await withTenant(h.app.db, A, (tx) =>
        tx.update(schema.campaigns).set({ maxProspects: 5 }).where(eq(schema.campaigns.id, id)),
      );
      const { reservedMc } = await launchCampaign(boss, h.app.db, {
        ...A,
        campaignId: id,
        mode: 'saas',
        plan: PLANS.research,
      });
      expect(reservedMc).toBe(5000);
      const done = await waitFor(async () => {
        const c = await campaign(A, id);
        return c.status === 'completed' ? c : null;
      });
      expect(done.deliveredCount).toBeGreaterThan(0);
      expect(done.consumedMc).toBe(done.deliveredCount * 1000);

      await withTenant(h.app.db, A, async (tx) => {
        // 50 crédits octroyés + essai de 100 crédits (une seule fois, sans abonnement)
        expect(await getCreditBalance(tx, A.orgId)).toBe(150_000 - done.consumedMc);
        const ledger = await tx.select().from(schema.creditLedger);
        expect(ledger.map((l) => l.reason).sort()).toEqual(
          expect.arrayContaining(['reserve', 'adjustment']),
        );
        const prospects = await tx
          .select()
          .from(schema.prospects)
          .where(eq(schema.prospects.campaignId, id));
        const delivered = prospects.filter((p) => p.deliveredAt);
        expect(delivered.length).toBe(done.deliveredCount);
        expect(delivered[0]!.scoreReasons).not.toEqual([]);
        const msgs = await tx.select().from(schema.messages);
        expect(msgs.length).toBe(done.deliveredCount);
        expect(msgs[0]!.footer).toContain('STOP');
        // Constat 20 : aucun contact conservé pour un prospect écarté.
        const rejectedIds = prospects.filter((p) => !p.deliveredAt).map((p) => p.id);
        const kept = await tx.select({ p: schema.contacts.prospectId }).from(schema.contacts);
        expect(kept.filter((k) => rejectedIds.includes(k.p))).toHaveLength(0);
        const contacts = await tx.select().from(schema.contacts);
        expect(JSON.stringify(contacts)).not.toContain('@lebaobab');
        expect((await tx.select().from(schema.evidence)).length).toBeGreaterThan(0);
        expect(
          (await tx.select().from(schema.usageEvents)).some((u) =>
            u.source.startsWith('drafting:failed'),
          ),
        ).toBe(true);
        expect((await tx.select().from(schema.usageEvents)).some((u) => u.kind === 'llm')).toBe(
          true,
        );
        const events = await tx
          .select()
          .from(schema.campaignEvents)
          .where(eq(schema.campaignEvents.campaignId, id));
        expect(events.map((e) => e.type)).toEqual(
          expect.arrayContaining([
            'campaign.target_ready',
            'prospect.created',
            'message.drafted',
            'campaign.status',
          ]),
        );
      });
      // Automatisation « prospect livré » → une tâche par prospect livré.
      const autoTasks = await withTenant(h.app.db, A, (tx) => tx.select().from(schema.tasks));
      expect(autoTasks.filter((t) => t.source === 'automation')).toHaveLength(done.deliveredCount);
      // Constat 15 : une reprise d'un prospect déjà livré ne débite ni ne compte deux fois.
      const [one] = await withTenant(h.app.db, A, (tx) =>
        tx.select().from(schema.prospects).where(eq(schema.prospects.campaignId, id)),
      ).then((rows) => rows.filter((r) => r.deliveredAt));
      await withTenant(h.app.db, A, async (tx) => {
        await tx
          .update(schema.prospects)
          .set({ status: 'found' })
          .where(eq(schema.prospects.id, one!.id));
        await tx
          .update(schema.campaigns)
          .set({ status: 'running' })
          .where(eq(schema.campaigns.id, id));
      });
      await handleProcess(deps, {
        organizationId: A.orgId,
        trackingId: id,
        campaignId: id,
        prospectId: one!.id,
      });
      const again = await campaign(A, id);
      expect(again.deliveredCount).toBe(done.deliveredCount);
      expect(again.consumedMc).toBe(done.consumedMc);
      await withTenant(h.app.db, A, async (tx) => {
        expect((await tx.select().from(schema.messages)).length).toBe(done.deliveredCount);
        const [p1] = await tx
          .select()
          .from(schema.prospects)
          .where(eq(schema.prospects.id, one!.id));
        expect(p1?.deliveredAt).not.toBeNull();
        expect(p1?.rejectionReason).toBeNull();
        await tx
          .update(schema.campaigns)
          .set({ status: 'completed' })
          .where(eq(schema.campaigns.id, id));
      });
      // Isolation : B ne voit rien de A
      await withTenant(h.app.db, B, async (tx) => {
        expect(await tx.select().from(schema.prospects)).toHaveLength(0);
        expect(await tx.select().from(schema.campaignEvents)).toHaveLength(0);
      });
    });

    it('sans crédits : lancement refusé (402) ; annulation : remboursement intégral', async () => {
      const idB = await newCampaign(B);
      await startInterpretation(boss, h.app.db, { ...B, campaignId: idB, locale: 'fr' });
      await waitFor(async () => (await campaign(B, idB)).status === 'awaiting_confirmation');
      // B a un abonnement (donc pas d'essai) mais aucun crédit.
      await withTenant(h.app.db, B, (tx) =>
        tx.insert(schema.subscriptions).values({
          organizationId: B.orgId,
          plan: 'research',
          status: 'active',
          periodStart: new Date(),
          periodEnd: new Date(Date.now() + 30 * 864e5),
          provider: 'test',
        }),
      );
      await expect(
        launchCampaign(boss, h.app.db, {
          ...B,
          campaignId: idB,
          mode: 'saas',
          plan: PLANS.research,
        }),
      ).rejects.toMatchObject({ code: 'insufficient_credits' });

      const id = await newCampaign(A, 3);
      await startInterpretation(boss, h.app.db, { ...A, campaignId: id, locale: 'fr' });
      await waitFor(async () => (await campaign(A, id)).status === 'awaiting_confirmation');
      const before = await withTenant(h.app.db, A, (tx) => getCreditBalance(tx, A.orgId));
      await launchCampaign(boss, h.app.db, {
        ...A,
        campaignId: id,
        mode: 'saas',
        plan: PLANS.research,
      });
      await cancelCampaign(boss, h.app.db, { ...A, campaignId: id });
      const c = await waitFor(async () => {
        const x = await campaign(A, id);
        return x.status === 'cancelled' ? x : null;
      });
      const after = await withTenant(h.app.db, A, (tx) => getCreditBalance(tx, A.orgId));
      expect(after).toBe(before - c.consumedMc);
    });

    it('revue point 3 : opposition par domaine appliquée au domaine de chaque email collecté', async () => {
      const { insertContact } = await import('../src/campaign/search');
      const { addSuppression } = await import('@scoutra/crm');
      const [pr] = await withTenant(h.app.db, A, (tx) =>
        tx
          .insert(schema.prospects)
          .values({
            organizationId: A.orgId,
            kind: 'company',
            prospectingModel: 'b2b',
            displayName: 'Opposée SARL',
            countryCode: 'SN',
            dedupeKey: `opp-${A.orgId}`,
          })
          .returning({ id: schema.prospects.id }),
      );
      await withTenant(h.app.db, A, (tx) =>
        addSuppression(
          tx,
          { orgId: A.orgId, userId: A.userId, hashKey: deps.hashKey, canManageDomains: true },
          { kind: 'domain', value: 'https://www.Oppose.example/', reason: 'opt_out' },
        ),
      );
      const src = { code: 't', legalBasis: 'legitimate_interest', country: 'SN' };
      const put = (value: string) =>
        withTenant(h.app.db, A, (tx) =>
          insertContact(deps, tx, {
            orgId: A.orgId,
            prospectId: pr!.id,
            channel: 'email',
            value,
            source: src,
          }),
        );
      expect(await put('Contact@OPPOSE.example')).toBeNull();
      expect(await put('x@mail.oppose.example')).toBeNull();
      expect(await put('x@autre.example')).not.toBeNull();
    });

    async function runningProspect(deliveredAt: Date | null, name: string) {
      const id = await newCampaign(A, 50);
      return withTenant(h.app.db, A, async (tx) => {
        await tx
          .update(schema.campaigns)
          .set({ status: 'running', reservedMc: 10_000, consumedMc: deliveredAt ? 1000 : 0 })
          .where(eq(schema.campaigns.id, id));
        await tx.insert(schema.targetProfiles).values({
          organizationId: A.orgId,
          campaignId: id,
          version: 1,
          spec: {
            model: 'b2b',
            kinds: ['company'],
            summary: 'Restaurants',
            language: 'fr',
            countries: ['SN'],
            regions: [],
            keywords: ['restaurant'],
            sectors: [],
            roles: [],
            signals: [],
            exclusions: [],
            channels: ['email'],
          },
          prospectKinds: ['company'],
          countries: ['SN'],
        });
        const [p] = await tx
          .insert(schema.prospects)
          .values({
            organizationId: A.orgId,
            campaignId: id,
            kind: 'company',
            prospectingModel: 'b2b',
            displayName: name,
            countryCode: 'SN',
            websiteDomain: 'lebaobab.example.sn',
            dedupeKey: `audit-${name}-${A.orgId}`,
            deliveredAt,
          })
          .returning({ id: schema.prospects.id });
        return { campaignId: id, prospectId: p!.id };
      });
    }
    const prospectRow = async (id: string) =>
      (
        await withTenant(h.app.db, A, (tx) =>
          tx.select().from(schema.prospects).where(eq(schema.prospects.id, id)),
        )
      )[0]!;
    const run = (r: { campaignId: string; prospectId: string }, d = deps) =>
      handleProcess(d, { organizationId: A.orgId, trackingId: r.campaignId, ...r });

    it('audit M1 : reprise après une panne entre le débit et la fin du traitement', async () => {
      const r = await runningProspect(new Date(), 'Repris');
      const before = await withTenant(h.app.db, A, (tx) => getCreditBalance(tx, A.orgId));
      await run(r);
      const p = await prospectRow(r.prospectId);
      expect(p.status).toBe('drafted');
      expect(p.score).not.toBeNull();
      expect(await withTenant(h.app.db, A, (tx) => getCreditBalance(tx, A.orgId))).toBe(before);
    });

    it('audit M2 : une opposition saisie pendant le traitement n’est jamais écrasée', async () => {
      const r = await runningProspect(null, 'Opposé pendant');
      duringScoring = () =>
        withTenant(h.app.db, A, (tx) =>
          tx
            .update(schema.prospects)
            .set({ status: 'suppressed', rejectionReason: 'opposition' })
            .where(eq(schema.prospects.id, r.prospectId)),
        );
      await run(r, { ...deps, llm: slow });
      duringScoring = undefined;
      const p = await prospectRow(r.prospectId);
      expect(p).toMatchObject({ status: 'suppressed', rejectionReason: 'opposition' });
      expect(p.deliveredAt).toBeNull();
    });
  },
);
