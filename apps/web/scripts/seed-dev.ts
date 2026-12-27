/**
 * DONNÉES DE DÉMONSTRATION LOCALES — développement uniquement (voir scripts/README.md).
 *
 * Remplit l'organisation active d'un compte existant avec des prospects, campagnes, messages,
 * tâches, étapes de pipeline, signaux et crédits fictifs mais réalistes (international), pour
 * des captures d'écran crédibles. Les noms et chiffres sont inventés et marqués `demo` dans
 * leurs attributs ; rien de cela ne doit exister en production.
 *
 * Usage : `set -a; . ./.env; set +a; pnpm --filter @scoutra/worker exec tsx ../web/scripts/seed-dev.ts <email>`
 * Refus : NODE_ENV=production, ou base hors de localhost.
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, createDb, eq, grantCredits, schema, withTenant } from '@scoutra/db';

const email = process.argv[2];
if (process.env.NODE_ENV === 'production') {
  console.error('[seed-dev] refusé : NODE_ENV=production.');
  process.exit(1);
}
const appUrl = process.env.DATABASE_URL ?? '';
const authUrl = process.env.DATABASE_AUTH_URL ?? '';
if (
  !/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(appUrl) ||
  !/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(authUrl)
) {
  console.error('[seed-dev] refusé : la base doit être locale (localhost).');
  process.exit(1);
}
if (!email) {
  console.error('[seed-dev] usage : seed-dev.ts <email d’un compte existant>');
  process.exit(1);
}

const DAY = 86_400_000;
const now = Date.now();
const ago = (d: number, h = 10) => new Date(now - d * DAY + h * 3_600_000 - 10 * 3_600_000);

const PROSPECTS: [string, string, string, string, number, string][] = [
  // nom, ville, pays, domaine, score, étape
  ['Clinique des Almadies', 'Dakar', 'SN', 'almadies-clinique.example', 94, 'meeting'],
  ['MediDistrib Plateau', 'Abidjan', 'CI', 'medidistrib.example', 91, 'won'],
  ['Cabinet Bellecour Santé', 'Lyon', 'FR', 'bellecour-sante.example', 88, 'replied'],
  ['Bayou Surgical Supply', 'Houston', 'US', 'bayousurgical.example', 86, 'contacted'],
  ['Atlas Médical', 'Casablanca', 'MA', 'atlas-medical.example', 83, 'meeting'],
  ['Lekki Health Partners', 'Lagos', 'NG', 'lekkihealth.example', 82, 'contacted'],
  ['Clínica Alfama', 'Lisbonne', 'PT', 'clinica-alfama.example', 81, 'replied'],
  ['Northside Dental Group', 'Toronto', 'CA', 'northsidedental.example', 80, 'new'],
  ['Kumasi Diagnostics', 'Kumasi', 'GH', 'kumasidiag.example', 79, 'won'],
  ['Praxis am Hafen', 'Hambourg', 'DE', 'praxis-hafen.example', 78, 'contacted'],
  ['Centre Médical Bonapriso', 'Douala', 'CM', 'bonapriso-med.example', 77, 'new'],
  ['Westlands Care', 'Nairobi', 'KE', 'westlandscare.example', 76, 'replied'],
  ['Hospital Vila Madalena', 'São Paulo', 'BR', 'vilamadalena-hosp.example', 75, 'new'],
  ['Thames Physio Clinic', 'Londres', 'GB', 'thamesphysio.example', 74, 'contacted'],
  ['Pharma Ouaga Distribution', 'Ouagadougou', 'BF', 'pharmaouaga.example', 73, 'new'],
  ['Clínica Condesa', 'Mexico', 'MX', 'clinicacondesa.example', 72, 'lost'],
  ['Marina Wellness Center', 'Dubaï', 'AE', 'marinawellness.example', 71, 'new'],
  ['Laboratoire Bamako Santé', 'Bamako', 'ML', 'bamako-labo.example', 70, 'contacted'],
  ['Clinique du Lac', 'Tunis', 'TN', 'cliniquedulac.example', 69, 'new'],
  ['Saint-Laurent Physio', 'Montréal', 'CA', 'stlaurentphysio.example', 68, 'replied'],
  ['Brussels Ortho Center', 'Bruxelles', 'BE', 'bxl-ortho.example', 67, 'new'],
  ['Kigali Heights Clinic', 'Kigali', 'RW', 'kigaliheights.example', 66, 'contacted'],
  ['Clínica Retiro', 'Madrid', 'ES', 'clinicaretiro.example', 65, 'new'],
  ['Austin Family Dental', 'Austin', 'US', 'austinfamilydental.example', 64, 'new'],
  ['Cotonou Medical Supply', 'Cotonou', 'BJ', 'cotonou-medsupply.example', 63, 'contacted'],
  ['Amsterdam Zuid Kliniek', 'Amsterdam', 'NL', 'zuidkliniek.example', 62, 'new'],
];

const CAMPAIGNS: [string, string, string, number][] = [
  [
    'Cliniques et distributeurs médicaux, Afrique de l’Ouest',
    'Cliniques privées et distributeurs de matériel médical à Dakar, Abidjan, Bamako, Cotonou et Ouagadougou, 10 à 200 salariés',
    'b2b',
    12,
  ],
  [
    'Cabinets de santé indépendants, Europe',
    'Cabinets de santé indépendants ouverts depuis moins de trois ans à Lyon, Lisbonne, Hambourg, Bruxelles, Madrid et Amsterdam',
    'b2b',
    8,
  ],
  [
    'Cliniques dentaires, Amérique du Nord',
    'Cliniques dentaires familiales à Houston, Austin, Toronto et Montréal sans prise de rendez-vous en ligne',
    'b2b',
    6,
  ],
];

const TASKS: [string, string, number, number][] = [
  // titre, type, prospect (index), échéance en heures depuis maintenant
  ['Relance 2 par email', 'email', 3, 2],
  ['Confirmer le rendez-vous de jeudi', 'call', 0, 4],
  ['Envoyer le devis', 'email', 4, 6],
  ['Appel de découverte', 'call', 6, 26],
  ['Relance 1 WhatsApp Business', 'whatsapp', 5, 30],
  ['Préparer la démo', 'meeting', 11, 50],
  ['Relance après salon', 'follow_up', 13, -20],
];

async function main() {
  const auth = createDb(authUrl, { max: 1, applicationName: 'scoutra-seed' });
  const app = createDb(appUrl, { max: 2, applicationName: 'scoutra-seed' });
  try {
    const [user] = await auth.db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.email, email!));
    if (!user) throw new Error(`compte introuvable : ${email}`);
    const [member] = await auth.db
      .select({ orgId: schema.members.organizationId })
      .from(schema.members)
      .where(and(eq(schema.members.userId, user.id), eq(schema.members.role, 'owner')));
    if (!member) throw new Error('ce compte ne possède aucune organisation');
    const orgId = member.orgId;
    const userId = user.id;

    await withTenant(app.db, { orgId, userId }, async (tx) => {
      // Étapes du pipeline par défaut (idempotent).
      const stages = ['new', 'contacted', 'replied', 'meeting', 'won', 'lost'];
      const labels: Record<string, [string, string, string]> = {
        new: ['Nouveau', 'New', 'open'],
        contacted: ['Contacté', 'Contacted', 'open'],
        replied: ['A répondu', 'Replied', 'open'],
        meeting: ['Rendez-vous', 'Meeting', 'open'],
        won: ['Validé', 'Won', 'won'],
        lost: ['Perdu', 'Lost', 'lost'],
      };
      await tx
        .insert(schema.pipelineStages)
        .values(
          stages.map((k, i) => ({
            organizationId: orgId,
            key: k,
            labelFr: labels[k]![0],
            labelEn: labels[k]![1],
            kind: labels[k]![2],
            position: i,
          })),
        )
        .onConflictDoNothing();

      // Crédits du mois (démonstration) : 3 000, idempotent par clé.
      await grantCredits(tx, {
        orgId,
        origin: 'adjustment',
        amountMc: 3_000_000,
        expiresAt: new Date(now + 30 * DAY),
        ref: 'seed-dev:credits',
      });

      const campaignIds: string[] = [];
      for (const [i, [name, prompt, model, delivered]] of CAMPAIGNS.entries()) {
        const [c] = await tx
          .insert(schema.campaigns)
          .values({
            organizationId: orgId,
            createdBy: userId,
            name,
            promptText: prompt,
            prospectingModel: model,
            status: 'completed',
            maxProspects: 50,
            creditBudget: 50,
            consumedMc: delivered * 1000,
            candidatesCount: 120 + i * 47,
            duplicatesCount: 9 + i * 3,
            deliveredCount: delivered,
            rejectedCount: 40 + i * 11,
            startedAt: ago(20 - i * 6),
            finishedAt: ago(20 - i * 6, 10.1),
            createdAt: ago(20 - i * 6),
          })
          .returning({ id: schema.campaigns.id });
        campaignIds.push(c!.id);
      }

      const ids: string[] = [];
      for (const [i, [name, city, cc, domain, score, stage]] of PROSPECTS.entries()) {
        const campaignId =
          campaignIds[
            ['SN', 'CI', 'ML', 'BJ', 'BF', 'NG', 'GH', 'CM', 'KE', 'RW', 'MA', 'TN', 'AE'].includes(
              cc,
            )
              ? 0
              : ['US', 'CA', 'MX', 'BR'].includes(cc)
                ? 2
                : 1
          ]!;
        const deliveredDays = 2 + ((i * 5) % 24);
        const [p] = await tx
          .insert(schema.prospects)
          .values({
            organizationId: orgId,
            campaignId,
            kind: 'company',
            prospectingModel: 'b2b',
            displayName: name,
            countryCode: cc,
            city,
            websiteDomain: domain,
            attributes: {
              demo: true,
              size_band: i % 3 === 0 ? '50-200' : '10-49',
              sector: 'health',
            },
            dedupeKey: `seed-dev:${domain}`,
            status: 'drafted',
            ownerUserId: userId,
            score,
            scoreReasons: [
              { criterion: 'sector', points: 30, max: 30, finding: 'Secteur exact : santé privée' },
              {
                criterion: 'decision_maker',
                points: 20,
                max: 22,
                finding: 'Décideur identifié sur le site',
              },
              {
                criterion: 'signal',
                points: Math.max(4, score - 60),
                max: 28,
                finding: 'Signal récent repéré',
              },
              { criterion: 'size', points: 10, max: 14, finding: 'Taille dans la cible' },
            ],
            channelDecisions: [
              { channel: 'email', outcome: 'allow' },
              { channel: 'phone', outcome: cc === 'US' ? 'deny' : 'allow' },
            ],
            sourceCodes: ['osm_overpass', 'website'],
            deliveredAt: ago(deliveredDays),
            stageKey: stage,
            stageChangedAt: ago(Math.max(1, deliveredDays - 2)),
            valueAmount: stage === 'new' ? null : 1500 + ((i * 731) % 9000),
            qualification: ['meeting', 'won', 'replied'].includes(stage)
              ? 'qualified'
              : 'unqualified',
            createdAt: ago(deliveredDays),
          })
          .onConflictDoNothing()
          .returning({ id: schema.prospects.id });
        if (!p) continue;
        ids.push(p.id);

        // Historique : passages d'étape (les rendez-vous alimentent l'analytique).
        const path = ['contacted', 'replied', 'meeting', 'won'];
        const reached = stage === 'lost' ? ['contacted'] : path.slice(0, path.indexOf(stage) + 1);
        for (const [j, to] of reached.entries())
          await tx.insert(schema.prospectActivities).values({
            organizationId: orgId,
            prospectId: p.id,
            actorUserId: userId,
            type: 'stage_changed',
            payload: { from: j === 0 ? 'new' : reached[j - 1], to },
            createdAt: ago(Math.max(0, deliveredDays - 1 - j * 2)),
          });

        // Messages : brouillon pour les nouveaux, envoyés (et parfois réponses) pour les autres.
        const sent = stage !== 'new';
        const replied = ['replied', 'meeting', 'won'].includes(stage);
        await tx.insert(schema.messages).values({
          organizationId: orgId,
          prospectId: p.id,
          campaignId,
          channel: 'email',
          language: ['US', 'CA', 'GB', 'NG', 'GH', 'KE', 'RW', 'AE'].includes(cc) ? 'en' : 'fr',
          subject: `Votre approvisionnement en matériel médical, ${name}`,
          body: `Bonjour,\n\nJ’ai vu que ${name} développe son activité à ${city}. Nous aidons des établissements comme le vôtre à sécuriser leur approvisionnement en matériel médical, avec des délais garantis.\n\nAuriez-vous 15 minutes cette semaine pour en parler ?`,
          generatedBy: 'ai',
          status: replied ? 'replied' : sent ? 'sent_manually' : 'draft',
          sentAt: sent ? ago(Math.max(0, deliveredDays - 1)) : null,
          repliedAt: replied ? ago(Math.max(0, deliveredDays - 3)) : null,
          complianceDecision: { outcome: 'allow', demo: true },
          createdBy: userId,
          createdAt: ago(deliveredDays),
        });

        // Signaux (preuves datées) pour une partie des prospects.
        if (i % 3 === 0)
          await tx.insert(schema.evidence).values({
            organizationId: orgId,
            prospectId: p.id,
            fieldPath: `signals.${['new_location', 'hiring', 'public_tender', 'funding'][i % 4]}`,
            sourceCode: 'website',
            sourceUrl: `https://${domain}/`,
            collectedAt: ago(i % 9),
            legalBasis: 'public_professional',
            countryCode: cc,
            snippet: [
              'Nouvel établissement ouvert ce mois-ci',
              'Recrute un responsable des achats',
              'Appel d’offres public pour du matériel d’imagerie',
              'Levée de fonds annoncée pour une extension',
            ][i % 4],
          });
      }

      for (const [title, kind, pi, h] of TASKS) {
        const prospectId = ids[pi];
        if (!prospectId) continue;
        await tx.insert(schema.tasks).values({
          organizationId: orgId,
          prospectId,
          assigneeUserId: userId,
          title,
          kind,
          dueAt: new Date(now + h * 3_600_000),
          createdBy: userId,
        });
      }
      // Une séquence et deux règles « quand → alors » (démonstration).
      await tx.insert(schema.sequences).values({
        organizationId: orgId,
        name: 'Premier contact, cliniques privées',
        steps: [
          { day: 0, channel: 'email', kind: 'draft', title: 'Premier message personnalisé' },
          { day: 3, channel: 'phone', kind: 'task', title: 'Appel de qualification' },
          { day: 7, channel: 'whatsapp', kind: 'task', title: 'Relance WhatsApp Business' },
          { day: 14, channel: 'email', kind: 'draft', title: 'Dernière relance avec étude de cas' },
        ],
        createdBy: userId,
      });
      await tx.insert(schema.automations).values([
        {
          organizationId: orgId,
          name: 'Relancer les réponses',
          trigger: 'replied',
          action: 'create_task',
          actionArg: 'Rappeler sous 24 heures',
          runs: 8,
          lastRunAt: ago(1),
          createdBy: userId,
        },
        {
          organizationId: orgId,
          name: 'Prospects chauds',
          trigger: 'score_above',
          triggerArg: '85',
          action: 'move_stage',
          actionArg: 'contacted',
          runs: 5,
          lastRunAt: ago(3),
          createdBy: userId,
        },
      ]);
      // Développeurs (démo) : une clé inutilisable (secret aléatoire jeté), un webhook vers un
      // domaine réservé `.example` (jamais joignable) et son journal, et l'usage du mois.
      const [token] = await tx
        .insert(schema.apiTokens)
        .values({
          organizationId: orgId,
          name: 'n8n production (démo)',
          prefix: 'sk_live_demo',
          tokenHash: createHash('sha256').update(randomBytes(32)).digest('hex'),
          scopes: ['index:read', 'prospects:read', 'webhooks:manage', 'usage:read'],
          createdBy: userId,
          ratePerMinute: 120,
          lastUsedAt: ago(0, 9),
          createdAt: ago(12),
        })
        .returning({ id: schema.apiTokens.id });
      const day = (d: number) => ago(d).toISOString().slice(0, 10);
      await tx.insert(schema.apiUsage).values(
        (
          [
            ['index/search', 1, 412, 3, 41_200],
            ['index/search', 2, 380, 1, 38_000],
            ['companies/enrich', 1, 96, 0, 54_000],
            ['prospects', 1, 240, 0, 0],
            ['usage', 1, 30, 0, 0],
          ] as const
        ).map(([endpoint, d, requests, errors, creditsMc]) => ({
          organizationId: orgId,
          tokenId: token!.id,
          day: day(d),
          endpoint,
          requests,
          errors,
          creditsMc,
        })),
      );
      const [hook] = await tx
        .insert(schema.webhooks)
        .values({
          organizationId: orgId,
          url: 'https://hooks.example/scoutra/prospects',
          description: 'Nouveaux prospects vers Slack (démo)',
          events: ['prospect.delivered', 'mission.run_completed'],
          secret: { demo: true },
          createdBy: userId,
          createdAt: ago(10),
        })
        .returning({ id: schema.webhooks.id });
      await tx.insert(schema.webhookDeliveries).values(
        (
          [
            ['prospect.delivered', 'delivered', 200, 1, 142, 0],
            ['prospect.delivered', 'delivered', 200, 1, 118, 1],
            ['mission.run_completed', 'delivered', 204, 2, 260, 1],
            ['prospect.delivered', 'failed', 502, 7, 3_010, 3],
          ] as const
        ).map(([event, state, status, attempts, durationMs, d]) => ({
          organizationId: orgId,
          webhookId: hook!.id,
          event,
          state,
          status,
          attempts,
          durationMs,
          createdAt: ago(d, 8),
          deliveredAt: state === 'delivered' ? ago(d, 8) : null,
        })),
      );
      // Hub d'intégrations : connexions FICTIVES (identifiants inutilisables, aucun appel réel).
      const demoConnections = [
        ['hubspot', 'connected', { autoPush: true, syncActivity: true }],
        ['slack', 'connected', { events: ['prospect.delivered', 'meeting.booked'] }],
        ['calcom', 'connected', {}],
        ['pipedrive', 'error', {}],
      ] as const;
      for (const [connector, status, config] of demoConnections) {
        const [conn] = await tx
          .insert(schema.connections)
          .values({
            organizationId: orgId,
            connector,
            status,
            auth: { demo: true },
            config,
            events:
              connector === 'hubspot'
                ? [
                    'prospect.delivered',
                    'prospect.stage_changed',
                    'meeting.booked',
                    'message.replied',
                  ]
                : connector === 'slack'
                  ? ['prospect.delivered', 'meeting.booked']
                  : [],
            lastSuccessAt: status === 'connected' ? ago(0, 9) : ago(6, 9),
            lastErrorAt: status === 'error' ? ago(1, 9) : null,
            lastErrorCode: status === 'error' ? 'unauthorized' : null,
            createdBy: userId,
          })
          .onConflictDoNothing()
          .returning({ id: schema.connections.id });
        if (!conn || connector !== 'hubspot') continue;
        await tx.insert(schema.syncRuns).values(
          (
            [
              ['push', 'success', 12, 0, 3, 0, null, 2],
              ['event', 'success', 1, 1, 0, 0, null, 1],
              ['event', 'failed', 0, 0, 0, 1, 'provider_unavailable', 0],
            ] as const
          ).map(([kind, state, created, updated, skipped, failed, errorCode, d]) => ({
            organizationId: orgId,
            connectionId: conn.id,
            kind,
            status: state,
            created,
            updated,
            skipped,
            failed,
            errorCode,
            startedAt: ago(d, 9),
            finishedAt: ago(d, 9),
          })),
        );
        const [event] = await tx
          .insert(schema.domainEvents)
          .values({ organizationId: orgId, type: 'prospect.stage_changed', occurredAt: ago(0, 9) })
          .returning({ id: schema.domainEvents.id });
        await tx.insert(schema.eventDeliveries).values({
          organizationId: orgId,
          eventId: event!.id,
          consumer: `connector:${conn.id}`,
          orderingKey: 'demo',
          state: 'dead',
          attempts: 8,
          lastError: 'provider_unavailable',
          finishedAt: ago(0, 9),
        });
      }
    });
    console.log(`[seed-dev] données de démonstration ajoutées à l’organisation de ${email}.`);
  } finally {
    await auth.pool.end();
    await app.pool.end();
  }
}

main().catch((e) => {
  console.error('[seed-dev] échec :', e instanceof Error ? e.message : e);
  process.exit(1);
});
