# Scoutra — Centre de contrôle (console opérateur et back-office de l'entreprise)

Date : 02/01/2027 (version 2). Statut : **proposition à valider** (rien n'est codé à partir de ce document).
Fiabilité : **[C]** lu en recherche sur une page publique (souvent un extrait : à revérifier avant tout engagement) ; **[S]** jugement ou connaissance non revérifiée ; **[À mesurer]** seuil de départ sans donnée Scoutra.

## 0. En bref

- **Un seul centre**, à `/operator`, qui pilote la plateforme **et** l'entreprise : 21 catégories rangées en 6 familles (Piloter, Argent, Clients, Produit, Confiance, Technique).
- **Paiement unifié** (§6) : un seul modèle (produits, prix, abonnements, factures, paiements, remboursements, litiges), plusieurs prestataires derrière, réconciliation, écrans identiques quel que soit l'encaisseur.
- **Lecture seule par défaut** ; toute écriture exige une élévation courte, un motif, et laisse une trace.
- **Chaque système publie vers le centre** (événements, battements de cœur, inventaire). Un système muet est lui-même une alerte.
- **Le centre ne donne jamais** : console SQL, shell, accès au socket Docker, affichage d'un secret, lecture des prospects d'un client.
- **Tout est inventorié, tout n'est pas construit d'un coup** : priorité P0 (avant l'ouverture publique), P1 (premiers clients), P2 (quand le volume ou l'équipe le justifie). Un écran non construit s'affiche « à venir », jamais avec des chiffres fictifs.
- Limite à accepter : qui est `root` sur le serveur peut tout modifier. Le centre **détecte** (preuves copiées hors serveur), il n'empêche pas.

## 1. Bonnes pratiques retenues

### 1.1 Surveillance et alertes
| Pratique | Application à Scoutra | Source |
|---|---|---|
| Quatre signaux : latence, trafic, erreurs, saturation | Vue d'ensemble et fiche de chaque service | <https://sre.google/sre-book/monitoring-distributed-systems> [C] |
| Alerter sur les symptômes et la consommation du budget d'erreur (SLO), pas sur chaque métrique | Alertes à plusieurs fenêtres (rapide / lente) | <https://sre.google/workbook/alerting-on-slos> [C] |
| Une alerte demande une action humaine ; sinon c'est un panneau ou un ticket. Niveaux P1/P2/P3 | 3 niveaux, déduplication, runbook obligatoire | <https://reddit.com/r/sre/comments/1nm7sbi/alert_fatigue_is_killing_me>, <https://reddit.com/r/steadwing/comments/1tkiwzm/after_2_years_oncall_heres_what_actually_reduced> [C] |
| Tout panneau a un propriétaire et une date de revue ; sinon on l'archive. Séparer « est-ce cassé ? » de l'analyse | Écran d'accueil sans graphique décoratif | <https://reddit.com/r/Terraform/comments/1uy1zvi/how_did_you_avoid_dashboard_overload_in_your> [C] |

Critiques récurrentes : trop de tableaux de bord que personne n'ouvre, bruit qui fait couper les alertes, faux positifs jamais réglés, outils de sécurité lourds installés puis abandonnés [C pour les trois premiers, fils ci-dessus et <https://reddit.com/r/ITManagers/comments/1r2m8mn/alert_fatigue_and_missed_issues> ; S pour le dernier]. **Bon niveau pour une petite équipe** [S] : moins de 5 alertes urgentes par semaine, une page d'accueil lisible en 10 secondes, revue mensuelle des règles bruyantes.

### 1.2 Journalisation, incident, sécurité
| Référence | Ce qu'on en tire |
|---|---|
| ASVS 5.0 V16 <https://raw.githubusercontent.com/OWASP/ASVS/master/5.0/en/0x25-V16-Security-Logging-and-Error-Handling.md> [C] | Inventaire des journaux (16.1.1) ; qui/quoi/quand/où en UTC (16.2) ; authentifications et refus d'accès journalisés (16.3) ; journaux non modifiables et **envoyés vers un système séparé** (16.4.2, 16.4.3) |
| OWASP Logging et vocabulaire <https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html>, <https://cheatsheetseries.owasp.org/cheatsheets/Logging_Vocabulary_Cheat_Sheet.html> [C] | Noms d'événements normalisés (`authn_*`, `authz_*`, `sys_*`…) ; jamais de secret |
| NIST SP 800-92 <https://csrc.nist.gov/pubs/sp/800/92/final> [C] (2006, révision en brouillon) | Collecte, conservation, revue des journaux |
| NIST SP 800-61r3 (2025) <https://csrc.nist.gov/pubs/sp/800/61/r3/final> et CSF 2.0 <https://nvlpubs.nist.gov/nistpubs/CSWP/NIST.CSWP.29.pdf> [C] | Incident intégré à la gestion du risque : détecter, répondre, rétablir, tirer les leçons |
| CIS Controls v8 <https://www.cisecurity.org/controls> [S] | Inventaire du matériel et du logiciel d'abord, puis journaux et surveillance |
| MITRE ATT&CK <https://attack.mitre.org> [S] | Chaque règle de détection porte un identifiant de technique |

### 1.3 Accès à la console
| Pratique | Source |
|---|---|
| Authentification résistante à l'hameçonnage (passkeys / WebAuthn) pour les comptes sensibles | NIST 800-63B-4 <https://pages.nist.gov/800-63-4/sp800-63b.html> ; <https://github.com/OWASP/CheatSheetSeries/blob/cebf57931089ae3228330e5b37bfb1f797566541/cheatsheets/Passkey_Security_Cheat_Sheet.md> [C] |
| « Mode sudo » : réauthentification avant une action à fort impact | <https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/sudo-mode> [C] |
| Accès juste-à-temps et double approbation | <https://goteleport.com/docs/identity-governance/access-requests> (fonction payante chez Teleport) [C] |
| Restrictions de connexion administrateur | <https://docs.gitlab.com/administration/settings/sign_in_restrictions> [C] |
| Admin bâti à part, cloisonné, audité ; impersonation limitée dans le temps et signalée | <https://apbld.com/blog/safe-admin-console-for-support>, <https://lochana.co/blog/admin-impersonation> (blogs) [C] |
| Validation maker/checker, journal avec avant/après | <https://manboo.org/articles/rbac-abac-audit-log-architecture-enterprise-admin-panels-b2b-portals> (blog) [C] |
| Journal à chaîne de hachage dans PostgreSQL | <https://gritframework.dev/guides/hash-chained-audit-log>, <https://github.com/JooyoungOfficielEpitech/pg-tamper-evident-audit> [C] |

Limite de la recherche : aucune page de Stripe, Vercel, Linear, Shopify ou Supabase décrivant leur console interne n'a été trouvée. Rien ici ne leur est attribué. Les réseaux privés d'entreprise ne sont pas accessibles ; seules des sources publiques ont été lues.

### 1.4 Back-offices de référence : ce qu'on en reprend

Documentation et pages publiques, lues surtout en extraits. Aucune de ces sources ne décrit la console **interne** de l'éditeur : on reprend les fonctions qu'il vend à ses clients.

| Référence | Fonctions reprises | Source |
|---|---|---|
| Stripe (Dashboard, Billing) | Accueil avec alertes (litiges non résolus), reprises automatiques des paiements échoués, pause ou résiliation après échec, analyse du recouvrement, litiges avec dossier de preuves, données interrogeables | <https://docs.stripe.com/billing/revenue-recovery>, <https://docs.stripe.com/billing/revenue-recovery/smart-retries>, <https://stripe.com/docs/dashboard/basics>, <https://docs.stripe.com/disputes/best-practices> [C] |
| Stripe Radar / seuils réseaux | Taux de litiges suivi à part ; un litige gagné compte quand même dans les programmes de surveillance des réseaux | <https://docs.stripe.com/disputes/monitoring-programs>, <https://pallasmark.com/blog/visa-vamp-threshold-prevent-disputes> [C] |
| Stripe Revenue Recognition, Tax, Sigma | Revenu étalé dans le temps, taxes par pays, exports comptables et rapports | <https://stripe.com/de-be/changelog> [C] ; détail des écrans [S] |
| Chargebee, Recurly | Catalogue, droits (entitlements), avoirs, prorata, facturation à l'usage, numérotation des factures, relances | <https://chargebee.com/docs/billing/2.0/invoices-credit-notes-and-quotes/credit-notes>, <https://docs.recurly.com/recurly-subscriptions/docs/invoice-management> [C] |
| Paddle, Lemon Squeezy, Dodo | Marchand officiel (MoR) : il vend, facture et gère les taxes ; le back-office les reflète | `docs/recherche/paiement-2027.md` |
| Clerk, WorkOS | Fiche utilisateur, verrouiller, bannir, supprimer, connexion « en tant que », SSO et annuaire par organisation | <https://clerk.com/docs/guides/dashboard/user-profile>, <https://workos.com/docs/authkit/impersonation> [C] |
| Plain, Intercom, Zendesk | File unique multicanal, contexte client à côté du ticket, liaison avec le suivi des bugs | <https://plain.com/blog/plain-vs-zendesk-comparison-2026> [C, page d'un concurrent] |
| PostHog, Amplitude, Mixpanel, LaunchDarkly | Entonnoirs, rétention, cohortes, drapeaux, déploiement progressif, expériences adossées aux drapeaux | <https://posthog.com/docs/data/cohorts>, <https://posthog.com/handbook/marketing/positioning/experiments> [C] |
| ChartMogul, Baremetrics | MRR et ses mouvements (nouveau, expansion, contraction, perdu, réactivé), NRR, GRR, quick ratio, LTV | <https://chartmogul.com/saas-metrics/cheat-sheet>, <https://baremetrics.com/metrics> [C] |
| Rewardful, FirstPromoter | Commission en attente pendant le délai de remboursement, reprise sur remboursement, auto-parrainage détecté | <https://rewardful.com/automated-refund-handling>, <https://firstpromoter.com/compare/firstpromoter-vs-rewardful> [C] |
| Vanta, Drata | Page de confiance, liste datée des sous-traitants, revues d'accès, preuves | <https://certreports.com/blog/how-to-read-a-trust-centre> [C] |
| Statuspage, Instatus, Customer.io | Composants, incidents, maintenances, abonnés ; liste de suppression d'emails | <https://support.atlassian.com/statuspage/docs/read-the-statuspage-user-guide>, <https://docs.customer.io/messaging/channels/email/deliverability/esp-suppression> [C] |
| Forest Admin, Retool (et Filament, Nova, Django admin) | Actions nommées sur une fiche ou en lot, formulaire avec motif, approbation, permissions par action, boîte de travail | <https://docs.forest.app/product/execute/actions> [C] ; Filament, Nova, Django admin, React-admin, Backstage non relus [S] |

Vercel, Netlify, Supabase et Railway inspirent les écrans déploiements, journaux, variables et sauvegardes [S, non relus pour ce document].

### 1.5 Avis de fondateurs et d'équipes : indispensable ou superflu

**Indispensable** : répondre aux dix premiers mails de support sans ouvrir la base (connexion impossible, débité deux fois, un collègue ne voit rien, page cassée, résiliation) ; recherche par email d'abord ; fiche unique du compte ; actions nommées et journalisées plutôt qu'un formulaire qui édite des champs bruts ; désactiver plutôt que supprimer ; remboursement émis chez le prestataire et enregistré depuis son webhook <https://thomasosayi.com/blog/saas-admin-dashboard-features> [C]. Un fondateur solo dit ne regarder que ce qui appelle une action : essais jamais mis en route, connexions en panne, campagnes bloquées, comptes proches d'une limite <https://indiehackers.com/post/the-admin-page-i-actually-check-every-day-as-a-solo-founder-qAI51o57DilfzJ4T5ISo> [C].

**Superflu** : total des inscriptions et pages vues (« ça fait plaisir et ne change rien à ma journée ») [C, même fil] ; mur de graphiques qui double le tableau de bord du prestataire de paiement [C, thomasosayi] ; écrans créés avant d'avoir un besoin réel <https://prilixlabs.com/blog/how-to-build-admin-panels-that-actually-help-operations> [C, extrait]. Impersonation silencieuse : des abus sont rapportés quand l'agent peut couper les notifications <https://news.ycombinator.com/item?id=18135840> [C].

**Règle retenue** : un chiffre sur l'accueil doit déclencher une action ; sinon il va dans une page d'analyse ou disparaît.

Limites : Reddit vu par extraits, X, LinkedIn et communautés privées non consultés ; aucune de ces sources ne prouve qu'une fonction rapporte de l'argent.

## 2. Architecture cible et inventaire

### 2.1 Patron d'interface
- **Barre latérale** : famille → catégorie → écran, ordre fixe, compteur de choses à faire par catégorie.
- **Bandeau permanent** : environnement (test / réel, pour l'application **et** le paiement), version, état global (Normal / Dégradé / Incident / Maintenance), mode (Lecture / Élevé avec compte à rebours), alertes P1.
- **Trois niveaux** : liste → fiche → preuve (événements bruts). Depuis toute alerte : « ce qui a changé dans l'heure précédente ».
- **Fiche 360** : organisation, utilisateur, facture, ticket renvoient l'un à l'autre ; une seule fiche client, des onglets.
- **Recherche globale** (Ctrl+K) : email, organisation, utilisateur, facture, paiement (référence prestataire), licence, ticket, tâche, requête.
- **Listes** : filtres enregistrés, export (journalisé), actions en lot avec aperçu du nombre de lignes touchées et plafond.
- Chaque écran affiche la **fraîcheur** de ses données ; « inconnu » n'est jamais affiché en vert.
- Temps réel par SSE. Mobile : lecture, accusé d'alerte, réponse au support et coupe-circuits seulement. Français et anglais.

### 2.2 Comment lire les tableaux
- **Niveau** (entre parenthèses après l'action) : **L** lecture ; **E** élévation (écriture + motif) ; **S** sensible (passkey revérifiée + motif) ; **2** double validation, ou délai si l'opérateur est seul (§3.4). Un écran sans mention est en lecture (L).
- **Rôle** (qui y a accès ; le propriétaire a tout ; `observateur` lit tout sauf Sécurité, Équipe et montants nominatifs) : Prop propriétaire, Fin finance, Sup support, Prod produit, Mkt marketing, Conf conformité, Sec sécurité, Expl exploitant.
- **Source** : **E** la donnée existe dans Scoutra ; **P** partielle (table ou journal présent, écran ou champs à créer) ; **C** à créer.
- **P** : P0 avant l'ouverture publique, P1 premiers clients, P2 plus tard.

### 2.3 Inventaire

##### Famille : Piloter

#### 1. Vue d'ensemble
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 1.1 Santé globale | Feu global, SLO et budget d'erreur, latence, trafic, erreurs, saturation, services muets | L | tous | P : `/api/health`, `operator/health` | P0 |
| 1.2 Argent du jour | Encaissé, échecs de paiement, litiges ouverts, MRR et variation, coût IA et sources du jour | L | Prop, Fin | P : `subscriptions`, `billing_events`, `usage_events` | P0 |
| 1.3 Activité | Inscriptions, activation (première recherche livrée), essais jamais démarrés, campagnes et missions bloquées | ouvrir la fiche, marquer traité (E) | Prod, Sup | P : tables métier | P0 |
| 1.4 À traiter | File unique : alertes, approbations, tickets hors délai, litiges à échéance, demandes RGPD, renouvellements manuels à encaisser, clés ou certificats qui expirent | accuser, assigner, reporter (E) | tous, filtré par rôle | C | P0 |
| 1.5 Tâches du jour et calendrier | Rappels récurrents (rapprochement, test de restauration, déclaration, rotation, revue d'accès) | cocher avec preuve, planifier (E) | tous | C | P1 |
| 1.6 Ce qui a changé | Fil en direct : déploiements, prix, réglages, drapeaux, rôles, migrations, inventaire | filtrer, marquer « attendu » (E) | Expl, Sec | C | P1 |

##### Famille : Argent

#### 2. Revenus et paiements (unifiés)
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 2.1 Catalogue | Produits, formules, packs, sièges, licences ; prix versionnés par devise et pays ; droits accordés ; correspondance avec les identifiants de chaque prestataire | publier un nouveau prix (2), archiver (S), vérifier la correspondance (E) | Prop, Fin | P : `plans.ts` (formules et packs en code) | P0 |
| 2.2 Abonnements | Toutes les souscriptions, quel que soit l'encaisseur : état, sièges, échéance, prestataire | changer de formule, sièges, pause, résilier, reprendre (S) ; prolonger une échéance (S) | Fin ; Sup en lecture | E : `subscriptions` | P0 |
| 2.3 Attributions manuelles | Virements et factures hors ligne, engagements, renouvellements dus | assigner, renouveler, résilier (S, existant) ; au-delà d'un montant (2) | Fin | E : `operator/organizations/:id/subscription` | P0 |
| 2.4 Factures et reçus | Factures (les nôtres et celles du MoR), lignes, taxe, état, PDF ou lien | émettre (S), renvoyer (E), annuler par avoir (S) | Fin | C (portail Dodo partiel) | P0 |
| 2.5 Avoirs et remboursements | Demandes, remboursements totaux ou partiels, crédits repris, politique appliquée | rembourser (S ; 2 au-delà d'un seuil), émettre un avoir (S) | Fin ; Sup propose | P : événement `payment.reversed` | P0 |
| 2.6 Litiges et rétrofacturations | Dossier, motif, montant, frais, échéance de réponse, preuves (connexions, usage), taux de litiges du mois | joindre les preuves, répondre chez le prestataire (S), accepter (S) | Fin | P : états `dispute_*` | P0 |
| 2.7 Impayés et relances | Paiements échoués, motif, tentative, délai de grâce, e-mails envoyés, montant récupéré | relancer, envoyer un lien de mise à jour de carte (E) ; prolonger la grâce (S) ; modifier le calendrier (S) | Fin | P : `past_due`, `on_hold` | P0 |
| 2.8 Essais | En cours, fin proche, conversion, essais refusés ou répétés | prolonger (E), geler (E), bloquer (S) | Fin, Sup | E : `trial_claims`, crédits d'essai | P1 |
| 2.9 Coupons et promotions | Codes, remise, durée, plafond, pays, utilisations, coût des remises | créer (S), désactiver (E) | Fin, Mkt | C | P1 |
| 2.10 Taxes et TVA | Par pays : qui collecte (MoR ou nous), taux, seuils approchés, numéros d'identification clients, déclarations | corriger un profil fiscal (S), exporter (E) | Fin, Conf | C | P1 |
| 2.11 Devises et change | Devises vendues, XOF sans décimales, taux appliqués, écarts de change | activer une devise (2), saisir un taux (S) | Fin | C | P1 |
| 2.12 Licences par pays | Registre des licences : client, pays, utilisateurs, échéance, renouvellement, état | enregistrer, préparer la commande de signature, noter la livraison, révoquer au renouvellement (2) ; la clé privée reste hors serveur | Prop | P : `pnpm license`, écran d'aide ; pas de registre | P0 |
| 2.13 Prestataires | Comptes branchés, mode test ou réel, fonctions offertes, frais, santé, accord écrit et sa date, réserve retenue | activer, désactiver, choisir le prestataire par pays et devise (2) | Prop, Fin | P : adaptateur Dodo, manuel | P0 |
| 2.14 Événements et webhooks de paiement | Reçus, appliqués, ignorés (`stale`), refusés (signature), en retard | rejouer (S), réinterroger le prestataire (E) | Fin, Expl | E : `billing_events` (refusés : C) | P0 |
| 2.15 Versements et rapprochement | Versements reçus ou attendus, frais, réserve ; écarts prestataire / Scoutra / banque | importer un relevé (E), lettrer (E), justifier un écart (S), clore le mois (2) | Fin | C | P1 |
| 2.16 MRR, ARR et mouvements | MRR nouveau, expansion, contraction, perdu, réactivé ; ARPA ; quick ratio | L, exporter (E) | Prop, Fin | C (à partir du grand livre de revenus) | P1 |
| 2.17 Churn, rétention, LTV, cohortes | Churn clients et revenu, NRR, GRR, LTV, cohortes par mois d'entrée, motifs de départ | L ; saisir un motif (E) | Prop, Fin, Prod | C | P1 |
| 2.18 Prévisions | Projection à 3, 6, 12 mois à hypothèses visibles, marquée « estimation » | changer les hypothèses (E) | Prop | C | P2 |
| 2.19 Comptabilité et export | Journal des ventes, revenu constaté et différé, frais, taxes | exporter CSV (E), verrouiller une période (2) | Fin | C | P1 |

#### 3. Crédits et consommation
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 3.1 Soldes et grand livre | Lots par origine et expiration, mouvements, réservations | octroyer (S, plafonds existants ; 2 au-delà), reprendre (S) | Fin ; Sup sous plafond | E : `credit_ledger`, `credit_buckets` | P0 |
| 3.2 Consommation | Par client, campagne, action, jour ; crédits réservés non soldés | solder une réservation bloquée (S) | Fin, Sup | E : `credit_consumptions`, `credit_reservations` | P0 |
| 3.3 Coûts réels et marges | Coût IA et sources par client face au revenu ; clients à marge négative | exporter (E), passer en mode économique (S) | Prop, Fin | E : `usage_events` (jointure revenu : C) | P0 |
| 3.4 Plafonds et garde-fous | Garde-fou de coût par formule, plafonds par campagne, état économique / gratuit | relever un plafond pour un client, durée limitée (S) | Fin, Prod | P : `costGuardUsd`, `costMode` | P1 |
| 3.5 Anomalies | Pics de dépense, consommation sans livraison, cadence anormale | couper l'organisation (S), classer (E) | Fin, Sec | C | P1 |
| 3.6 Barème | Prix d'un prospect, d'un enrichissement, octrois par formule, historique | publier une version datée (2) | Prop | P : `plans.ts` | P2 |

#### 4. Entreprise et finances
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 4.1 Dépenses et fournisseurs | Serveur, IA, sources, emails, domaines, prestataires : montant, échéance, moyen de paiement (masqué) | saisir, joindre une facture (E) | Fin | C | P1 |
| 4.2 Résultat et trésorerie | Encaissements moins frais et dépenses, solde saisi ou importé, autonomie en mois | importer un relevé (E) | Prop, Fin | C | P2 |
| 4.3 Contrats et échéances | Contrats clients et fournisseurs, DPA signés, licences, assurances, domaines, certificats | ajouter, joindre, rappeler (E) | Prop, Conf | C | P1 |
| 4.4 Obligations de l'entreprise | RCCM, NIF, déclarations, rapatriement des recettes (UEMOA, à confirmer), échéances | cocher avec preuve (E) | Prop, Fin | C | P2 |

##### Famille : Clients

#### 5. Clients et comptes
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 5.1 Organisations | Liste et fiche 360 : formule, crédits, usage, coût, factures, tickets, connexions, journal | suspendre / réactiver (S, existant), noter (E) | Sup, Fin | E : `operator/organizations` | P0 |
| 5.2 Utilisateurs | Email, vérification, rôle, 2FA, organisations, dernière connexion | renvoyer la vérification ou l'invitation (E) ; bloquer, forcer la réinitialisation, réinitialiser la 2FA (S) | Sup | E : `users`, `members` ; écran C | P0 |
| 5.3 Sessions et appareils | Sessions actives, appareils, IP tronquée | fermer (S) | Sup, Sec | E : `sessions` | P0 |
| 5.4 Membres, rôles, invitations | Sièges utilisés, invitations en attente, propriétaire | changer un rôle, transférer la propriété (2, avec accord écrit du client) | Sup | E | P1 |
| 5.5 Vue support (« en tant que ») | Écrans du client tels qu'il les voit, **données de prospects masquées** ; bandeau permanent | demander l'accord du client, ouvrir 30 min en lecture seule (S) ; jamais sur un autre opérateur ; aucune écriture | Sup | C | P2 |
| 5.6 Santé client et segments | Score explicable (activité, livraisons, erreurs, impayés, tickets), risque de départ, segments enregistrés | créer un segment, assigner une action (E) | Sup, Prod | C | P1 |
| 5.7 Notes et historique | Notes internes, étiquettes, chronologie des contacts | ajouter (E) ; une note est incluse dans un droit d'accès | Sup | C | P1 |
| 5.8 Doublons, fusion, transfert | Comptes au même email normalisé ou domaine | fusion ou transfert avec aperçu (2) ; crédits et factures conservés | Prop | C | P2 |
| 5.9 Suppression et export | Demandes d'effacement d'un compte, délai, ce qui est conservé par obligation (factures) | exporter les données du client (S), programmer la suppression avec délai d'annulation (2) | Conf | P : purge et cascade d'effacement | P0 |
| 5.10 Blocages et abus | Essais répétés, rafales d'inscriptions, domaines jetables, usages interdits | bloquer / débloquer avec durée (S) | Sec, Sup | P : `rate_limits`, domaines jetables | P0 |
| 5.11 SSO et annuaire d'entreprise | Connexions SSO / SCIM par organisation, état, dernière synchronisation | activer, désactiver (S) | Expl, Sup | C (SSO non pris en charge) | P2 |

#### 6. Support et relation client
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 6.1 Boîte des demandes | Formulaire de l'application et email dans une seule file, contexte client à droite, priorité | répondre, assigner, fusionner, clore (E) | Sup | P : `support_requests` (sans réponse) | P0 |
| 6.2 Réponses types | Modèles FR/EN, variables vérifiées | créer, modifier (E) | Sup | C | P1 |
| 6.3 Délais (SLA) | Première réponse et résolution par formule, dépassements | régler les objectifs (S) | Sup, Prop | C | P1 |
| 6.4 Base de connaissances | Articles FR/EN, articles liés aux tickets, recherches sans résultat | publier, archiver (E) | Sup, Mkt | C | P1 |
| 6.5 Satisfaction et retours | CSAT après ticket, demandes de fonctionnalités regroupées avec le nombre de clients | voter en interne, lier à un chantier (E) | Sup, Prod | C | P2 |
| 6.6 Bugs signalés | Tickets liés à une erreur groupée (17.3) et à une version | lier, prévenir les clients touchés quand c'est corrigé (E) | Sup, Expl | C | P2 |

#### 7. Communication
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 7.1 Emails transactionnels | Modèles versionnés FR/EN (vérification, invitation, reçu, impayé, essai, litige), aperçu, envois | publier une version, revenir en arrière (S), envoyer un test (E) | Mkt, Expl | P : `packages/auth/src/email.ts` (en code) | P0 |
| 7.2 Délivrabilité | Envoyés, remis, rebonds, plaintes, liste de suppression, SPF / DKIM / DMARC | suspendre les envois (S), retirer d'une suppression avec preuve (S) | Expl, Mkt | C | P0 |
| 7.3 Annonces dans l'application | Bandeaux et messages par segment, langue, dates | publier (S), retirer (E) | Mkt, Prod | C | P1 |
| 7.4 Campagnes d'email produit | Envois aux **utilisateurs de Scoutra** ayant consenti ; désinscription ; jamais aux prospects des clients | préparer (E), envoyer après aperçu (2) | Mkt | C | P2 |
| 7.5 Changelog et nouveautés | Entrées datées liées aux versions | publier (E) | Prod, Mkt | C | P2 |
| 7.6 Page d'état publique | Composants, disponibilité, maintenances, abonnés ; hébergée hors du serveur principal | publier un état (S) | Expl | C | P1 |
| 7.7 Incidents et messages clients | Modèles d'avis, clients touchés, historique des mises à jour | publier, notifier (S) | Expl, Sup, Conf | C | P1 |

#### 8. Marketing et croissance
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 8.1 Acquisition et attribution | Source, campagne (UTM), pays, du visiteur au client payant, CAC saisi | définir une campagne, saisir une dépense (E) | Mkt | C ; mesure sans cookie tiers | P1 |
| 8.2 Parrainage | Liens, filleuls, récompenses en crédits, fraude (auto-parrainage) | régler la règle (S), annuler une récompense (E) | Mkt, Fin | C | P2 |
| 8.3 Affiliation | Partenaires, clics, ventes, commissions en attente puis dues, reprise sur remboursement | approuver un partenaire (E), payer une commission (2) | Mkt, Fin | C (ou outil externe, si le prestataire l'accepte) | P2 |
| 8.4 Codes promo et campagnes | Vue croisée avec 2.9 : utilisation, revenu net, coût | voir 2.9 | Mkt | C | P2 |
| 8.5 Pages publiques et CMS | Accueil, tarifs, pages pays ou secteur, blog ; brouillon, aperçu, publication | publier (S), revenir en arrière (E) ; texte seulement, aucun HTML libre | Mkt | P : pages en code | P2 |
| 8.6 SEO | Titres, descriptions, plan du site, redirections, liens cassés | modifier (E) | Mkt | C | P2 |
| 8.7 Témoignages et listes d'attente | Avis avec accord écrit, inscriptions d'intérêt par pays | publier avec preuve d'accord (E), inviter (E) | Mkt | C | P2 |

##### Famille : Produit

#### 9. Produit et usage
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 9.1 Analytique produit | Utilisateurs actifs, usage de chaque fonction par formule et pays, événements sans donnée de prospect | L | Prod | P : `audit_log`, tables métier | P1 |
| 9.2 Entonnoirs et activation | Inscription → profil → recherche → prospect livré → contact → payant | définir un entonnoir (E) | Prod, Mkt | C | P1 |
| 9.3 Rétention et cohortes | Retour à J1, J7, J30, par cohorte et segment | L | Prod | C | P2 |
| 9.4 Drapeaux de fonctionnalités | Drapeaux, cible (organisation, formule, pays, %), propriétaire, date d'expiration | activer pour un client (E), élargir (S), retirer un drapeau périmé (E) | Prod, Expl | C | P0 |
| 9.5 Déploiement progressif | Palier, erreurs du groupe exposé face au reste | passer au palier suivant, couper (S) | Prod, Expl | C | P1 |
| 9.6 Expériences A/B | Hypothèse, variantes, mesure principale, effectif | lancer, arrêter (S) ; pas de conclusion sous l'effectif prévu | Prod | C | P2 |
| 9.7 Retours et feuille de route | Demandes classées par revenu concerné, décisions | prioriser (E) | Prod | C | P2 |

#### 10. Contenu et légal
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 10.1 Documents légaux | CGU, confidentialité, DPA, remboursement, usage acceptable : versions datées FR/EN | publier une version (2), exiger une nouvelle acceptation (2) | Conf, Prop | P : pages `privacy`, `terms` | P0 |
| 10.2 Acceptations | Qui a accepté quelle version, quand | exporter la preuve (E) | Conf | C | P0 |
| 10.3 Sous-traitants et page de confiance | Liste datée, rôle, pays ; abonnés aux changements | publier, prévenir (S) | Conf | C | P1 |
| 10.4 Traductions | Clés manquantes, textes par langue, aperçu | proposer une correction (E), publier avec une version | Mkt | E : `packages/i18n` (en code) | P2 |
| 10.5 Référentiels et playbooks | Secteurs, modèles de prospection, playbooks, versions | publier une version (S) | Prod | E : `playbooks`, `prospecting_models` | P2 |

#### 11. Données et index
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 11.1 Index de lieux | Version, volume, fraîcheur, dernier import, erreurs | relancer un import (S) | Expl | E : `index_imports` | P1 |
| 11.2 Volumes et qualité | Lignes par table, doublons, échecs de vérification (agrégats seulement) | L | Expl, Prod | E | P1 |
| 11.3 Conservation et purge | Dernière purge, organisations en retard | lancer la purge (S) | Conf, Expl | E : purge du worker | P0 |
| 11.4 Exclusions | Lieux et domaines retirés de l'index | ajouter (E), retirer (S) | Conf | E : `index_exclusions` | P1 |
| 11.5 Migrations | Appliquées, attendues, écart de schéma | L (jamais de migration depuis le web) | Expl | P | P1 |
| 11.6 Exports | Exports récents, volume, auteur | bloquer les exports d'un compte (S) | Sec, Conf | E : `export_logs` | P0 |

#### 12. Agents et IA
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 12.1 Missions et exécutions | En cours, échecs, durées, reprises | mettre en pause, relancer (E) | Expl, Sup | E : `missions`, `mission_runs`, `campaigns` | P0 |
| 12.2 Fournisseurs et modèles | Modèle par tâche, latence, erreurs, refus, mode dégradé, prix | basculer (S), changer le modèle d'une tâche (2) | Expl, Prod | P : `packages/ai` | P1 |
| 12.3 Coûts et budgets IA | Jetons, cache, coût par modèle, tâche, organisation | plafond global et par organisation (S), couper un fournisseur (S) | Fin, Expl | E : `usage_events` | P0 |
| 12.4 Prompts versionnés | Version active, historique, différence, résultats des évaluations | publier ou revenir (2) seulement si les tests passent | Prod | P : en code | P2 |
| 12.5 Qualité | Échantillon anonymisé, taux de rejet, notes, faux positifs, régressions par version | noter (E) | Prod | C | P2 |
| 12.6 Garde-fous | Sorties rejetées par schéma, liens filtrés, suspicions d'injection | classer faux positif (E) | Sec, Prod | P | P1 |
| 12.7 Files d'agents | Attente par étape et par client, équité entre clients | changer une priorité, abandonner (S) | Expl | E : pg-boss | P1 |

#### 13. Intégrations et connecteurs
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 13.1 Connecteurs sources | Santé, disjoncteurs, coût, quotas, **statut légal et pays** | désactiver pour tous (S) | Expl, Conf | P : échecs dans `operator/health` | P0 |
| 13.2 Connexions clients | Dernier succès, erreurs, pauses (sans jeton) | mettre en pause, demander une reconnexion (E) | Sup, Expl | E : `connections`, `sync_runs` | P1 |
| 13.3 Applications OAuth | Apps chez chaque fournisseur, revue en cours, portées, expiration du secret (âge seulement) | noter l'état (E) | Expl | C | P2 |
| 13.4 File et bus | Tâches par file et état, âge, échecs, livraisons du bus | rejouer, abandonner (E ; en masse S) | Expl | E : pg-boss, `event_deliveries` | P0 |
| 13.5 Webhooks sortants et entrants | Livraisons, désactivations, signatures refusées | réactiver, désactiver (E) | Sup, Expl | E : `webhook_deliveries`, `inbound_events` | P1 |
| 13.6 Envois par les clients | Boîtes connectées, volumes, WhatsApp, rebonds, plaintes | suspendre les envois d'un client (S) | Sec, Sup | E : `mailboxes`, `sent_emails`, `messaging_optins` | P0 |

#### 14. API et développeurs
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 14.1 Clés d'API | Par organisation : préfixe, portées, dernier usage | révoquer (S) | Sup, Sec | E : `api_tokens` | P0 |
| 14.2 Usage et quotas | Appels, erreurs, latences par route et outil MCP, limites atteintes | abaisser ou relever une limite, avec durée (S) | Expl, Fin | E : `api_usage` | P1 |
| 14.3 Abus | Extraction massive, balayage, clé partagée | ralentir, bloquer (S) | Sec | P : limites de débit | P1 |
| 14.4 Versions et dépréciations | Version d'API, clients sur une route dépréciée, OpenAPI | annoncer un retrait (E) | Prod, Expl | P | P2 |
| 14.5 Traitements en masse | Lots en cours, échecs, crédits | annuler, relancer (E) | Sup | E : `bulk_jobs` | P2 |

##### Famille : Confiance

#### 15. Sécurité
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 15.1 Alertes | P1 / P2 / P3, preuves, runbook, historique | accuser, résoudre, faux positif (E) | Sec, Expl | C | P0 |
| 15.2 Incidents | Chronologie, gravité, décisions, organisations touchées, échéance de notification (72 h RGPD si applicable) | ouvrir, ajouter, clore avec retour d'expérience (E) | Sec, Conf | C | P1 |
| 15.3 Menaces | Force brute, bourrage d'identifiants, extraction par API, exports massifs, attaques bloquées | bloquer / débloquer une IP ou une clé avec durée (S) | Sec | P : `security_events`, `rate_limits` | P1 |
| 15.4 Connexions et sessions | Réussites, échecs, nouveaux appareils | révoquer (S) | Sec | E : `security_events`, `sessions` | P1 |
| 15.5 Fraude au paiement | Essais de cartes, paiements refusés en rafale, comptes liés, signaux du prestataire | bloquer (S), rembourser préventivement (S) | Sec, Fin | C | P1 |
| 15.6 Accès privilégiés | Opérateurs, passkeys, élévations, comptes dormants, SECURITY DEFINER et rôles de base | retirer (S), donner (2) | Sec, Prop | P : `operator_audit_log` | P1 |
| 15.7 Intégrité | Écart image / fichiers / configuration / rôles et politiques RLS ; processus, ports, conteneurs **non prévus** | accepter la nouvelle référence (2) | Sec | C | P1 |
| 15.8 Secrets | Présence, âge, dernière rotation, résultats gitleaks. **Jamais la valeur** | suivre une rotation (E ; exécution en CLI) | Sec | C | P1 |
| 15.9 Vulnérabilités | CVE des dépendances et images, gravité, exploitabilité, échéance | accepter un risque avec motif et date de fin (S) | Sec | P : `pnpm audit` en CI | P1 |

#### 16. Conformité
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 16.1 Demandes des personnes | Échéances, état, organisations concernées (sans identité en clair) | relancer (E) | Conf | E : `data_subject_requests` | P0 |
| 16.2 Oppositions | Volume, échecs d'application | L | Conf | E : `suppression_list` | P0 |
| 16.3 Règles pays et sources | Statut légal, pays autorisés, version des règles | activer / désactiver (2) | Conf | E : `packages/compliance` | P1 |
| 16.4 Registre et preuves | Traitements, sous-traitants, durées, inventaire des journaux (ASVS 16.1.1), analyses d'impact | exporter (E) | Conf | C | P1 |
| 16.5 Contrôles et revues | Liste de contrôles, preuve, date de revue, accès revus chaque trimestre | attester (E) | Conf, Sec | C | P2 |

##### Famille : Technique

#### 17. Plateforme (l'application)
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 17.1 Services | Web, worker, répartiteur, planificateurs : battement, version, redémarrages | L | Expl | P : `/healthz` | P0 |
| 17.2 API interne et MCP | Appels, latences, erreurs par route | L | Expl | C | P1 |
| 17.3 Erreurs | Erreurs groupées par empreinte, première et dernière occurrence, version, clients touchés | résoudre, ignorer avec échéance (E) | Expl | P : `jobErrors24h` | P0 |
| 17.4 Journaux applicatifs | Recherche par identifiant de requête, sans donnée personnelle | exporter (E) | Expl | P : sortie des conteneurs | P1 |
| 17.5 SLO | Objectifs, budget consommé | modifier un objectif (S) | Expl | C | P2 |
| 17.6 Coupe-circuits | Inscriptions, paiements, missions, envois, webhooks, IA, API publique | couper (S, immédiat), rétablir (S) | Expl, Prop | C | P0 |

#### 18. Infrastructure
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 18.1 Serveur | CPU, mémoire, disque, charge, horloge, mises à jour, redémarrage requis | L | Expl | C (collecteur) | P1 |
| 18.2 Conteneurs | Image et empreinte, santé, redémarrages, limites, durcissement réel | L | Expl | C | P1 |
| 18.3 Base de données | Connexions, requêtes lentes, verrous, taille, autovacuum, réplication | annuler une requête de l'application (S) | Expl | C | P1 |
| 18.4 File pg-boss | Profondeur, débit, plus ancienne tâche | L (actions en 13.4) | Expl | E | P0 |
| 18.5 Réseau, domaines, certificats | Ports publiés, certificats et expiration, DNS, refus `safeFetch` | L | Expl, Sec | C | P0 |
| 18.6 Capacité et coûts d'hébergement | Tendance, saturation prévue, coût mensuel | L | Expl, Prop | C | P2 |

#### 19. Exploitation
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 19.1 Tâches planifiées | Purge, renouvellements, rapprochement, imports : dernière et prochaine exécution, résultat | lancer maintenant (E), suspendre (S) | Expl | P : planificateurs du worker | P0 |
| 19.2 Sauvegardes | Date, taille, chiffrement, copie distante, **dernier test de restauration** | lancer une sauvegarde (E), déclarer un test (E) | Expl | C | P0 |
| 19.3 Restauration | Points disponibles, procédure, durée mesurée | préparer la demande (2) ; **exécution en CLI** sur le serveur | Expl, Prop | C | P0 |
| 19.4 Déploiements et versions | Version en ligne, commit, date, audit de CI, SBOM | marquer un déploiement, suivre un retour arrière (E) ; pas de déploiement depuis le web | Expl | C | P1 |
| 19.5 Configuration | Réglages non secrets, variables par **nom** (présente / absente), écart avec la référence | modifier un réglage non secret (S) | Expl | C | P1 |
| 19.6 Limites et quotas globaux | Débits, plafonds par formule, capacité des sources | modifier avec durée (S) | Expl, Prod | P : en code | P1 |
| 19.7 Mode maintenance | Fenêtres, message, ce qui reste ouvert (webhooks de paiement toujours reçus) | programmer, activer (S) | Expl, Prop | C | P0 |
| 19.8 Runbooks | Procédures liées aux alertes, date du dernier essai | mettre à jour (E) | tous | P : `docs/` | P1 |

#### 20. Journal et audit
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 20.1 Journal opérateur | Qui, quoi, quand, motif, avant / après | filtrer, exporter (E) | Sec, Prop | E : `operator_audit_log` | P0 |
| 20.2 Journal plateforme | Tous les événements normalisés | filtrer, exporter (E) | Sec, Expl | C | P0 |
| 20.3 Journal financier | Toute écriture d'argent et de prix, immuable | exporter (E) | Fin, Prop | C | P0 |
| 20.4 Intégrité du journal | État de la chaîne, dernière ancre externe | vérifier maintenant (L) | Sec | C | P0 |

#### 21. Équipe, accès et réglages
| Écran | Affiche | Actions (niveau) | Rôle | Source | P |
|---|---|---|---|---|---|
| 21.1 Mon compte | Passkeys, sessions, élévations | ajouter / retirer une passkey (S) | tous | C | P0 |
| 21.2 Équipe interne | Membres, rôles internes, dernière activité, départ | inviter, changer un rôle, retirer (2) | Prop | P : rôle unique `operator` | P1 |
| 21.3 Rôles et délégation | Matrice rôle × action, délégation temporaire avec fin, plafonds par rôle (remboursement, crédits) | modifier (2) | Prop | C | P1 |
| 21.4 Approbations | Demandes en attente et passées | approuver, refuser, annuler (S) | selon la demande | C | P1 |
| 21.5 Alertes et canaux | Email, Slack, webhook, horaires calmes | modifier (S), tester (E) | Expl, Sec | C | P0 |
| 21.6 Règles de détection | Seuils, état, taux de faux positifs | modifier (S ; désactiver une règle P1 : 2) | Sec | C | P1 |
| 21.7 Réglages de l'entreprise | Raison sociale, mentions de facture, adresses, langues, fuseau | modifier (S) | Prop | C | P0 |

## 3. Accès et sécurité du centre

### 3.1 Porte d'entrée
- SaaS seulement, comme aujourd'hui (`requireOperator`, 404 en licence, 2FA, mot de passe seul, revérification SQL).
- Nom d'hôte séparé (`ops.…`), cookie propre, **non exposé à Internet** : VPN (WireGuard) ou liste d'IP au proxy, puis revérification dans l'application.
- **Passkey obligatoire**, deux par opérateur. Attention : le hook `session.create.before` refuse aujourd'hui les passkeys ; l'extension Better Auth passkey demande de l'adapter, avec `userVerification` exigée et tests de contournement (cf. revue opérateur C1).
- Session : 15 min d'inactivité, 8 h au maximum, une seule active par défaut, email à chaque nouvelle connexion.
- CSP stricte, aucun script tiers, `no-store`, contrôle d'origine (existant).

### 3.2 Rôles internes (refus par défaut)
| Rôle | Catégories en écriture | Jamais |
|---|---|---|
| `propriétaire` | tout | contourner le journal |
| `finance` | 1, 2, 3, 4 | sécurité, équipe |
| `support` | 5, 6 ; propose un remboursement ou un geste sous plafond | prix, lecture des prospects |
| `produit` | 9, 10 (référentiels), 12 | argent |
| `marketing` | 7, 8 | données de clients hors segments agrégés |
| `conformité` | 10, 16 | argent |
| `sécurité` | 15, 20 | prix, contenu |
| `exploitant` | 11 à 14, 17 à 19 | remboursements, prix |
| `observateur` | aucune (lecture) | Sécurité, Équipe, montants nominatifs |

Aujourd'hui il n'existe qu'un rôle plateforme (`operator`). Le premier est attribué en CLI comme aujourd'hui ; les suivants dans 21.2 avec double validation. Une personne seule est `propriétaire` : les protections tiennent alors par l'élévation et les délais.

### 3.3 Élévation juste-à-temps
Lecture par défaut. « Élever » : passkey + motif + portée (une catégorie) + 15 min. Action **S** : passkey revérifiée à l'instant. Chaque écriture : `requestId` idempotent (déjà la règle), aperçu avant/après, confirmation par saisie du nom pour les actions destructives.

### 3.4 Quatre yeux, y compris seul
- Deux opérateurs ou plus : demandeur différent de l'approbateur, demande valable 1 h, liée au contenu exact (empreinte).
- **Un seul opérateur** : exécution **différée** (1 h, 24 h pour les accès et licences), notification sur deux canaux avec annulation. Un voleur de session n'agit pas immédiatement. Les coupe-circuits (action protectrice) restent immédiats ; leur rétablissement est sensible.

### 3.5 Bris de glace
Commande CLI sur le serveur (rôle propriétaire de la base) : accès 30 min, alerte P1 automatique, ligne au journal, revue obligatoire. Codes de secours hors ligne. Procédure testée deux fois par an.

### 3.6 Journal inviolable
`platform_events` en ajout seul (droits + trigger), chaque ligne porte `hash = sha256(prev_hash ‖ ligne canonique)`, calculé dans une fonction `SECURITY DEFINER` sous verrou consultatif. Toutes les 15 min, la tête de chaîne est envoyée **hors serveur** (email, webhook ou stockage à écriture unique). Sans ancre externe, la chaîne ne prouve rien contre un administrateur de la base. Conservation proposée : 12 mois [S, à valider juridiquement], purge par segments avec conservation de la dernière empreinte.

## 4. Système d'information unifié

### 4.1 Deux bus, un contrat
`domain_events` reste le bus **métier** (par organisation, RLS, 90 jours, exposé aux clients). On ajoute un bus **plateforme**, jamais exposé. Même discipline : écrit dans la transaction, identifiants et codes seulement, aucune donnée de prospect.

```
sources ──app_platform_emit()──► platform_events (chaîne) ──NOTIFY──► SSE → console
                                      │
                                      ├─► moteur de règles (worker) ─► platform_alerts ─► email/Slack/webhook
                                      └─► agrégats minute ─► platform_metrics
collecteur hôte (hors conteneurs) ──POST signé──► /api/internal/ingest
sonde externe (autre machine) ──► surveille /api/health et le battement d'alerte
```

### 4.2 Enveloppe
`{ id, at (UTC), type, category, severity, source, actor {type,id}, orgId?, subject {type,id}, requestId, ipHash?, result, data (schéma Zod par type), prevHash, hash }`

### 4.3 Qui publie quoi
| Système existant | Publie | Écran |
|---|---|---|
| `apiRoute` (point unique) | compteurs par route, latence, 401/403/429, erreurs, action refusée | 17.2, 17.3, 15.3 |
| Better Auth / `security.ts` (`security_events`, écrit mais sans écran) | `authn_*`, 2FA, mot de passe, sessions, rôles | 15.4, 15.6 |
| `audit_log` d'organisation | actions sensibles (exports, clés, connexions) : code seulement | 5.1, 15.3 |
| `operator_audit_log` | toute lecture et écriture opérateur | 20.1 |
| `queue` (`publish`/`work`) | début, fin, échec, durée, âge | 13.4, 18.4 |
| Répartiteur d'événements, webhooks | livraisons, abandons, désactivations | 13.4, 13.5 |
| Moteur de synchronisation, connecteurs, `CircuitBreaker` | santé, état du disjoncteur, quotas | 13.1, 13.2 |
| `packages/ai`, agents, missions | `usage_events` (existant), refus, sorties rejetées | 12 |
| Crédits, abonnements, paiements | mouvements, webhooks refusés, écart de solde | 2, 3, 15.1 |
| `safeFetch` | cibles refusées (SSRF) | 15.3, 18.5 |
| Webhooks entrants | signature invalide, rejeu | 13.5, 15.3 |
| MCP et API v1 | clé, outil, volume lu | 14.2, 15.3 |
| Licence, rotation de clés, purge, index, sauvegarde | état et résultat de chaque exécution | 2.12, 11, 15.8, 19.2 |
| Démarrage de chaque processus | version, empreinte de configuration (noms + HMAC des valeurs), migrations | 1.6, 15.7 |
| CI / livraison | déploiement, commit, SBOM, résultat d'audit | 1.6, 15.9, 19.4 |

### 4.4 Tables nouvelles (proposition)
| Table | Contenu |
|---|---|
| `platform_events` | journal chaîné |
| `platform_heartbeats` | composant, dernière vue, version |
| `platform_metrics` | agrégats par minute (30 j) puis heure (13 mois) |
| `platform_alerts` | règle, empreinte (déduplication), niveau, état, occurrences, accusé |
| `platform_incidents` (+ notes) | chronologie et alertes liées |
| `platform_inventory` / `platform_baseline` | observé / attendu : conteneurs, images, ports, processus, fichiers, rôles, politiques |
| `platform_findings` | CVE et secrets, statut, échéance, acceptation |
| `operator_grants`, `operator_approvals` | élévations, demandes |
| `platform_flags`, `platform_blocks` | drapeaux, blocages avec expiration |
| `staff_members`, `staff_roles` | équipe interne, rôles, plafonds |
| `support_threads`, `support_messages` | conversations (extension de `support_requests`) |
| `email_templates`, `email_deliveries`, `announcements` | modèles versionnés, suivi, annonces |
| `legal_documents`, `legal_acceptances` | versions et preuves d'acceptation |
| tables de facturation | voir §6.3 |

Règles du dépôt à respecter : aucun droit direct pour `scoutra_app` (fonctions `SECURITY DEFINER` + `app_require_operator`, comme `0013_operator.sql`) ; RLS ENABLE + FORCE. Si une table porte `organization_id`, l'ajouter à `TENANT_TABLES` ; sinon nommer la colonne `target_organization_id` comme dans `operator_audit_log`, avec un test dédié. Les blocages et drapeaux sont lus par l'application via une fonction en lecture seule avec cache court.

### 4.5 Détection (SIEM léger, dans l'application)
Seuils de départ **[À mesurer]** ; tout démarre en mode « observation » 2 semaines avant de notifier.

| Règle | Condition | Niveau | ATT&CK | Réaction |
|---|---|---|---|---|
| Force brute | 20 échecs / 10 min sur un compte | P2 | T1110 | délai progressif |
| Bourrage d'identifiants | 1 IP, 15 comptes / 10 min | P1 | T1110.004 | blocage 1 h |
| Succès après rafale | connexion réussie après 10 échecs | P1 | T1078 | révoquer, prévenir |
| Opérateur inhabituel | nouvel appareil, IP hors liste, bris de glace | P1 | T1078 | confirmer |
| Escalade | nouveau propriétaire, clé d'API puis export immédiat | P2 | T1098 | vérifier |
| Extraction | lecture API ou export > 10× la médiane de l'org sur 7 j | P2 | T1567 | ralentir la clé |
| Sonde d'accès | rafale de 403/404 sur identifiants | P2 | T1190 | blocage temporaire |
| Abus d'essai | inscriptions groupées (IP, domaine) | P3 | T1136 | gel |
| Coût IA | dépense horaire > 3× la moyenne ou plafond jour | P1 | T1496 | couper l'org |
| Journal | chaîne rompue, ancre absente, source muette | P1 | T1070, T1562 | incident |
| Intégrité | port, conteneur, fichier ou rôle de base non prévu | P1 | T1525 | incident |
| Configuration | variable de sécurité modifiée ou affaiblie | P2 | T1562 | comparer |
| Secret | détection dans le dépôt ou un journal | P1 | T1552 | rotation |
| Exploitation | sauvegarde > 26 h, disque > 85 %, certificat < 14 j, tâche > 30 min | P2 | — | runbook |

**Notifications** : P1 immédiat sur deux canaux ; P2 groupé en journée ; P3 résumé hebdomadaire. Une empreinte = une alerte avec compteur ; résolution automatique ; fenêtres de maintenance ; test mensuel de la chaîne d'alerte. Aucune donnée personnelle dans les messages Slack ou email.

**SLO de départ [À mesurer]** : web et API disponibles 99,5 % / 30 j ; API p95 < 800 ms ; 95 % des tâches prises en charge < 1 min ; 99 % des webhooks livrés < 10 min. À faible trafic, ajouter des sondes synthétiques avant d'alerter sur des pourcentages.

## 5. Dans l'application ou à côté

### 5.1 À coder
Console, rôles, élévations, approbations, journal chaîné, moteur de règles, alertes, incidents, drapeaux et blocages, métriques métier, santé des files / connecteurs / coûts IA, collecteur d'inventaire. Raison : ces données n'existent que dans Scoutra et doivent marcher aussi sur un petit serveur.

**Collecteur hôte** : petit script lancé par `systemd` (hors conteneurs), lit processus, ports, conteneurs, empreintes d'images et de fichiers, disque, mises à jour ; signe (HMAC) et envoie. Il ne reçoit **aucune commande**. Le socket Docker n'entre jamais dans un conteneur (menace T47).

### 5.2 À déployer à côté (profils Compose optionnels, images épinglées par empreinte)
| Outil | Rôle | Licence | Avis |
|---|---|---|---|
| Uptime Kuma <https://github.com/louislam/uptime-kuma/blob/master/LICENSE> | sonde **externe**, sur une autre machine | MIT [C] | **Dès le début** |
| Trivy / OSV-Scanner <https://github.com/aquasecurity/trivy> | CVE images et dépendances (CI + nuit) | Apache-2.0 [C Trivy ; S OSV] | Dès le début ; `pnpm audit` et gitleaks existent déjà |
| CrowdSec <https://github.com/crowdsecurity/crowdsec/blob/master/LICENSE> | blocage d'IP au proxy | MIT [C] | Recommandé ; fail2ban (GPL-2.0 [C]) suffit pour SSH seul. La liste communautaire implique un partage de signaux : à vérifier |
| OpenTelemetry <https://opentelemetry.io> | traces et métriques, format standard | Apache-2.0 [S] | Instrumenter tôt, collecteur plus tard |
| Prometheus | métriques | Apache-2.0 [C] | Plus tard, si les agrégats en base ne suffisent plus |
| Grafana, Loki, Tempo <https://grafana.com/blog/grafana-loki-tempo-relicensing-to-agplv3> | graphiques, journaux, traces | **AGPL-3.0** [C] | Service séparé, non modifié, jamais intégré au code ni iframé ; avis juridique avant de le livrer en licence |
| GlitchTip <https://github.com/rh-cssre/glitchtip-backend/blob/master/README.md> | erreurs (SDK compatibles Sentry) | MIT [C] | Optionnel ; Sentry auto-hébergé est sous FSL [C] et lourd |
| Falco <https://github.com/falcosecurity/falco/blob/master/LICENSE> | détection à l'exécution (noyau) | Apache-2.0 [C] | Lot tardif : privilèges élevés |
| Wazuh <https://github.com/wazuh/wazuh/blob/main/LICENSE> | SIEM / intégrité d'hôte | GPLv2, moteur AGPLv3, parties Apache-2.0 [C] | Non au début : plateforme lourde à exploiter [S] |

Tous restent des services séparés : aucun code AGPL/GPL repris (règle du dépôt). Les outils externes envoient leurs alertes au centre par `/api/internal/ingest` : **une seule file**.

### 5.3 Mode licence
La console opérateur reste absente. Proposition (à décider) : un écran réduit « Santé de l'instance » pour le propriétaire (services, file, sauvegardes, CVE, alertes, journal), réutilisant les mêmes tables. **Aucune télémétrie vers l'éditeur sans accord explicite.**

## 6. Paiement unifié

### 6.1 Principe
Un **modèle canonique** appartenant à Scoutra ; chaque encaisseur est un **adaptateur** qui traduit vers ce modèle. Les écrans, les droits et les rapports ne connaissent jamais le vocabulaire d'un prestataire. C'est la pratique décrite pour l'orchestration de paiements : machine à états propre, adaptateurs, idempotence, webhooks tolérants aux doublons et au désordre, grand livre, rapprochement <https://sswn.dev/guides/payment-system-architecture>, <https://sodasoft.com/en/insights/building-payment-orchestration>, <https://payhub.cloud/designing-subscription-billing-flows-proration-metered-usage> [C, extraits].

```
Interface client ─┐                      ┌─► droits (formule, crédits, sièges, licence)
Console finance ──┼─► service Facturation ┼─► grand livre d'argent ─► MRR, exports
Webhooks signés ──┘          │            └─► bus (domaine + plateforme)
                    adaptateurs : manuel · Dodo · (FastSpring, 2Checkout, CinetPay, PayDunya, SasPay)
                             │
                    relevés et versements ─► rapprochement ─► banque
```

Situation réelle au 02/01/2027 : l'adaptateur **manuel** fonctionne ; l'adaptateur **Dodo** est codé mais testé avec des charges simulées seulement, sans compte ni accord écrit ; les autres sont des **candidats non acceptés** (`docs/recherche/paiement-2027.md`). Aucun n'est à coder avant son accord écrit.

Deux régimes, distingués sur chaque facture :
- **Marchand officiel (MoR)** : le prestataire est le vendeur, émet la facture et gère les taxes. Scoutra **reflète** ses documents, sans renuméroter.
- **Encaisseur simple ou virement** : Scoutra est le vendeur, numérote ses factures, et les taxes sont à notre charge (à valider avec un comptable).

### 6.2 Contrat d'un adaptateur
Étend `PaymentProvider` (`packages/billing/src/payments.ts`, existant) : `capabilities` (abonnement récurrent, changement d'offre, portail, remboursement partiel, litiges, versements, devises, pays, MoR), `createCheckout`, `changePlan`, `cancel`, `refund`, `createPortal`, `parseWebhook`, `fetchObject` (relecture d'un objet), `listTransactions` et `listPayouts` (rapprochement). Une fonction absente est **affichée comme absente** dans la console, qui propose la voie manuelle.

Routage : par pays et devise, avec ordre de repli **pour les nouveaux achats seulement**. Un abonnement reste chez son encaisseur (les moyens de paiement enregistrés ne se transfèrent pas en général [S]) ; en changer = nouvelle souscription à l'échéance, avec l'accord du client. Une organisation n'a qu'un abonnement actif à la fois.

### 6.3 Modèle de données
Règles : montants en **unités mineures entières** avec devise ISO 4217 (XOF : 0 décimale) ; un prix publié ne se modifie pas (nouvelle version) ; une écriture financière ne se modifie pas (contre-écriture) ; aucun numéro de carte, seulement marque et quatre derniers chiffres ; identifiants prestataire uniques par `(provider, mode, id)` ; test et réel jamais mélangés.

| Table | Champs principaux | Existant |
|---|---|---|
| `products` | code, type (formule, siège, pack, licence, service), droits accordés | `plans.ts` |
| `prices` | produit, montant, devise, pays, intervalle, version, actif de / à | `plans.ts` (USD) |
| `provider_mappings` | prix ou produit ↔ identifiant externe, prestataire, mode | variables d'environnement |
| `billing_profiles` | organisation, raison sociale, pays, adresse, numéro fiscal, devise | non |
| `provider_customers` | organisation ↔ client chez le prestataire | partiel |
| `subscriptions` | formule, état, sièges, période, prestataire, référence, engagement | **oui** |
| `subscription_items`, `subscription_changes` | lignes, changements datés, motif de résiliation | non |
| `invoices`, `invoice_lines` | numéro, émetteur (nous / MoR), total, taxe, état, échéance, document | non |
| `credit_notes` | facture, montant, motif | non |
| `payments` | facture, prestataire, méthode, montant, frais, état, code d'échec, clé d'idempotence | non |
| `refunds` | paiement, montant, motif, demandeur, approbateur, état | non (événement seulement) |
| `disputes` | paiement, montant, frais, motif, échéance, preuves, issue | non (événement seulement) |
| `dunning_cases` | abonnement, tentative, prochaine action, montant récupéré | non |
| `coupons`, `promotion_codes`, `redemptions` | remise, durée, plafond, pays, utilisation | non |
| `licenses` | `licenseId`, client, pays, utilisateurs, échéance, paiement lié, état (jamais la clé privée) | non |
| `tax_lines`, `fx_rates` | pays, taux, montant, collecteur ; taux datés | non |
| `money_entries` | grand livre en partie double : compte, sens, montant, devise, source, date de valeur | non (le grand livre actuel compte des crédits) |
| `revenue_schedules` | facture, mois, montant constaté / différé | non |
| `payouts`, `payout_items` | versement, frais, réserve, date d'arrivée en banque | non |
| `reconciliation_runs`, `reconciliation_items` | période, écart, type, justification, état | non |
| `billing_events` | événement normalisé, prestataire, issue, empreinte du corps brut | **oui** (à étendre) |

Les tables portant `organization_id` suivent les règles du dépôt (RLS ENABLE + FORCE, `TENANT_TABLES`, accès opérateur par fonctions `SECURITY DEFINER`). Un effacement de compte **anonymise** mais conserve les pièces comptables pendant la durée légale (à fixer avec un comptable).

### 6.4 États et transitions
Toute transition non listée est refusée et remontée en alerte.

| Objet | États et transitions |
|---|---|
| Abonnement | `incomplete` → `trialing` / `active` ; `active` → `past_due` (échec) → `active` (payé) ou `on_hold` (grâce finie) → `active` ou `canceled` ; `active` ↔ `paused` ; `active` → `cancel_scheduled` → `canceled` ; `canceled` est final |
| Facture | `draft` → `open` → `paid` ; `open` → `void` ou `uncollectible` ; une facture payée ne se corrige que par avoir |
| Paiement | `created` → `pending` (redirection, mobile money, virement attendu) → `succeeded` / `failed` / `expired` ; `succeeded` → `partially_refunded` → `refunded` ; `succeeded` → `disputed` |
| Remboursement | `requested` → `approved` → `sent` → `succeeded` / `failed` ; `requested` → `rejected` |
| Litige | `opened` → `evidence_submitted` → `won` / `lost` ; `opened` → `accepted` |
| Licence | `requested` → `signed` → `delivered` → `active` → `expiring` → `renewed` / `expired` ; la licence hors ligne ne se coupe pas à distance, la révocation vaut au renouvellement |
| Rapprochement | `open` → `matched` / `mismatch` → `explained` → `closed` (mois verrouillé) |

Effets sur l'accès : conservés tels qu'aujourd'hui (`docs/api.md`, « Paiement par carte ») : grâce en `past_due`, offre gratuite en `on_hold` et `canceled`, crédits repris sur remboursement intégral ou litige.

### 6.5 Réception et réconciliation
1. Vérifier la signature, enregistrer `(provider, event_id)`, répondre vite ; appliquer dans une transaction ; doublon = ignoré ; événement plus ancien = `stale` (règles existantes).
2. Le retour du navigateur ne crédite **jamais** rien (règle existante).
3. Chaque nuit : relire chez chaque prestataire les transactions de la veille et les objets restés `pending`, comparer au grand livre ; écart = élément à traiter (paiement sans droit, droit sans paiement, montant ou état différent).
4. À chaque versement : brut − frais − remboursements − litiges − réserve = net reçu en banque (relevé importé). Trois sources : prestataire, Scoutra, banque.
5. Taux de litiges et de remboursements suivis par prestataire avec alerte avant les seuils du contrat (pour Dodo, à vérifier dans le contrat).
6. Virement et facture : rapprochement par référence, jamais d'activation sans preuve saisie.

### 6.6 Relances (« dunning »)
Calendrier de départ **[À mesurer]** : nouvelles tentatives par le prestataire quand il le fait ; e-mail à J0, J3, J7 ; fin de grâce à J14 → `on_hold` ; jamais de suppression de données pour impayé. Sans prélèvement récurrent (mobile money, virement), on envoie un rappel avec lien de paiement avant l'échéance (J−7, J−1) : l'écran « Impayés et relances » couvre les deux cas.

### 6.7 Indicateurs
MRR = abonnements actifs normalisés au mois, **hors** packs, frais uniques et taxes ; engagement annuel ou licence étalé sur sa durée ; mouvements nouveau, expansion, contraction, perdu, réactivé ; quick ratio = (nouveau + expansion) / (perdu + contraction) <https://chartmogul.com/saas-metrics/quick-ratio> [C]. Devise de restitution unique avec le taux du jour de l'écriture, montants d'origine conservés. Avec moins de quelques dizaines de clients, churn et LTV sont affichés avec leur effectif et marqués peu fiables.

### 6.8 Événements du bus
- **Plateforme** (jamais exposé) : `billing.checkout_started`, `billing.subscription_{activated,renewed,plan_changed,past_due,on_hold,canceled,contract_changed}`, `billing.invoice_{issued,paid,voided}`, `billing.payment_{succeeded,failed}`, `billing.refund_{requested,succeeded,failed}`, `billing.dispute_{opened,won,lost}`, `billing.pack_purchased`, `billing.license_{issued,expiring,expired}`, `billing.webhook_rejected`, `billing.payout_received`, `billing.reconciliation_mismatch`, `billing.price_published`, `billing.coupon_redeemed`.
- **Métier** (`domain_events`, visible du client) : seulement `credits.low` (existant) ; ouvrir éventuellement `subscription.changed` et `invoice.issued`.
- Les noms `subscription.*`, `pack.purchased` et `payment.reversed` de `billingEventSchema` restent le format d'entrée des adaptateurs.

## 7. Plan de lots

| Lot | Contenu | Écrans visés | Terminé quand |
|---|---|---|---|
| **L0 Porte blindée** (P0) | passkeys opérateur, sessions courtes, élévation, limite IP, rôles, CLI bris de glace | 21.1 | aucune écriture sans élévation ; tests de contournement verts |
| **L1 Journal et navigation** (P0) | `platform_events` chaîné, ancre externe, branchements, navigation 6 familles (écrans « à venir »), recherche globale | 20, 1.6 | modification manuelle d'une ligne détectée |
| **L2 Voir, prévenir, couper** (P0) | battements, alertes, email + webhook, sonde externe, coupe-circuits, maintenance, sauvegardes et test de restauration, délivrabilité | 1.1, 1.4, 7.2, 15.1, 17, 18.4-18.5, 19, 21.6 | worker arrêté signalé en < 5 min ; une restauration réussie et datée |
| **L3 Argent : socle** (P0) | catalogue en base, profils de facturation, factures, paiements, remboursements, litiges, relances, grand livre d'argent, registre des licences | 1.2, 2.1-2.7, 2.12-2.14, 3.1-3.3, 20.3 | une vente manuelle et une vente en mode test vont de la commande à la facture, au remboursement et à la reprise des droits |
| **L4 Clients, support, légal** (P0) | fiche 360, actions sur les comptes, boîte de support, modèles d'emails, documents légaux et acceptations, demandes de personnes | 5, 6.1, 7.1, 10.1-10.2, 16.1-16.2 | les dix demandes de support courantes se traitent sans SQL |
| **L5 Pilotage produit** (P0 puis P1) | drapeaux, activité et activation, connecteurs, IA, API, emails par les clients | 1.3, 9.4, 11.3, 11.6, 12.1, 12.3, 13, 14 | une fonction se coupe pour un seul client |
| **L6 Finances et indicateurs** (P1) | rapprochement, versements, MRR, churn, cohortes, taxes, coupons, export comptable, dépenses | 2.8-2.11, 2.15-2.16, 2.18, 4 | le mois se clôt sans écart inexpliqué |
| **L7 Détection et intégrité** (P1) | règles §4.5, blocages, incidents, collecteur hôte, CVE, secrets | 15, 18 | chaque règle a un test et un runbook |
| **L8 Croissance et gouvernance** (P1/P2) | annonces, page d'état, base de connaissances, attribution, équipe et délégation, approbations, conformité avancée | 7, 8, 16, 21 | action **2** impossible en un seul geste |
| **L9 Avancé** (P2) | vue support consentie, affiliation, CMS, expériences, prévisions, prompts versionnés, SSO | le reste | besoin constaté avant de construire |

Avant l'ouverture publique : L0 à L4, puis les écrans P0 de L5. Vendre pendant la bêta reste possible avec l'existant (attribution manuelle). L0, L1 et L3 touchent l'authentification, la base et l'argent : revue de sécurité après chacun. Prérequis de l'audit du 26/12/2026 : vérifier la correction de chaque constat avant L2 (notamment sauvegardes chiffrées M4 et rotation de clé M7).

### Ce qu'on ne construit pas
Console SQL, shell ou éditeur de champs bruts ; impersonation avec écriture ; comptabilité légale complète (on exporte vers le comptable) ; stockage de cartes ; moteur de calcul de taxes mondial (le MoR ou un comptable) ; mur de graphiques sans action ; chiffres de vanité sur l'accueil ; déploiement ou migration depuis le web ; enregistrement des sessions des utilisateurs sans décision explicite.

## 8. Questions à trancher
1. Accès au centre : VPN (recommandé) ou liste d'IP ?
2. Canal d'alerte principal en plus de l'email : Slack, Telegram, SMS ?
3. Écran de santé en mode licence : oui ou non ?
4. Durée de conservation du journal plateforme et des pièces comptables ?
5. Où héberger la sonde externe, la page d'état et les ancres du journal (deuxième petit serveur) ?
6. Seuils qui imposent la double validation (remboursement, attribution manuelle, crédits) ?
7. Devises vendues à l'ouverture : USD seul, ou aussi XOF et EUR ?
8. Politique de remboursement (délai, prorata, packs entamés) ?
9. Qui est le comptable, et quelles mentions légales sur les factures émises par Scoutra ?
