# Avancement

## Étape 0 — Cadrage (22/11/2026)
- [x] Analyse des projets open source (GitHub)
- [x] Limites légales (APDP Mali, RGPD, CGU plateformes)
- [x] Stack, architecture, plan, nom proposés → `docs/PLAN.md`
- [x] Retours du porteur : nom international, prix en $, couleurs vives, B2B+B2C, moteurs de recherche
- [x] Nom Scoutra et stack validés (22/11/2026)
- [ ] Choix de la couleur (maquettes)

## Étape 1 — Socle (en cours)
- [x] Monorepo, base de données (RLS), auth, file de tâches, Docker Compose, CI (backend-dev) — commits 676f4fc à 00c3276
- [x] Recherche concurrents et taxonomie des modèles de prospection (fait : `docs/recherche/concurrents.md`)
- [ ] Interface : design system et écrans de base (frontend-dev, après les maquettes)
- [ ] Renommage du dépôt (à faire dans GitHub > Settings)
- [ ] Refonte design + logo d'après des références réelles (fait : docs/design/, en attente du choix logo + couleur)
- [ ] Revue sécurité du socle (fait : docs/securite/revue-etape1.md ; constats 1-10, 12-14 corrigés avec tests, 195 tests, CI GitHub verte)

### Reste à faire (socle)
- [ ] Construire l'image Docker et lancer `docker compose` sur une machine avec Docker
- [ ] Vérifier le 1er passage de la CI GitHub
- [ ] Imposer la 2FA aux admins (TOTP disponible)
- [ ] Journaliser les connexions
- [ ] Transport email de production (dev : affichage console)
- [ ] Licence : mémoriser en base la plus grande date vue ; ajouter la vraie clé publique après keygen
- [ ] Étape 2 : proxy de sortie filtrant pour Crawl4AI et Reacher
- [ ] Reverse proxy : réécrire `x-forwarded-for`

## Étape 2 — Cerveau de recherche (23/11/2026)
- [x] 6 rôles + permissions effectives, type de compte + 21 secteurs ISIC
- [x] 10 connecteurs (moteurs de recherche, OSM, Google Places, registres UK/FR, crt.sh, sites web), disjoncteur, mode dégradé
- [x] 6 agents + garde-fou juridique YAML + 23 playbooks
- [x] Orchestration : crédits en millicrédits, garde-fou de coût, quotas, SSE ; API documentée (docs/api.md) ; 269 tests
- [ ] Assignation, clés API client, actions sur messages, prestataire de paiement, expiration planifiée des crédits
- [ ] Crawl4AI derrière un proxy de sortie filtrant
- [x] Revue sécurité de l'étape 2 : 20 constats traités (12 et 18 partiels), 291 tests
- [x] Interface branchée sur l'API : tous les écrans réels, démo retirée de l'app, 4 tests e2e

## Étape 3 — Fonctions CRM et mise en production (04/12/2026)
- [x] Routes serveur de tous les écrans (prospects, pipeline, messages, tâches, séquences, automatisations, signaux, rapports, conformité, clés API, exports, support, facturation en lecture)
- [x] Revues sécurité étape 2 et CRM : constats hauts et moyens corrigés (317 tests)
- [x] Envoi d'emails (Resend), accès Internet du worker, guide docs/DEPLOIEMENT.md
- [ ] Prestataire de paiement par carte (structure juridique requise)
- [ ] Contrats (CGU/CGV, licence, DPA, confidentialité) + validation juridique des règles pays
- [ ] Proxy de sortie filtrant + Crawl4AI
- [x] Purge par durée de conservation (26/12)
- [x] Constats bas (revue-crm 6-19 ; 13 accepté, 20 non détaillé ; revue-etape2 12 documenté, 18 accepté)
- [x] Export XLSX et emails de notification facultatifs (26/12)
- [ ] Jetons d'API publics, connecteurs CRM tiers
- [ ] Vérifier la CI GitHub (dépôt renommé Scoutra : accès à rattacher à la session)

## Étape 4 — Serveur (26/12/2026)
- [x] Console opérateur SaaS : `/api/operator/*`, suspension, octroi de crédits, santé, journal,
  `pnpm operator:grant`
