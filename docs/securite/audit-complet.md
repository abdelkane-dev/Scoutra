# Audit de sécurité complet de Scoutra

Date : 26/12/2026 · Branche `ccr-e418a790-fxs8iz`, commit `c66bdc7` · Lecture seule (aucun fichier source modifié par l'auditeur).
Des modifications non commitées (38 fichiers au moment de la rédaction) sont apparues pendant l'audit, par un autre travail en cours : elles ne sont **pas** couvertes, et les numéros de ligne renvoient au commit `c66bdc7`.

## (a) Résumé et verdict

**Verdict : socle solide, mise en production possible après correction du constat haut et des constats moyens.**
Aucun constat critique. L'isolation multi-locataire (RLS forcée), le contrôle d'accès centralisé, la garde SSRF et la cryptographie sont bien faits. Les faiblesses sont surtout dans la conformité (effacement), la robustesse métier (crédits, opposition), la journalisation de sécurité et l'exploitation.

| Gravité | Nombre |
|---|---|
| Critique | 0 |
| Haute | 1 |
| Moyenne | 7 |
| Basse | 17 |

### Méthode et limites

| Outil | Résultat |
|---|---|
| Semgrep 1.190 (mode « important only ») | 530 fichiers, 340 règles, 295 alertes brutes, **0 retenue** après filtre sécurité / confiance / impact (surtout des règles i18n et style). `semgrep.dev` est bloqué par le réseau : règles prises sur les dépôts officiels `semgrep/semgrep-rules` et `trailofbits/semgrep-rules`. Pas de moteur Pro (pas d'analyse inter-fichiers). |
| `insecure-defaults` | Le pipeline automatique (outil Workflow) n'était pas disponible : audit fait à la main avec les 5 familles du corpus. |
| `sharp-edges` | Appliqué à crypto, licence, auth, safeFetch, crédits. |
| `supply-chain-risk-auditor` | 53 dépendances directes : 0 obsolète, 0 script d'installation, 32/53 avec provenance, 13 à éditeur unique. OSV, API GitHub et api.npmjs.org injoignables ; transitives non examinées par cet outil. |
| `pnpm audit` (lockfile complet, 570 paquets) | 1 critique, 4 hautes, 5 modérées, 1 basse (voir M6 et B17). |
| `differential-review` | Skill non lancé séparément : le code serveur a été relu directement. |
| Variantes | Recherche manuelle des autres occurrences de chaque bug. |
| Vérifié par exécution | Contournement du filtre de liens (B8), redirection ouverte (B1), garde SSRF (adresses et URL de test). |
| Vérifié par lecture seule | Tous les autres constats. Non reproduits sur une instance ; aucun test d'attaque en ligne. |

## (b) Constats priorisés

### Haute

| # | Où | Scénario d'exploitation | Correctif |
|---|---|---|---|
| H1 | `packages/crm/src/compliance.ts:206-260`, `apps/worker/src/campaign/search.ts` (`individual`) | Une personne physique (prospect B2C/C2C) demande l'effacement. Aucune coordonnée n'est collectée pour les particuliers, or la demande ne cherche que par email ou téléphone : 0 résultat, la demande passe « traitée / supprimée », et la fiche (nom, preuves, extraits) reste jusqu'à la purge. Il n'existe pas de suppression d'un prospect depuis le produit. | Permettre l'effacement par prospect (`DELETE /api/prospects/[id]`, `compliance:manage`) ou par nom / URL source, avec empreinte d'opposition sur la clé de dédoublonnage. Ne jamais afficher « traité » quand rien n'a été trouvé. |

### Moyenne

| # | Où | Scénario | Correctif |
|---|---|---|---|
| M1 | `apps/worker/src/campaign/process.ts:74` et `:301-309` | Le débit et `deliveredAt` sont commités, puis le worker tombe (ou la base échoue) pendant la rédaction. À la reprise, `pr.deliveredAt` fait sortir de la tâche : crédit consommé, prospect bloqué en `found`, sans score, canaux ni message, donc coordonnées jamais révélées. La branche de reprise ligne 309 est inatteignable. | Reprendre quand `status = 'found'` même si `deliveredAt` est posé (le débit est idempotent), ou faire le débit dans la transaction finale. Test de reprise après panne. |
| M2 | `process.ts:388-395` face à `compliance.ts:92-96` | Pendant le traitement (lecture du site + IA, plusieurs secondes), un utilisateur oppose le domaine : le prospect passe `suppressed`. La transaction finale réécrit `status='drafted'`, `rejectionReason=null` : l'opposition est annulée, le prospect réapparaît et redevient exportable. | Relire le statut `FOR UPDATE` avant livraison et avant l'écriture finale ; ne jamais écraser `suppressed`. Même contrôle sur la ligne 40 (`budget_exhausted`). |
| M3 | `packages/auth/src/auth.ts` (aucun `writeAudit`) | Connexions, échecs, changement de mot de passe, activation / désactivation de la 2FA, invitations, changement de rôle, retrait de membre : rien n'est journalisé. Un compte admin volé ajoute un complice puis efface sa trace : aucune preuve, aucune alerte. | Journal d'événements de sécurité (hooks Better Auth `after` + `databaseHooks`), sans secret ; alerte sur rafales d'échecs. |
| M4 | `docs/DEPLOIEMENT.md:114-120` | La procédure de sauvegarde écrit un `pg_dumpall` en clair dans `/opt/backups` (droits par défaut, lisible par tout compte local) : empreintes de mots de passe, jetons de session actifs, données prospects. Les demandes d'effacement ne sont pas rejouées à la restauration. | `umask 077`, chiffrement (`age`), copie hors serveur, rotation, rejouer les effacements après restauration. |
| M5 | `packages/auth/src/auth.ts:214-222` (`emailAndPassword`) | Pas de vérification contre les mots de passe compromis (exigé par ASVS niveau 2). Un mot de passe de 12 caractères déjà fuité est accepté ; la 2FA n'est pas exigée à la connexion. | Plugin `haveIBeenPwned` de Better Auth (k-anonymat) ou liste locale en mode licence hors ligne ; refuser aussi « scoutra » et l'email. |
| M6 | `.github/workflows/ci.yml:44`, `packages/connectors/package.json:14` | `domutils` (via `htmlparser2`) a des avis hauts de déni de service (< 4.1.0) : `pnpm audit --prod --audit-level high` fait échouer la CI, donc la livraison. Exploitabilité faible : seul le `Parser` en flux est utilisé. | `pnpm.overrides` `domutils >=4.1.0` (vérifier la compatibilité) ou montée de `htmlparser2`, puis tests du connecteur site. |
| M7 | `packages/config/src/env.ts:44`, `apps/web/src/server/campaigns.ts:18`, `apps/worker/src/campaign/deps.ts` (`createKeyring`), `packages/crypto/src/envelope.ts:140` | `SCOUTRA_MASTER_KEY_PREVIOUS` est validée mais jamais lue, et `rewrapSecret` n'est jamais appelé. L'exploitant qui fait tourner la clé après une fuite perd la lecture de toutes les clés API et coordonnées, sans erreur visible (exports avec cellules vides). | Charger l'ancienne clé dans le trousseau (web et worker), passer la variable dans `docker-compose.yml`, commande de ré-enveloppement, test de rotation. |

### Basse

| # | Où | Scénario | Correctif |
|---|---|---|---|
| B1 | `apps/web/src/lib/auth-client.ts:56-59` | `/login?next=/%09/evil.com` passe le filtre ; l'analyseur d'URL retire la tabulation et la connexion redirige vers `https://evil.com` (hameçonnage). | `new URL(next, location.origin).origin === location.origin`. |
| B2 | `auth.ts:238-245`, `apps/web/src/app/api/email/unsubscribe/route.ts:17-19` | Sans en-tête IP fiable (proxy qui empile sans `SCOUTRA_TRUSTED_PROXIES`), Better Auth met tout le monde dans un seul compteur : 5 requêtes par minute bloquent les connexions de tous. Sans proxy, l'IP est forgeable. La configuration Caddy documentée n'est pas concernée. | Refuser le démarrage en production sans proxy de confiance déclaré, ou le documenter comme obligatoire. |
| B3 | `auth.ts:52`, `:319` | 10 essais sur l'email d'une victime bloquent sa connexion 15 min, renouvelable. | Limite par couple email + IP, défi progressif, avertir la victime. |
| B4 | `apps/web/src/server/http.ts:57-63`, webhook ligne 29 | Corps envoyé en « chunked » : `req.text()` lit tout avant le contrôle de 64 Ko (mémoire). | Lecture en flux bornée, et `request_body max_size` dans Caddy. |
| B5 | `packages/config/src/env.ts:69` | `SCOUTRA_ENFORCE_ADMIN_2FA=false` est accepté en production alors qu'il est prévu « recette uniquement ». | Refuser en `NODE_ENV=production` (idem pour avertir sur `REQUIRE_EMAIL_VERIFICATION=false`). |
| B6 | `env.ts:37` | `NODE_ENV` absent = `development` : un worker lancé hors Docker journalise les liens d'email et ignore l'exigence HTTPS. | Défaut `production`. |
| B7 | `packages/core/src/ssrf/fetch.ts:74-91` | `x-goog-api-key` n'est pas retiré lors d'une redirection vers une autre origine. Non atteignable aujourd'hui (Google Places en POST, redirection refusée) : piège pour un futur appel GET. | Liste blanche des en-têtes conservés (`user-agent`, `accept`). |
| B8 | `packages/agents/src/drafting.ts:26` | Une page piégée fait écrire `evil-phish.com/login` (sans `http`) dans le brouillon : non filtré, et le client mail le rend cliquable. Testé. | Détecter aussi les domaines nus, emails et numéros non issus de l'expéditeur. |
| B9 | `api/messages/[id]/regenerate/route.ts:73`, `packages/crm/src/messages.ts:71` (variante de M2) | Un prospect en opposition peut recevoir un nouveau brouillon et passer « à envoyer ». | Refuser si `isOpposed(status)`. |
| B10 | `compliance.ts:94` | Opposer `example.com` ne supprime pas les fiches existantes de `shop.example.com` (les futures sont bien bloquées). | Appliquer aussi aux sous-domaines. |
| B11 | `packages/auth/src/access.ts:78`, `:173-175` | Licence expirée : le traitement RGPD (`compliance:manage`) est bloqué ; licence invalide : lectures et exports aussi, contrairement à l'intention écrite dans `license/src/evaluate.ts`. | Toujours autoriser effacement et opposition ; lecture en `invalid`. |
| B12 | `packages/license/src/keys.ts:10`, `apps/web/src/server/license.ts:22` | Aucune clé publique embarquée (toute licence de production est invalide) et `lastSeen` non transmis (recul d'horloge non détecté). | Embarquer la clé avant la 1re vente, persister la date maximale vue. |
| B13 | `auth.ts:283-297` (table `accounts`), `sessions` | Jetons OAuth Google stockés en clair (réglage par défaut) : une fuite de base ou de sauvegarde les expose. | `account.encryptOAuthTokens: true`. |
| B14 | `api/campaigns/[id]/stream/route.ts:49` | Un membre retiré ou une session révoquée continue de recevoir le flux jusqu'à 10 min. | Revérifier session et appartenance à chaque boucle. |
| B15 | `auth.ts:418-421` | Supprimer sa seule organisation puis en créer une autre redonne l'essai gratuit (coût IA). | Marquer l'essai consommé sur l'utilisateur. |
| B16 | `auth.ts:356` | Entre le déploiement et la création du premier compte, un inconnu peut s'inscrire en premier (compter puis créer, sans verrou). | Jeton d'installation à usage unique ou création par CLI. |
| B17 | `drizzle-kit > esbuild <=0.24.2`, `eslint > cross-spawn`, `minimatch` | Outils de développement seulement (cross-spawn : Windows). Non livrés. | Mises à jour ou `overrides`. |

Autres remarques (sans constat) : pas de `security.txt` ni de plan d'incident documenté (menace T41) ; images non signées et pas de SBOM (T45, T49) ; limites de débit en mémoire, multipliées par le nombre d'instances.

Ordre conseillé : M2, M1, H1, M6 (débloque la CI), M7, M4, M3, M5.

## (c) Grille ASVS 5.0 niveau 2 et OWASP LLM 2025

Les identifiants `SC-nn` sont propres à cet audit ; la colonne « chapitre » renvoie aux chapitres ASVS 5.0 (pas aux numéros d'exigence officiels, non vérifiables hors ligne). C = conforme, P = partiel, A = absent, NA = non applicable.

| ID | Chap. | Contrôle | Statut | Preuve |
|---|---|---|---|---|
| SC-01 | V1 | Requêtes SQL paramétrées, `sql.raw` interdit | C | `api/prospects/route.ts` (ilike échappé), `eslint.config.mjs` |
| SC-02 | V1 | Encodage de sortie HTML, pas de `dangerouslySetInnerHTML` | C | React ; aucune occurrence |
| SC-03 | V1 | Injection de formules CSV / XLSX | C | `crm/src/csv.ts:9`, `xlsx.ts:85` |
| SC-04 | V1 | Injection dans les requêtes externes (Overpass, regex) | C | `connectors/src/util.ts` (`escapeOverpass`, `escapeRegex`) |
| SC-05 | V1 | Liens issus de données limités à http(s) | C | `lib/safe-url.ts:2`, `util.ts` (`safeHttpUrl`) |
| SC-06 | V1 | SSRF : URL validée, DNS vérifié à la connexion, redirections | C | `core/src/ssrf/fetch.ts:42,160` (réserve B7) |
| SC-07 | V1 | Analyse sûre du contenu externe (bornes, pas de ReDoS) | P | `website.ts:73,89` ; dépendance M6 |
| SC-08 | V2 | Validation stricte des entrées (Zod, `.strict`) | C | `server/http.ts:71`, `server/query.ts:9` |
| SC-09 | V2 | Validation des charges de tâches | C | `queue/src/tenant-jobs.ts:126,147` |
| SC-10 | V2 | Transitions d'état contrôlées | P | `messages.ts` (table) ; B9, M2 |
| SC-11 | V2 | Atomicité et idempotence des opérations financières | P | `db/src/wallet.ts`, `billing-events.ts` ; M1 |
| SC-12 | V2 | Quotas métier et anti-abus | C | `campaign-lifecycle.ts`, `crm/src/limits.ts:8` |
| SC-13 | V2 | Limites de débit | P | `http.ts`, `rate-limit.ts:6` (mémoire) ; B2 |
| SC-14 | V2 | Refus des recherches visant une personne | P | `core/src/named-person.ts` (heuristique) |
| SC-15 | V3 | CSP stricte à nonce | P | `proxy.ts:12-16` (`style-src 'unsafe-inline'`) |
| SC-16 | V3 | HSTS, nosniff, Referrer-Policy, anti-cadrage | C | `proxy.ts:33-42` |
| SC-17 | V3 | Cookies HttpOnly, Secure, SameSite | C | `auth.ts:235,248` |
| SC-18 | V3 | Protection CSRF (origine) | C | `http.ts:40`, `auth.ts:232-234` |
| SC-19 | V3 | Redirections sûres | P | B1 |
| SC-20 | V3 | Pas de CORS permissif | C | Aucun en-tête `Access-Control-Allow-*` |
| SC-21 | V4 | Route refusée par défaut (`action` obligatoire) | C | `http.ts:153` |
| SC-22 | V4 | Type de contenu et taille du corps | P | `http.ts:56,135` ; B4 |
| SC-23 | V4 | Webhook signé, anti-rejeu, idempotent | P | `payments.ts:82`, `webhook/route.ts:27` ; aucun prestataire branché |
| SC-24 | V4 | Réponses d'API non mises en cache | C | `http.ts:11` |
| SC-25 | V4 | Flux temps réel autorisés et bornés | P | `streams.ts:17` ; B14 |
| SC-26 | V5 | Téléversement de fichiers | NA | Aucun téléversement |
| SC-27 | V5 | Téléchargements : nom assaini, type, `nosniff` | C | `api/exports/route.ts:148` |
| SC-28 | V6 | Longueur des mots de passe (12 à 128), sans règles de composition | C | `auth.ts:216` |
| SC-29 | V6 | Refus des mots de passe compromis | A | M5 |
| SC-30 | V6 | Hachage argon2id | C | `auth/src/password.ts:7` |
| SC-31 | V6 | Anti force brute | P | `auth.ts:303-325` ; B2, B3 |
| SC-32 | V6 | 2FA TOTP disponible et vérifiée par session | C | `auth.ts` (`session.create.before`, `trustDeviceMaxAge: 0`) |
| SC-33 | V6 | 2FA exigée pour les actions sensibles | P | `access.ts` ; désactivable (B5), pas exigée à la connexion |
| SC-34 | V6 | Vérification d'email et réinitialisation sûres | C | `auth.ts:216-226` |
| SC-35 | V6 | Aucun compte ni secret par défaut | C | `config/src/secrets.ts:22`, `init-secrets.sh` ; réserve B16 |
| SC-36 | V6 | Notification à l'utilisateur des événements du compte | A | Aucun email de changement de mot de passe ou de 2FA |
| SC-37 | V7 | Expiration de session (inactivité et durée absolue) | P | `auth.ts:248` : 7 jours glissants, pas de maximum absolu |
| SC-38 | V7 | Révocation à la réinitialisation et à l'activation 2FA | C | `auth.ts:220`, `migrations/0016` |
| SC-39 | V7 | Liste et fermeture des sessions par l'utilisateur | P | API Better Auth disponible ; interface non vérifiée |
| SC-40 | V7 | Jetons de session protégés au repos | P | Stockés en clair en base (défaut) ; rôle `scoutra_auth` séparé |
| SC-41 | V8 | Matrice rôle / action centralisée, refus par défaut | C | `access.ts`, `server/session.ts:66` |
| SC-42 | V8 | Isolation multi-locataire (RLS FORCE) | C | `migrations/0001_security.sql:30+`, `db/src/tenant.ts:22` |
| SC-43 | V8 | Rôle base sans BYPASSRLS, vérifié au démarrage | C | `db/src/client.ts:45`, `worker/src/main.ts:20` |
| SC-44 | V8 | Accès objet par propriétaire (IDOR) | C | `crm/src/prospects.ts` (`visibleIds`), `tasks.ts`, `server/campaigns.ts` |
| SC-45 | V8 | Intégrité inter-locataire des clés étrangères | C | `schema/tenant.ts` (FK composites) |
| SC-46 | V8 | Console opérateur séparée, 2FA, fonctions gardées | C | `session.ts:80`, `migrations/0013_operator.sql:77` |
| SC-47 | V8 | Organisation suspendue bloquée partout | C | `session.ts`, `tenant-jobs.ts`, `auth.ts` |
| SC-48 | V9 | Jetons autoportés : algorithme fixé, signature, format strict | C | `license/src/token.ts:17,90` ; désinscription HMAC `notify.ts` |
| SC-49 | V9 | Expiration des jetons | P | Licence oui (B12) ; lien de désinscription sans expiration (portée limitée) |
| SC-50 | V10 | OAuth : liaison de comptes sûre | C | `auth.ts:260` (liaison implicite désactivée) |
| SC-51 | V10 | Jetons OAuth chiffrés | A | B13 |
| SC-52 | V11 | AEAD, IV aléatoire, AAD liée à l'organisation | C | `crypto/src/envelope.ts:13,67,80` |
| SC-53 | V11 | Dérivation de clé et aléa sûrs, comparaison à temps constant | C | `envelope.ts:71`, `hash.ts:33` |
| SC-54 | V11 | Rotation des clés | A | M7 |
| SC-55 | V11 | Clé de signature de licence hors dépôt | C | `.gitignore`, aucune clé privée trouvée dans l'historique |
| SC-56 | V12 | TLS en entrée | C | Caddy documenté, `env.ts` (HTTPS obligatoire) |
| SC-57 | V12 | TLS des communications internes | P | Postgres en clair sur réseau Docker ; imposer `sslmode` si base externe |
| SC-58 | V12 | Certificats sortants vérifiés | C | `fetch.ts` (TLS Node par défaut) |
| SC-59 | V13 | Secrets hors code, refus de démarrer si faibles | C | `env.ts`, `secrets.ts`, gitleaks en CI |
| SC-60 | V13 | Conteneurs durcis, réseaux internes, ports minimaux | C | `docker-compose.yml:9-10,130,160-162` |
| SC-61 | V13 | Pas de débogage ni d'informations de version en production | C | `next.config.ts:5-6`, `proxy.ts:14` |
| SC-62 | V13 | Défauts sûrs | P | B5, B6 |
| SC-63 | V14 | Coordonnées chiffrées et divulgation minimale | C | `api/prospects/[id]/route.ts:83` |
| SC-64 | V14 | Accès aux coordonnées journalisé | C | même fichier (`contacts_viewed`) |
| SC-65 | V14 | Conservation limitée et purge | C | `crm/src/retention.ts:123` |
| SC-66 | V14 | Droits des personnes (effacement, opposition) | P | H1, M2, B10, B11 |
| SC-67 | V14 | Suppression / export du compte utilisateur | A | Aucune route ni option `deleteUser` |
| SC-68 | V14 | Sauvegardes chiffrées | A | M4 |
| SC-69 | V15 | Dépendances auditées, lockfile figé | P | `ci.yml:44`, `Dockerfile:11` ; M6, B17 |
| SC-70 | V15 | Scripts d'installation bloqués, images par digest, actions épinglées | C | `pnpm-workspace.yaml`, `Dockerfile:3`, `ci.yml` |
| SC-71 | V15 | Pas de code malveillant ni porte dérobée repérés ; télémétrie coupée | C | `auth.ts` (`telemetry: false`) |
| SC-72 | V15 | SBOM et signature des images | A | |
| SC-73 | V15 | Concurrence maîtrisée (verrous) | P | `wallet.ts`, `lockOrgQuotas` ; M2, B16 |
| SC-74 | V16 | Erreurs sans détail technique | C | `http.ts:17-35` |
| SC-75 | V16 | Journaux sans secret ni donnée personnelle | P | OK en production ; `email.ts:27` en développement (B6) |
| SC-76 | V16 | Journalisation des événements de sécurité | A | M3 |
| SC-77 | V16 | Journal d'audit en ajout seul | C | `0001_security.sql` (SELECT, INSERT), trigger `0013` |
| SC-78 | V16 | Supervision et alertes | A | Santé seulement (`/api/health`, console opérateur) |
| SC-79 | V17 | WebRTC | NA | |
| LLM01 | LLM | Injection de prompt | P | `agents/src/policy.ts:9,39`, `enrichment.ts:29`, schémas stricts ; B8. Aucun outil donné au modèle |
| LLM02 | LLM | Divulgation d’informations sensibles | P | `policy.ts:25` (secrets retirés) ; les champs de contact chiffrés ne sont pas envoyés, mais le texte brut du site (qui peut contenir emails et téléphones) part chez le fournisseur : à déclarer dans l’accord de sous-traitance |
| LLM03 | LLM | Chaîne d'approvisionnement | P | SDK épinglés par lockfile ; mode licence : modèle du client non maîtrisé |
| LLM04 | LLM | Empoisonnement des données / modèle | NA | Aucun entraînement ni mémoire alimentée |
| LLM05 | LLM | Traitement non sûr des sorties | P | `anthropic.ts:63`, `drafting.ts:134` ; texte brut ; B8 |
| LLM06 | LLM | Autonomie excessive | C | Aucun outil, aucun envoi ; validation humaine |
| LLM07 | LLM | Fuite du prompt système | C | Aucun secret dans les prompts |
| LLM08 | LLM | Faiblesses vecteurs / embeddings | NA | Pas de RAG vectoriel |
| LLM09 | LLM | Désinformation | P | Consigne « n'invente rien », relecture humaine ; aucun contrôle factuel automatique |
| LLM10 | LLM | Consommation non bornée | C | `maxOutputTokens`, `costModeFor` (`billing/src/guard.ts:6`), 3 régénérations, quotas |

## (d) Règles du CLAUDE.md du porteur

Le fichier contient moins de 60 règles strictement de sécurité ; toutes celles qui touchent la sécurité, les données ou la livraison sont listées.

| # | Règle | Statut |
|---|---|---|
| 1 | Lire CLAUDE.md, docs et mémoire avant d'agir | Appliqué (basemind indisponible dans cette session) |
| 2 | Garder la stack existante, pas de migration sans accord | Appliqué |
| 3 | Revue de sécurité après chaque étape importante | Appliqué (`docs/securite/revue-*.md`, présent audit) |
| 4 | `differential-review` sur un diff / PR | Partiel dans cet audit (relecture directe) |
| 5 | `insecure-defaults` sur config, auth, secrets | Appliqué (manuel) : B5, B6 |
| 6 | `sharp-edges` sur API et crypto | Appliqué : M7, B7 |
| 7 | Bug trouvé : chercher les variantes | Appliqué : B7, B9, B2 |
| 8 | Analyse statique semgrep / codeql | semgrep fait ; CodeQL non lancé |
| 9 | Nouvelle dépendance : audit supply-chain | Appliqué ; couverture partielle (réseau) |
| 10 | Skill ou plugin tiers : `skillspector` et accord avant installation | Aucun installé par cet audit |
| 11 | Jamais de secrets en dur, `.env` ignoré par git | Conforme (`.gitignore:11-12`, gitleaks) |
| 12 | Ne jamais afficher les valeurs d'un `.env` | Conforme |
| 13 | Tests d'attaque uniquement sur localhost | Conforme (aucun test en ligne) |
| 14 | Valider les entrées | Conforme |
| 15 | Gérer les erreurs | Conforme ; M1 pour la reprise |
| 16 | Contrôle d'accès sur chaque route | Conforme (`apiRoute`) ; routes Better Auth et santé gardées à part |
| 17 | Pas de requêtes SQL concaténées | Conforme |
| 18 | Données métier via `withTenant`, RLS forcée | Conforme |
| 19 | Organisation active issue de la session | Conforme |
| 20 | Nouvelle table : RLS, politique, privilèges, `TENANT_TABLES` | Conforme (test dédié) |
| 21 | URL externes : `safeFetch()` uniquement | Conforme ; `internal` réservé aux services configurés (`connectors/src/http.ts:35`) |
| 22 | Tâches : `publish()` / `work()` | Conforme |
| 23 | Interdits lint : `sql.raw`, `dangerouslySetInnerHTML`, import direct de `pg` / `drizzle-orm` | Conforme dans les applications (`db/src/listener.ts` est dans `packages/db`) |
| 24 | Pas d'aspiration de particuliers ni d'envoi automatique | Conforme ; voir H1 pour leur effacement |
| 25 | Connecteurs : statut légal et pays déclarés | Conforme (manifestes) |
| 26 | Code repris sous MIT / Apache-2.0 seulement | Non vérifié (audit de licences hors périmètre) |
| 27 | Rien de simulé présenté comme réel | Non vérifié dans cet audit |
| 28 | Tests lancés avant chaque commit | Non rejoué ici ; CI en place, mais elle échouera sur M6 |
| 29 | Jamais de déploiement ni de publication sans accord | Conforme (rien déployé ni commité) |
| 30 | Gros changement sur une branche dédiée, commits petits | Conforme |
| 31 | Documentation à jour | Partiel : rotation de clé documentée par variable mais inopérante (M7) |
| 32 | Enregistrer l'avancement (decisions, PROGRESS) | À faire par `docs-memory` après correction |
| 33 | Performance mobile, `prefers-reduced-motion`, `motion` | Hors périmètre sécurité |
