# Décisions

- 22/11/2026 — Projet indépendant du CRM Aken.
- 22/11/2026 — Proposé (à valider) : nom « Scoutra », stack TypeScript/Next.js/Postgres/pg-boss/AI SDK, Docker Compose pour SaaS et licence.
- 22/11/2026 — Proposé (à valider) : pas d'aspiration de profils de particuliers ni de DM automatiques ; messages IA envoyés à la main.
- 22/11/2026 — Nom : international, pas de référence malienne ; proposé « Scoutra » (scoutra.ai libre).
- 22/11/2026 — Prix : Recherche 19,99 $/mois, Pipeline 49,99 $/mois (suivi jusqu'à validation du prospect), licence 1 990 $/an par pays (10 utilisateurs).
- 22/11/2026 — Couleurs vives (orange #FF5B1F ou bleu #2B59FF), choix sur maquettes.
- 22/11/2026 — Tous les cerveaux (B2B, B2C, mixte) dès la v1.
- 22/11/2026 — Particuliers : découverte via moteurs de recherche (contenu public indexé), même principe que le CRM Aken ; pas de connexion aux plateformes.
- 22/11/2026 — Structure juridique repoussée après la bêta.
- 22/11/2026 — VALIDÉ par le porteur : nom Scoutra (scoutra.ai) et stack (§5 du plan). Démarrage de l'étape 1 (socle). Exigence : couvrir tous les modèles de prospection (B2B, B2C, C2C, C2B, B2B2C, B2G…).
- 22/11/2026 — TypeScript 6.0.3 et non 7.0 : typescript-eslint ne supporte pas encore la 7.0.
- 22/11/2026 — Modèles de prospection (23) et types de prospect (7) en tables de référence extensibles ; table `playbooks` versionnée.
- 22/11/2026 — Rôles Postgres séparés (migrator / app / auth) avec RLS FORCE : l'application ne peut ni contourner la RLS ni migrer le schéma.
- 22/11/2026 — Next.js 16 : `proxy.ts` remplace `middleware.ts`; CSP avec nonce.
- 22/11/2026 — Inscription fermée sauf premier compte ou invitation (pas d'inscription ouverte en auto-hébergement ni en SaaS).
- 22/11/2026 — 2FA TOTP disponible (obligatoire pour les admins à imposer, voir PROGRESS.md).
- 22/11/2026 — Design : refonte en cours d'après des références réelles ; police Mona Sans envisagée pour la marque (à valider).
- 22/11/2026 — Logo retenu : A « Trace » (S-itinéraire + point, logotype Mona Sans avec t redessiné). Couleur : orange #FF5B1F (texte sur orange en encre ; orange foncé #B23A0B pour le texte). Sélecteur d'accent retiré du produit.
- 22/11/2026 — Quotas : gros volume exigé par le porteur ; barème calculé sur les coûts réels (docs/offres/credits.md).
- 22/11/2026 — Marchés prioritaires : Afrique de l'Ouest, Europe, Amérique du Nord ; Asie plus tard (non prioritaire).
- 22/11/2026 — Rôles d'organisation : owner (propriétaire), admin, manager (chef d'équipe), member (commercial/closer), viewer (lecture seule), billing (facturation). Console opérateur séparée (super-admin plateforme, mode SaaS uniquement), hors rôles d'organisation.
- 22/11/2026 — Navigation de l'app enrichie (espaces : accueil, recherche, prospects, signaux, pipeline, séquences, messages, tâches, rapports, équipe, intégrations, conformité, paramètres).
- 22/11/2026 — Clients visés : TOUS (particuliers, indépendants, freelances, commerciaux/closers, PME, start-up, grandes entreprises, filiales internationales, organisations, ONG, administrations de toute taille), dans TOUS les secteurs. Les rôles (owner…billing) sont des rôles internes d'équipe, pas des types de clients. À l'inscription : type de compte + secteur(s) pour personnaliser playbooks et suggestions.
- 22/11/2026 — Couverture : toutes les zones internationales (pas seulement l'Afrique) ; Asie possible mais moins prioritaire au lancement.
- 22/11/2026 — Paiement : uniquement par carte (Visa, Mastercard, cartes prépayées), via un prestataire international ; pas de mobile money. Prestataire à choisir (contrainte : marchand basé au Mali sans société → options : société à l'étranger type Stripe Atlas, ou prestataire acceptant le Mali) ; code derrière une interface de paiement unique.
- 22/11/2026 — Navigation enrichie demandée : Automatisations, Campagnes, Base de prospects, Leads, Contacts, Messages, Analytique, Documentation, Centre d'aide (en plus des espaces déjà prévus). Mise en page à rendre plus forte (retour du porteur sur les captures).
- 23/11/2026 — Claude appelé via le SDK officiel Anthropic (sorties structurées, effort explicite, cache) ; l'AI SDK sert aux autres fournisseurs (modèles du client en licence). Niveaux : haiku-5-5 / sonnet-5-5 / opus-5-5.
- 23/11/2026 — File de tâches : table de suivi `tenant_jobs` sous RLS ; le worker refuse toute tâche sans suivi dans l'organisation.
- 23/11/2026 — Politique plus stricte que la loi : pas d'email à froid vers un particulier sans consentement, y compris aux États-Unis.
- 23/11/2026 — Rédaction au niveau rapide (Haiku, effort low) par défaut ; essai gratuit de 100 crédits.
- 23/11/2026 — Crawl4AI non branché tant que le proxy de sortie filtrant n'existe pas (protection SSRF).
- 23/11/2026 — Sécurité étape 2 : un prospect personne est toujours traité comme particulier ; liens retirés des brouillons hors domaines de l'expéditeur ; recherches visant une personne nommée refusées ; robots.txt RFC 9309 (erreur serveur = interdit) ; essai gratuit limité à la première organisation.
- 26/12/2026 — Console opérateur : accès inter-organisations uniquement par fonctions SECURITY DEFINER qui revérifient l'opérateur (rôle plateforme, 2FA, compte à mot de passe) ; aucune politique RLS élargie pour l'application.
- 26/12/2026 — Suspension : toutes les routes métier refusées, campagnes mises en pause (jamais relancées seules), séquences arrêtées.
- 26/12/2026 — Conservation : livrés supprimés après la durée la plus courte (pays du prospect et de l'organisation) depuis la livraison ou la dernière réponse ; écartés après 90 jours.
- 26/12/2026 — Emails de notification désactivés par défaut, compteurs seulement, adresses vérifiées uniquement.
- 26/12/2026 — XLSX écrit avec node:zlib (aucune dépendance ajoutée, donc aucun risque d'approvisionnement).
- 26/12/2026 — Design v2 « Instrument de terrain » (docs/design/v2/charte.md) remplace docs/design/guidelines.md : rail de 6 espaces + panneau, barre de commande ⌘K, thèmes clair/sombre (cookie scoutra_theme, rendu serveur), accueils par rôle, journal d'agents ; orange #FF5B1F conservé, Mona Sans élargie pour les titres.
- 26/12/2026 — Console opérateur (/operator, /api/operator/*) : rôle plateforme + session validée par TOTP (mfaVerifiedAt) ; octroi plafonné à 200 000 crédits/24 h par opérateur, jamais pour sa propre organisation.
- 26/12/2026 — Sécurité : compte 2FA → session uniquement par mot de passe + code (Google refusé), liaison implicite désactivée, « appareil de confiance » désactivé, sessions révoquées à l'activation de la 2FA.
- 26/12/2026 — Purge par rétention toutes les 6 h ; notifications email optionnelles (désactivées par défaut) ; export XLSX sans dépendance.
- 26/12/2026 — Concept v2 adopté (docs/concept/v2.md). Décisions laissées à l'équipe par le porteur :
  1. Envoi d'email VALIDÉ un par un par l'utilisateur, depuis SA boîte Gmail/Outlook (OAuth), jamais en masse automatique ; règles pays appliquées (particulier sans consentement = refusé) ; plafonds quotidiens et désinscription.
  2. Inscription publique ouverte, avec anti-abus (email vérifié, limites, essai limité à la 1re organisation, refus des domaines jetables).
  3. Structure juridique en cours de création par le porteur (documents à venir) ; dossiers de vérification d'apps (Google, Microsoft, Meta) préparés, déposés dès réception.
  4. Index Overture = cœur de la donnée ; Google Places limité à ce que sa politique autorise (place_id, rafraîchi à la demande).
  5. Offres API : 249 $/mois (15 000 crédits) et 749 $/mois (50 000 crédits) ; offre gratuite limitée (50 crédits/mois, 1 utilisateur, fonctions de base) en P1.
- 26/12/2026 — Droits de redistribution par source : OSM (ODbL) et moteurs de recherche hors API, webhooks et MCP ; Brave et Google Places exclus des recherches enregistrées.
- 26/12/2026 — Export Google Sheets avec la portée `drive.file` (plus étroite que `spreadsheets`) ; aucune lecture de boîte mail.
- 26/12/2026 — MCP : SDK officiel `@modelcontextprotocol/server` (Apache-2.0, deux dépendances) plutôt que l'ancien paquet `sdk` (MIT, dépendances lourdes). Nœud n8n hors espace de travail pour ne pas installer `n8n-workflow`.
- 26/12/2026 — Offre gratuite : après l'essai, sans API ni MCP ; un pack payé donne les limites « research ».
- 26/12/2026 — B5 : portée `credits:spend` exigée pour toute dépense par clé d'API (recherche d'index, enrichissement, masse, lancement, mission ; outils MCP équivalents). La migration 0029 l'ajoute aux clés existantes qui pouvaient dépenser (`index:read` ou `missions:write`) pour ne rien casser ; les nouvelles clés la choisissent explicitement (non cochée par défaut).
- 26/12/2026 — B13 : essai réservé par empreinte de l'adresse normalisée (minuscules, `+alias` retiré, points Gmail/Googlemail ignorés), conservée après suppression du compte ; au plus 3 essais par domaine d'entreprise sur 365 jours (petite équipe possible, domaine attrape-tout limité), aucune limite pour les messageries grand public. Refus silencieux : organisation créée en offre gratuite.
- 26/12/2026 — Webhooks après rétrogradation : suspendus (jamais supprimés), constatés à la livraison et à l'affichage (pas de tâche de fond : l'essai expire sans événement) ; réactivation manuelle après remontée d'offre ; les événements de la période suspendue ne sont pas rejoués.
- 26/12/2026 — Tests de bout en bout locaux sur le build de production avec NODE_ENV=test (la garde de production refuse HTTP et l'inscription publique sans vérification d'email, comme prévu).
- 26/12/2026 — Bus d'événements : automatisations et webhooks consommés dans la transaction (API et comportement inchangés) ; notifications et connecteurs par outbox + pg-boss. `prospect.found` reste interne (avant validation).
- 26/12/2026 — Connecteurs en appels HTTP directs, sans SDK (aucune dépendance ajoutée). Conflit : la fiche déjà chez le client n'est pas modifiée par défaut. Campagnes et WhatsApp : jamais d'envoi automatique. Enrichissement : coordonnées génériques, non redistribuables.
- 27/12/2026 — Bus d'événements avec outbox transactionnelle : l'événement et ses livraisons sont écrits dans la transaction métier ; 22 connecteurs s'y abonnent.
- 27/12/2026 — Choix par défaut des connecteurs : fiches déjà présentes dans le CRM non écrasées ; consentement exigé pour Mailchimp ; données enrichies non exportées.
- 27/12/2026 — Oppositions propagées aux outils reliés ; dans HubSpot et Pipedrive, une note seule (aucune suppression de leur fiche).
- 27/12/2026 — LinkedIn, Facebook et Instagram exclus : leurs conditions interdisent l'automatisation.
- 27/12/2026 — Copies d'une coordonnée : toute opposition ou tout effacement supprime tout de suite les réponses rejouables et les cellules des fiches visées, puis le worker relit les valeurs chiffrées contre la liste d'opposition (événement interne `data.purge_requested`).
- 27/12/2026 — Les erreurs de requête ne recopient plus leurs paramètres (journaux et sortie des tâches).
- 27/12/2026 — WhatsApp et enrichissement depuis la fiche : un geste par envoi ; coût affiché avant (0 crédit Scoutra, décompte chez le fournisseur).
- 27/12/2026 — Consentements WhatsApp en ajout seul (la dernière saisie serveur fait foi). Journaux en ajout seul : seule une modification de masquage (« ••• ») du texte libre est admise, pour l'effacement.
- 02/01/2027 — Centre de contrôle (docs/concept/centre-de-controle.md) adopté. Choix par défaut (le porteur a laissé le champ libre) : passkey obligatoire + liste d'IP configurable (VPN optionnel, documenté) ; alertes par email + webhook (Slack en option) avec niveaux et déduplication ; en mode licence, écran santé local réservé à l'admin du client, sans remontée vers l'éditeur ; journal d'audit conservé 1 an (chaîné par hachage, ancre hors serveur), journaux techniques 90 jours ; sonde externe Uptime Kuma hébergée hors du serveur principal. Ordre : L0 porte blindée, L1 journal, L2 alertes avant l'ouverture publique, puis détection, intégrité, métier, gouvernance.
- 02/01/2027 — Centre de contrôle : plusieurs administrateurs internes dès la conception (super-admin unique propriétaire + sous-admins à rôles limités : support, facturation/finance, sécurité/ops, lecture seule, marketing/contenu ; moindre privilège, délégation par catégorie du centre, révocable, journalisée). Design : même charte v2 (« Instrument de terrain ») que la plateforme ; règle d'or : chaque écran doit servir une décision ou une action — aucun widget décoratif pour remplir l'écran ; qualité visuelle exigée, vérifiée par captures.
- 03/01/2027 — Règle du porteur : TOUTE faille de sécurité trouvée est corrigée, quelle que soit sa gravité (y compris basse/info). Aucune acceptation de risque sans accord explicite du porteur.