- [ ] Interface `/operator` et réglage des emails de notification (contrat : docs/api.md)
- [ ] `/security-review` de ce lot (console opérateur, fonctions SECURITY DEFINER)
- [ ] 2FA non appliquée aux connexions Google (la console la contourne en refusant ces comptes ;
  les actions sensibles des organisations restent à traiter)


## Étape 4 — Design v2 et console opérateur (26/12/2026)
- [x] Recherche tendances + charte v2 (docs/design/v2/)
- [x] Design system, coquille, landing, auth, accueils par rôle, console opérateur, toutes les pages sur la nouvelle coquille
- [x] Console opérateur (serveur), constats bas, purge, notifications email, export XLSX
- [x] Revue sécurité opérateur : C1/H1 (2FA via Google) et autres corrigés, 336 tests
- [x] Passes 2 et 3 design : composition propre à chaque écran, 30 états vides illustrés, seed-dev local, étiquette d'essai exacte, étape réelle sur la fiche
- [ ] Conformité : règles par pays par région et filtre du journal d'audit ; santé par source dans Intégrations ; 2FA des autres membres dans Équipe (API à exposer)

## Concept v2 — serveur (26/12/2026)

Livrés : lots 0, 1, 2 (serveur), 3, 4, 5, 6, 7, 8, 9 et correctifs de l'audit
(`docs/securite/audit-complet.md` : H1, M1 à M7, B4, B5, B7 à B11, B13 à B15). Contrat :
`docs/api.md`. Migrations 0017 à 0027. Vérifié dans l'application locale sur des données Overture
réelles (SN, CI) : mission, file du jour, API publique, MCP, export.

Reste : importer ML et FR ; tester OAuth Gmail/Outlook et le nœud n8n avec de vrais comptes ;
prestataire de paiement ; audit de sécurité des nouveaux lots ; B1 (`safeNext`, côté interface),
B2, B3, B6, B12, B16, B17.

## Étape 5 — Concept v2 (26-27/12/2026)
- [x] Audit complet (ASVS 5.0 N2 + OWASP LLM, 89 contrôles) : haut et moyens corrigés (docs/securite/audit-complet.md)
- [x] Lots 0-9 : redistribution/Google Places, index Overture, coach + 30 modèles, missions + « Aujourd'hui », API publique v1 + OpenAPI, webhooks signés, MCP, nœud n8n, tables + cascade, OAuth Gmail/Outlook/Sheets (envoi validé), offres (gratuit, API 249/749 $), inscription publique
- [x] Interface v2 : page publique repositionnée, /start, missions, Développeurs, tables, intégrations
- [x] Revue sécurité concept v2 : 2 hauts + 7 moyens corrigés (404 tests) ; redirection ouverte safeNext corrigée
- [x] B5 : portée `credits:spend` (migration 0029) ; B13 : essai par adresse normalisée, 3 par domaine d'entreprise (migration 0030) ; webhooks suspendus après rétrogradation d'offre
- [x] Vérification de bout en bout (application locale, index Overture SN/CI) : inscription, mission (10 livrés), « Aujourd'hui », API publique (refus sans credits:spend, aucun débit), webhook signé vers un récepteur local (transport remplacé, l'application refusant les adresses locales), MCP ; e2e Playwright 6/6 sur le build de production
- [x] Image Docker construite et démarrée (web, worker, postgres sains ; `node dist/operator.js` vérifié)
- [ ] Restant (code) : détection des personnes nommées (heuristique) ; e2e en boucle de rechargement sur `/signup` avec `pnpm dev:web` (réussissent sur le build de production, cause non cherchée)
- [ ] Restant (comptes ou tiers requis) : OAuth Google/Microsoft réels (vérification d'apps), n8n dans un vrai n8n, index ML/FR (téléchargement Overture), transport email en production (`RESEND_API_KEY`, sans lui pas de vérification d'adresse), prestataire de paiement, contrats

## Étape 6 — Système d'information et hub de connecteurs (26-27/12/2026)

