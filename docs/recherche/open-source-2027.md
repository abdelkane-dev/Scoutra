# Scoutra : améliorer le moteur de recherche de prospects (open source, terrain, recommandations)

Date : 02/01/2027. Met à jour `docs/PLAN.md` §2 (relevé de novembre 2026) et complète `concurrents.md`.

**Fiabilité**
- **[C]** vérifié ce jour : API de recherche GitHub, fichier brut, code du dépôt Scoutra, ou page publique lue (souvent un extrait).
- **[S]** supposé : jugement, connaissance non revérifiée, ou affirmation d'un éditeur intéressé.

**Limites** : Reddit non lisible directement (extraits du moteur de recherche et une synthèse tierce), Hacker News (API) bloquée par le réseau, X sans résultat exploitable, G2 lu seulement via des agrégateurs, Capterra non lu. La qualité du code n'est pas auditée : seuls des indices (nombre de fichiers dont le chemin contient « test », présence d'une CI). Aucune dépendance n'est installée.

## 0. Constats sur Scoutra (lus dans le code) [C]

| Constat | Où | Effet |
|---|---|---|
| Aucun rebond n'est ingéré : la raison `bounce` existe, rien ne l'alimente | `packages/crm/src/compliance.ts`, aucun autre usage trouvé | On ne peut ni mesurer l'exactitude ni rembourser |
| La cascade débite une valeur marquée `unverified` | `packages/platform/src/tables.ts` (`cascade`) | Exactement la plainte « crédits gaspillés » |
| `dedupeKey` est exact : domaine, sinon registre, sinon identifiant source, sinon nom + ville | `packages/agents/src/dedupe.ts` | Doublons entre sources ; à l'inverse, les agences d'une franchise sur un même domaine sont fusionnées |
| Le connecteur d'index n'applique aucun seuil de confiance | `packages/connectors/src/sources/scoutra-index.ts` | Des lieux douteux peuvent être livrés (Overture annonce un fort taux de déchets) |
| Sans Reacher : MX seul, statut `unknown`. Reacher a besoin du port 25 sortant | `packages/agents/src/verification.ts` | Peu d'e-mails réellement vérifiés selon l'hébergeur |
| Liste des domaines jetables : environ 60 entrées codées en dur | `packages/core/src/mail-domains.ts` | Beaucoup de jetables passent |
| `verifiedAt` est enregistré, sans revérification ni date de péremption trouvée | `apps/worker/src/campaign/process.ts` | Données qui vieillissent sans le dire |

## 1. Projets open source (relevé du 02/01/2027)

Étoiles, licence (champ GitHub) et dernier push : API de recherche GitHub [C]. « Tests » = fichiers dont le chemin contient « test » (indice grossier).

### 1.1 À reprendre (MIT / Apache / CC0)

| Projet | Étoiles | Licence | Push | Tests / CI | Apport pour Scoutra |
|---|---|---|---|---|---|
| [moj-analytical-services/splink](https://github.com/moj-analytical-services/splink) | 2 794 | MIT | 01/01/27 | 99 / oui | Rapprochement probabiliste (Fellegi-Sunter) à grande échelle, DuckDB ; v5 sortie en sept. 2026. Traitement hors ligne de l'index (Python) |
| [OvertureMaps/data](https://github.com/OvertureMaps/data), [overturemaps-py](https://github.com/OvertureMaps/overturemaps-py) | 1 195 / 328 | MIT | déc. 26 | non relevé | Déjà la base de l'index ; exploiter GERS, changelog, bridge files |
| [AfterShip/email-verifier](https://github.com/AfterShip/email-verifier) | 1 679 | MIT | 31/12/26 | 11 / oui | Détection catch-all, rôles, jetables, fautes de frappe. Idées, ou service Go à part |
| [reacherhq/check-if-email-exists](https://github.com/reacherhq/check-if-email-exists) | 10 721 | MIT | 16/12/26 | 5 / oui | Déjà intégré. Le tag épinglé `v0.11.11` est bien MIT ; `v0.11.6` était AGPL + licence commerciale (ne jamais redescendre) [C] |
| [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) | 6 033 | CC0 (fichier) | 02/01/27 | non relevé | Remplacer la liste codée en dur (fichier importé et versionné, pas de téléchargement à l'exécution) |
| [opensanctions/rigour](https://github.com/opensanctions/rigour), [nomenklatura](https://github.com/opensanctions/nomenklatura) | 75 / 280 | MIT | 01/01/27 | 51 / oui (rigour) | Normalisation de noms d'entreprises multilingue, formes juridiques ; modèle de fusion avec décisions traçables |
| [psolin/cleanco](https://github.com/psolin/cleanco) | 363 | MIT | 23/06/26 | 3 / oui | Liste des formes juridiques (SARL, Ltd, GmbH) à porter en TypeScript |
| [ing-bank/EntityMatchingModel](https://github.com/ing-bank/EntityMatchingModel), [DNB/name_matching](https://github.com/DeNederlandscheBank/name_matching) | 101 / 173 | MIT | oct.-nov. 26 | 8 (name_matching) | Rapprochement de raisons sociales (registres ↔ index) |
| [rapidfuzz](https://github.com/rapidfuzz/RapidFuzz) | 4 277 | MIT | 02/01/27 | non relevé | Similarité de chaînes côté traitement Python |
| [pgvector](https://github.com/pgvector/pgvector) | 24 173 | licence PostgreSQL (permissive) [S] | 30/12/26 | non relevé | « Entreprises similaires » sur les descriptions de sites |
| [context-dot-dev/enrichable](https://github.com/context-dot-dev/enrichable) | 339 | MIT | 29/12/26 | 156 / oui | Le plus proche et le mieux testé en TypeScript : tableur IA, recherche web par cellule, MCP |
| [promptfoo](https://github.com/promptfoo/promptfoo) | 29 174 | MIT | 02/01/27 | non relevé | Jeux d'évaluation de l'extraction et de la notation IA |
| [OB-Company-Enrichment-Firmographics](https://github.com/openbenchmarks-labs/OB-Company-Enrichment-Firmographics) | 4 | MIT | 24/12/26 | non relevé | Méthode de mesure champ par champ contre une vérité vérifiée à la main |

### 1.2 Pour les idées (reprise de code à éviter ou peu utile)

| Projet | Étoiles / licence | Ce qu'il fait mieux | Décision |
|---|---|---|---|
| [eracle/OpenOutreach](https://github.com/eracle/OpenOutreach) | 4 197 / Apache-2.0 | Boucle « décris ton produit, trouve, explique, apprends des retours » sur un fournisseur de données sous licence | Reprendre l'idée d'apprentissage sur accepté/refusé ; lire `LEGAL_NOTICE` avant tout code |
| [firecrawl/fire-enrich](https://github.com/firecrawl/fire-enrich) | 1 325 / MIT | Agents spécialisés par famille de champs | Aucun test trouvé : s'inspirer seulement ; dépend de Firecrawl |
| [clawnify/OpenProspector](https://github.com/clawnify/OpenProspector) | 74 / MIT | Cascade BYOK avec ordre des fournisseurs réglable | Ordre réglable et coût par fournisseur |
| [masteranime/enrichment-kit](https://github.com/masteranime/enrichment-kit) | 44 / MIT | Cascade avec coût et confiance par résultat | Idée seulement (aucun test trouvé) |
| [reply-team/jason-ai](https://github.com/reply-team/jason-ai) | 370 / MIT | Agents dans Claude Code, lecture des réponses | Confirme la valeur du MCP ; envoi automatique hors périmètre |
| [LaGrowthMachine/gtm-system](https://github.com/LaGrowthMachine/gtm-system), [getaero-io/gtm-eng-skills](https://github.com/getaero-io/gtm-eng-skills), [getcargohq/cargo-skills](https://github.com/getcargohq/cargo-skills) | 29 à 92 / MIT | « Skills » GTM pour assistants IA | Publier des skills Scoutra au-dessus du serveur MCP |
| [LeadMagic n8n](https://github.com/LeadMagic/leadmagic-n8n) et MCP | 7 à 12 / MIT | Nœud n8n officiel publié | Modèle de structure pour `n8n-nodes-scoutra` |
| [debpalash/OpenGTM](https://github.com/debpalash/OpenGTM), [BraaMohammed/bricks](https://github.com/BraaMohammed/bricks), [texauhq/texau](https://github.com/texauhq/texau), [openenrich](https://github.com/openenrich/openenrich), [Samyrrrrrr990/openleads](https://github.com/Samyrrrrrr990/openleads) | 16 à 270 / **AGPL** | Cascades complètes, « preuve » par champ (openleads : technos depuis le DNS public) | **Aucun code** |
| [zinggAI/zingg](https://github.com/zinggAI/zingg) | 1 288 / **AGPL** | Résolution d'entités | Aucun code ; Splink à la place |
| [dedupeio/dedupe](https://github.com/dedupeio/dedupe) | 4 541 / MIT | Apprentissage actif | Dernier push 07/2025 : préférer Splink |
| [omkarcloud](https://github.com/omkarcloud/google-maps-scraper), [gosom](https://github.com/gosom/google-maps-scraper) et autres scrapers Google Maps ; [kiryano/Scout](https://github.com/kiryano/Scout) (profils sociaux) | 400 à 8 000 / MIT ou AGPL | Volume | **Licence MIT ≠ usage licite** : conditions Google et réseaux sociaux. Exclus |

**Piège de licence trouvé** : [projectdiscovery/wappalyzergo](https://github.com/projectdiscovery/wappalyzergo) est MIT, mais son outil de mise à jour télécharge les empreintes de [enthec/webappanalyzer](https://github.com/enthec/webappanalyzer), sous **GPL-3.0** [C]. Les données embarquées sont donc douteuses pour un produit fermé : ne pas l'utiliser sans avis juridique. Écrire plutôt 30 à 50 règles maison (CMS, boutique, réservation, pixel, absence de HTTPS) [S : 30 à 50 suffisent aux signaux de vente].

### 1.3 Données ouvertes

| Source | État au 02/01/2027 | Licence / accès | Usage |
|---|---|---|---|
| [Overture Places](https://docs.overturemaps.org/guides/places/) | Version 2026-12-16 : 99 M de lieux, +9,7 % (surtout Foursquare) ; publication mensuelle [C] | CDLA-Permissive-2.0, Apache-2.0, CC0 selon la source | Base de l'index |
| Qualité annoncée par Overture | « doublons, fort taux de déchets, faible complétude » ; la confiance mesure l'existence, n'est pas comparable entre fournisseurs ; aucun attribut fusionné entre fiches rapprochées [C] | — | Justifie le rapprochement et le seuil côté Scoutra |
| Changements récents | `categories` supprimé en sept. 2026 (Scoutra lit déjà `taxonomy`) ; ordre du `bbox` modifié en déc. 2026 ([notes](https://docs.overturemaps.org/blog/2026/12/16/release-notes)) | — | Tester l'import sur 2026-12-16 |
| [FSQ OS Places](https://huggingface.co/datasets/foursquare/fsq-os-places) | Désormais accès sur inscription (« gated ») avec conditions à accepter [C] | Apache-2.0 + conditions | Inutile à part : déjà dans Overture |
| [GLEIF LEI](https://datahub.io/core/legal-entity-identifiers) | 3,5 M d'entités juridiques, environ 2 M actives | CC0 | Identifiant mondial et liens mère/filiale (plutôt grandes structures) |
| Wikidata | — | CC0 | Alias de marques, franchises [S] |
| Registres (SIRENE, Companies House), TED, BOAMP, SAM.gov | Voir `concurrents.md` §4 | Licences à relire | Signaux de création, marchés publics |
| Offres d'emploi (`JobPosting` JSON-LD des sites, flux publics d'ATS) | Aucun agrégateur open source notable trouvé | Conditions de chaque ATS à lire | Signal de recrutement |
| OpenStreetMap | — | ODbL | Reste hors des flux revendus |

## 2. Ce que disent utilisateurs et experts

### 2.1 Exactitude et rebonds
Tous les chiffres sont auto-déclarés ; beaucoup de messages et de comparatifs viennent de vendeurs. À lire comme ordre de grandeur.

- Synthèse Reddit (865 réponses, 95 fils, auteur tiers) : plaintes sur Apollo, ZoomInfo, RocketReach ; Prospeo et Findymail recommandés pour les rebonds ; plainte récurrente « les crédits brûlent sur des contacts périmés » ([Skip the Noise](https://skipthenoisemedia.com/reddit-rankings/b2b-contact-data), 2026) [C lu].
- Test d'un utilisateur, même cible, 4 bases : 5 à 14 % signalés invalides/risqués avant envoi, puis 0,8 à 3,1 % de rebonds ([r/Coldemailing](https://reddit.com/r/Coldemailing/comments/1vezuay/verified_4_b2b_data_vendors_against_the_same_icp), 2026) [C extrait].
- Apollo : rebonds de 8 à 13 % rapportés par des agences ([r/growmybusiness](https://reddit.com/r/growmybusiness/comments/1spv96y/apolloio_alternatives_with_better_data_quality_in), [r/GrowthHacking](https://reddit.com/r/GrowthHacking/comments/1teypme/apollo_data_quality_dropping_in_2026_our_bounce), 2026) [C extraits ; certains fils ressemblent à de la promotion].
- Poste périmé : la vérification d'e-mail ne dit pas si la personne est toujours là ([r/coldemail](https://reddit.com/r/coldemail/comments/1rpwq3v/apollo_has_210m_contacts_and_i_still_couldnt_find)) [C extrait].
- G2 : sur les 45 derniers avis Apollo (29/09 au 14/12/2026), 17 citent des données fausses ou des rebonds, 14 les crédits ou le prix, 18 la complexité ([agrégateur lié à un concurrent](https://amplemarketreviews.com/apollo-alternatives), 15/12/2026) [C lu, source intéressée].
- Hacker News : des adresses « valides » par SMTP qui n'atteignent pas la boîte ([fil du 19/02/2026](https://news.ycombinator.com/item?id=47075915), 2 points : signal faible) [C extrait].
- Bancs d'essai : presque tous publiés par des vendeurs, qui se classent premiers. [Synthèse de 10 études](https://findymail.com/blog/best-email-finder-tools) (29/10/2026, publiée par Findymail, donc intéressée) [C].
- Catch-all : aucun test SMTP ne peut confirmer l'adresse ([Autocloz](https://autocloz.com/blog/catch-all-email-deliverability), [Map Extract](https://mapextract.uk/blog/catch-all-microsoft-365-google-workspace), 2026) [C extraits, éditeurs].

### 2.2 Confiance, garanties, remboursement

| Offre | Promesse | Source |
|---|---|---|
| Findymail | Rebonds < 5 %, crédits rendus au-delà | [page](https://findymail.com/for-lead-generation) [C] |
| Anymail Finder | Débit seulement si vérifié ; crédit rendu si l'adresse rebondit | [comparatif du 26/10/2026](https://bebop.ai/compare/best-email-finder) [C extrait tiers] |
| Seamless.AI | Crédit rendu si l'adresse est détectée invalide | [aide](https://seamless.ai/customers/education/articles/credit-back-protection) [C] |
| Motive Leads | Rebond ou fiche fausse signalés sous 7 jours : crédits rendus | [aide](https://getmotiveleads.com/help/bounce-guarantee) [C] |
| La plupart | « Pas de résultat, pas de débit », mais rien après un rebond | [relevé](https://deployrocketship.com/press/lead-list-credit-refunds-for-bounced-emails) [C extrait] |

Questions que les acheteurs posent : d'où vient la donnée, vérifiée quand, que signifie « vérifié », que paie-t-on si c'est invalide ([SimpleVerifier, 01/11/2026](https://simpleverifier.com/blog/questions-to-ask-a-b2b-data-vendor)) [C extrait].

### 2.3 Délivrabilité et conformité
- Gmail, Yahoo, Outlook : SPF/DKIM/DMARC, désinscription en un clic pour les gros expéditeurs, spam < 0,3 % (viser 0,1 %) ; Google rejette davantage depuis nov. 2025 ([synthèse datée 10/2026](https://draftship.io/blog/email-sender-requirements)) [C extrait]. Le seuil « rebonds < 2 % » est un usage du métier, pas une règle publiée [S].
- Garante italien : **Lusha, 2 M€** (14/07/2026), collecte et revente de coordonnées sans base légale, RGPD appliqué à une société sans établissement dans l'UE ([ANSA](https://ansa.it/sito/notizie/topnews/2026/07/27/il-garante-privacy-sanziona-lusha-per-2-milioni-di-euro_439be31a-5cbf-4cc4-ba71-99410f3ff814.html), [analyse](https://csidia.com/note-operative/contatti-professionali-arricchiti-sanzione-garante)) [C].
- CNIL : Kaspr, 240 000 € (05/12/2024), [décision](https://cnil.fr/en/data-scraping-kaspr-fined-eu240000) ; injonction close le 04/03/2026 [C].
- CNIL, 16/10/2026 : les [adresses professionnelles devinées](https://cnil.fr/fr/reconstitution-adresses-professionnelles-quel-cadre) ne sont admises sur intérêt légitime que sous conditions (information rapide, opposition immédiate, éventuellement conservation seulement après un premier contact effectif) [C].

### 2.4 Attentes 2026-2027
Vérification au moment de l'usage ; plusieurs sources en cascade ; « pourquoi maintenant » (signal daté) plutôt que liste statique ; score explicable avec URL, date de dernière vérification, « non vérifié, ne pas deviner » ([LinkedIn](https://linkedin.com/posts/vn-son-thai_a-prospect-score-is-only-useful-if-an-sdr-activity-7520298234125299712-9zhO), [LinkedIn](https://linkedin.com/posts/lindajanineh_revops-gtmengineering-outbound-activity-7512874043319095297-FSQ9), [r/SaaS](https://reddit.com/r/SaaS/comments/1se3cqc/fixed_our_b2b_lead_generation_data_problem_went), 2026) [C extraits ; [S] que ce soit représentatif].

## 3. Recommandations, classées par impact

Effort : S (jours), M (1 à 2 semaines), L (plus) : estimations [S].

1. **Ne débiter que le vérifié (S/M).** États publics : `vérifié`, `probable` (catch-all), `non vérifié`, `invalide`. Débit plein seulement pour `vérifié` ou téléphone/site contrôlé ; tarif réduit ou nul sinon. Commencer par corriger la cascade qui débite `unverified`.
2. **Garantie « rebond = crédit rendu » (M).** Ingestion des rebonds (webhooks du fournisseur d'envoi, outils de campagne connectés, bouton « ça a rebondi / numéro faux », import CSV) ; remboursement idempotent au grand livre ; suppression `bounce` ; signalement en 14 jours, plafond anti-abus, preuve (code SMTP) pour les gros volumes. Promettre le remboursement, pas un taux tant qu'il n'est pas mesuré.
3. **Mesure de l'exactitude et tableau de bord qualité (M).** Jeu de référence vérifié à la main (200 fiches par pays/métier prioritaire, dont l'Afrique de l'Ouest) ; précision par champ, complétude, doublons, âge des données, taux de rebond par source et par statut. Lancer à chaque nouvelle version Overture et bloquer la mise en ligne si recul. Tableau interne d'abord, page publique ensuite.
4. **Qualité de l'index (M).** Seuil de confiance réglable par pays (calibré sur le jeu de référence), exclusion des catégories non commerciales, contrôle « site vivant » avant livraison, score de fiche = confiance + nombre de sources + coordonnées validées + ancienneté.
5. **Résolution d'entités (M puis L).** Étape 1 en TypeScript : normalisation (formes juridiques, accents), téléphone E.164, `pg_trgm` + distance géographique, règle franchise (même domaine, adresses différentes = établissements distincts). Étape 2 : Splink hors ligne à l'import (conteneur de traitement, pas dans l'application). Conserver la raison de chaque fusion et permettre de la défaire. Les oppositions doivent suivre une fiche après fusion.
6. **Fraîcheur et signaux issus des versions mensuelles (S/M).** Colonnes `first_seen_release` / `changed_at`, GERS et changelog : signaux « nouvel établissement », « nouveau site », « fermé ». Ne pas confondre « nouveau dans Overture » avec « vient d'ouvrir » (l'ajout d'un fournisseur crée de faux nouveaux) : recouper avec registre ou date de certificat. Revérifier à l'export toute donnée plus vieille que N jours et afficher « vérifié il y a X jours ».
7. **Vérification plus solide (M).** Liste jetable CC0 ; cache MX ; détection catch-all ; Reacher derrière une IP avec port 25 et DNS inverse (ou fournisseur tiers avec la clé du client) ; détection des passerelles d'entreprise ; aucun « vérifié » sur MX seul (déjà le cas, le garder). E-mails devinés : désactivés par défaut ; s'ils sont activés, appliquer les garanties CNIL du 16/10/2026.
8. **Preuve de source visible (S).** La table `evidence` existe : montrer sur chaque champ source, URL, date, licence ; export de la preuve ; page « d'où vient ma donnée » avec effacement. C'est l'argument contre les bases opaques (Lusha, Kaspr).
9. **Notation qui apprend (M).** Motif de refus dans « Aujourd'hui » et réponses obtenues → poids par organisation, déterministes et expliqués ; jeux d'évaluation (promptfoo) pour la part IA.
10. **Cascade pilotée par le rendement (M).** Ordre réglable, coût et taux de succès mesurés par fournisseur et par pays, arrêt au premier résultat **vérifié**, plafond par ligne.
11. **Signaux techniques maison (S/M).** DNS public (MX, fournisseur de messagerie, SPF/DMARC), site sans HTTPS, plateforme de boutique ou de réservation, offres d'emploi en JSON-LD, dans le respect de `robots.txt`.
12. **Entreprises similaires (M/L).** `pgvector` sur les résumés de sites ; vérifier que les offres d'hébergement et l'installation sous licence acceptent l'extension. Après les points 1 à 6.

### Reprises de code et audit
Avant tout ajout : skill `supply-chain-risk-auditor`, lecture du `LICENSE` au tag exact, version épinglée, mention dans `NOTICE`, aucune donnée téléchargée à l'exécution. Candidats : liste jetable (CC0), Splink (MIT, traitement séparé), tables de formes juridiques de cleanco ou rigour (MIT), structure du nœud n8n LeadMagic (MIT).

### À ne pas faire
- Code AGPL/GPL (OpenGTM, bricks, texau, openenrich, openleads, Zingg, sellbird, webappanalyzer et les données qui en dérivent).
- Aspirer Google Maps, LinkedIn, Meta, TikTok, même avec un outil MIT ; extensions qui collectent les coordonnées de profils (cas Kaspr).
- Constituer une base de personnes à revendre à partir de collecte sociale ou de courtiers (cas Lusha).
- Afficher « 95 % d'exactitude » sans définition, échantillon et date.
- Dire « vérifié » pour un catch-all, un MX seul ou une adresse devinée.
- Sonder en SMTP depuis l'IP d'envoi ou à haut débit.
- Envoi automatique de masse ou DM automatiques.

### Ordre conseillé [S]
Points 1, 8 et la liste jetable (rapides) ; puis 2 et 3 (indispensables à toute garantie) ; puis 4, 5, 6 ; le reste ensuite.