### Fait
- [x] Bus d'événements avec boîte d'envoi transactionnelle (migration 0031), ordre par prospect, file des échecs rejouable ; automatisations et webhooks branchés dessus
- [x] 22 connecteurs (CRM, tableurs, messageries, campagnes, agendas, WhatsApp, enrichissement) et recettes Zapier/Make/n8n ; OAuth générique, synchronisation, webhooks entrants signés, `GET /events`
- [x] Interface du hub : catalogue, fiches de connexion, mappage, règles, historique, échecs, vue Flux
- [x] Revue de sécurité du hub corrigée (1 haute, 3 moyennes, 6 basses ; migration 0032)
- [x] Opposition et effacement : copies purgées (cellules des tables, traitements en masse, réponses rejouables, notifications, vues enregistrées, identifiants entrants, journaux) ; test `purge.int.test.ts`
- [x] Fiche prospect, onglet Actions : envoi WhatsApp (consentement, modèle approuvé, validation explicite, refus traduits), consentement enregistré et retiré (migration 0033), enrichissement à la demande avec coût affiché ; FR/EN
- [x] Revue purge et actions corrigée (docs/securite/revue-purge-actions.md : 3 moyennes, 4 basses, texte libre, anciens identifiants entrants ; migrations 0034 et 0035)
- [x] Vérifié dans l'application locale (fournisseurs simulés ou injoignables) ; docs/architecture/systeme.md, docs/integrations/connecteurs.md, docs/api.md

### Restant
- [ ] Essais avec de vrais comptes (dont format des API de retrait et envoi WhatsApp réel) ; applications OAuth à créer chez chaque fournisseur
- [ ] Effacement : un nom écrit autrement (diminutif, faute) dans un texte libre se traite à la main
- [ ] La purge de conservation (durées légales) ne demande pas le retrait aux outils connectés (ce n'est pas une opposition)
- [ ] Nombre de variables d'un modèle WhatsApp non lu chez Meta (saisie libre, une par ligne)

## Vendre pendant la bêta (janvier 2027)

- [x] Console opérateur : formule attribuée, renouvelée ou résiliée à la main (virement, facture), mêmes événements de facturation qu'un prestataire, mensualités ouvertes par le worker, visible dans Facturation (migration 0036)
- [x] Licence pays : clé publique inscrite à la construction, écran « licence requise », aide opérateur, docs/licence.md, test de bout en bout
- [x] Corrigé : après reconnexion, l'organisation active n'était pas restaurée (écran « Créer votre organisation »)
- [x] Paiement par carte Dodo Payments (désactivé sans clés, mode test) : caisse, changement d'offre, portail, webhooks signés, impayé, remboursement, litige (migration 0037) ; testé avec des charges utiles simulées seulement
- [ ] Dodo : accord écrit, compte, produits, essai réel en mode test (docs/DEPLOIEMENT.md D bis)
- [ ] À faire par le porteur : générer sa paire de clés sur son ordinateur et la sauvegarder hors ligne ; modèle de facture et contrat de licence (juriste)
- [ ] Limite : en mode licence expirée, les missions programmées continuent de tourner dans le worker

## Qualité des données (02/01/2027)

### Fait
- [x] Débit du seul vérifié (cascade, enrichissement, livraison à moitié prix pour un email non vérifié seul), statut par valeur, catch-all Reacher, liste CC0 des domaines jetables ; aucune adresse devinée
- [x] Rebond = crédit rendu : bouton sur la fiche, saisie manuelle, webhooks Lemlist, Instantly, Smartlead, Brevo ; 30 jours, plafond, journal (migration 0037)
- [x] Index : seuil de confiance, catégories écartées ; doublons rapprochés et traçables, enseignes distinctes (migration 0038)
- [x] Fraîcheur : revérification à l'export, nouveaux et fermés entre versions (migration 0040), provenance par champ (fiche et API)
- [x] Piloter > Qualité (FR/EN) et échantillon contrôlé (aucun taux sous 30 fiches) ; agrégat opérateur `GET /api/operator/quality` (migration 0041) ; vérifié dans l'application locale (données de démonstration)

### Restant
- [ ] Reacher réel sur un serveur avec port 25 ; sans lui aucun email n'est « vérifié »
- [ ] Webhooks de rebond : formats à confirmer avec de vrais comptes
- [ ] Rebonds Gmail/Outlook non lus (droit d'envoi seulement) ; API et masse non remboursés automatiquement
- [ ] Poids de rapprochement à calibrer sur un échantillon réel ; vue opérateur de la qualité (API seule)
- [ ] `/security-review` de ce lot

