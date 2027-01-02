# Scoutra — Centre de contrôle (console opérateur)

Date : 02/01/2027. Statut : **proposition à valider** (rien n'est codé à partir de ce document).
Fiabilité : **[C]** lu en recherche sur une page publique (souvent un extrait : à revérifier avant tout engagement) ; **[S]** jugement ou connaissance non revérifiée ; **[À mesurer]** seuil de départ sans donnée Scoutra.

## 0. En bref

- **Un seul centre**, à `/operator`, 12 catégories, une file d'alertes, un journal chaîné. Pas 30 tableaux de bord.
- **Lecture seule par défaut** ; toute écriture exige une élévation courte, un motif, et laisse une trace.
- **Chaque système publie vers le centre** (événements, battements de cœur, inventaire). Un système muet est lui-même une alerte.
- **Le centre ne donne jamais** : console SQL, shell, accès au socket Docker, affichage d'un secret, lecture des prospects d'un client.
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

## 2. Architecture cible

### 2.1 Patron d'interface
- **Barre latérale** : catégorie → sous-catégorie, ordre fixe, compteur d'alertes par catégorie.
- **Bandeau permanent** : environnement, version, état global (Normal / Dégradé / Incident), mode (Lecture / Élevé avec compte à rebours), alertes P1.
- **Trois niveaux** : liste → fiche → preuve (événements bruts). Depuis toute alerte : « ce qui a changé dans l'heure précédente ».
- **Recherche globale** (Ctrl+K) : organisation, utilisateur, identifiant de tâche, de requête, IP hachée.
- Chaque écran affiche la **fraîcheur** de ses données ; « inconnu » n'est jamais affiché en vert.
- Temps réel par SSE. Mobile : lecture, accusé d'alerte et coupe-circuits seulement.

Niveaux d'action : **L** lecture ; **E** élévation (écriture + motif) ; **S** sensible (passkey revérifiée + motif) ; **2** sensible à double validation (ou délai, voir §3.4).
Existant aujourd'hui : organisations, crédits, formules, suspension, santé, journal opérateur, licences (en cours).

### 2.2 Arborescence

#### 1. Vue d'ensemble
| Écran | Affiche | Actions |
|---|---|---|
| 1.1 État | Feu global, SLO et budget restant, 4 signaux, services muets | L |
| 1.2 À traiter | File unique : alertes, approbations en attente, demandes de personnes proches de l'échéance, support ouvert | accuser, assigner, reporter (E) |
| 1.3 Ce qui a changé | Fil en direct : déploiements, réglages, drapeaux, rôles, migrations, inventaire | filtrer, marquer « attendu » (E) |

#### 2. Plateforme (l'application)
| Écran | Affiche | Actions |
|---|---|---|
| 2.1 Services | Web, worker, répartiteur, planificateurs : battement, version, redémarrages | L |
| 2.2 API et MCP | Appels, latences, erreurs par route ; clés les plus actives ; limites atteintes | révoquer une clé (S), abaisser une limite (E) |
| 2.3 Erreurs | Erreurs groupées par empreinte, première/dernière occurrence, version | résoudre, ignorer avec échéance (E) |
| 2.4 SLO | Objectifs, budget consommé | modifier un objectif (S) |
| 2.5 Drapeaux et coupe-circuits | Inscriptions, missions, envois, webhooks, IA, API publique, maintenance | couper (S), rétablir (S) |

#### 3. Clients
| Écran | Affiche | Actions |
|---|---|---|
| 3.1 Organisations | Liste et fiche (existant) + santé, dernières alertes | suspendre / réactiver (S, existant) |
| 3.2 Utilisateurs | Rôles, 2FA, sessions, dernière connexion (empreintes) | fermer les sessions (S), imposer une réinitialisation (S) |
| 3.3 Essais et abus | Essais en cours, signaux d'essais répétés, inscriptions en rafale | geler un essai (E), bloquer (S) |
| 3.4 Support | Demandes, historique, lien vers la fiche | répondre, clore (E) |

Pas d'impersonation en première version. Si elle devient nécessaire : lecture seule, 30 min, accord du client, bandeau visible, double journal.

#### 4. Facturation et crédits
| Écran | Affiche | Actions |
|---|---|---|
| 4.1 Abonnements | Formules, échéances, renouvellements manuels | assigner, renouveler, résilier (S, existant) |
| 4.2 Crédits | Soldes, grand livre, consommations | octroyer (S, plafonds existants ; **2** au-delà d'un seuil) |
| 4.3 Paiements | Événements prestataire, webhooks refusés, rapprochement | rejouer un événement (S) |
| 4.4 Marge | Revenu face au coût IA et sources par organisation | L, export |
| 4.5 Licences | Licences émises, expiration, révocation | émettre / révoquer (**2**) ; la clé privée reste hors serveur |

#### 5. Données et index
| Écran | Affiche | Actions |
|---|---|---|
| 5.1 Index de lieux | Version, volume, fraîcheur, dernier import, erreurs | relancer un import (S) |
| 5.2 Volumes et qualité | Lignes par table, doublons, échecs de vérification (agrégats) | L |
| 5.3 Conservation et purge | Dernière purge, organisations en retard | lancer la purge (S) |
| 5.4 Migrations | Appliquées, attendues, écart de schéma | L (jamais de migration depuis le web) |

#### 6. Agents et IA
| Écran | Affiche | Actions |
|---|---|---|
| 6.1 Missions et exécutions | En cours, échecs, durées, reprises | mettre en pause, relancer (E) |
| 6.2 Coûts et budgets | Jetons et coût par fournisseur, modèle, organisation | plafond global et par org (S), couper un fournisseur (S) |
| 6.3 Fournisseurs | Latence, erreurs, refus, mode dégradé | basculer le fournisseur (S) |
| 6.4 Garde-fous | Sorties rejetées par schéma, liens filtrés, suspicions d'injection | marquer faux positif (E) |

#### 7. Intégrations
| Écran | Affiche | Actions |
|---|---|---|
| 7.1 Connecteurs sources | Santé, disjoncteurs (remontés par le worker), coût, **statut légal et pays** | désactiver pour tous (S) |
| 7.2 Connexions clients | Dernier succès, erreurs, pauses (sans jeton) | mettre en pause (E) |
| 7.3 File et bus | Tâches par file et état, âge, échecs, livraisons du bus | rejouer, abandonner (E ; en masse S) |
| 7.4 Webhooks sortants et entrants | Livraisons, désactivations, signatures refusées | réactiver, désactiver (E) |
| 7.5 Emails | Envois, rebonds, plaintes, état SPF/DKIM/DMARC | suspendre les emails (S) |

#### 8. Sécurité
| Écran | Affiche | Actions |
|---|---|---|
| 8.1 Alertes | P1/P2/P3, preuves, runbook, historique | accuser, résoudre, faux positif (E) |
| 8.2 Incidents | Chronologie, gravité, décisions, organisations touchées, échéance de notification (72 h RGPD si applicable) | ouvrir, ajouter, clore avec retour d'expérience (E) |
| 8.3 Menaces | Force brute, bourrage d'identifiants, extraction par API, exports massifs, attaques bloquées | bloquer / débloquer une IP ou une clé avec durée (S) |
| 8.4 Connexions et sessions | Réussites, échecs, nouveaux appareils, sessions actives | révoquer (S) |
| 8.5 Accès | Opérateurs, rôles, passkeys, élévations, comptes dormants, SECURITY DEFINER et rôles de base | retirer (S), donner (**2**) |
| 8.6 Intégrité | Écart image / fichiers / configuration / rôles et politiques RLS ; processus, ports, conteneurs **non prévus** | accepter la nouvelle référence (**2**) |
| 8.7 Secrets | Présence, âge, dernière rotation, résultats gitleaks. **Jamais la valeur** | planifier / suivre une rotation (L ; l'exécution se fait en CLI) |
| 8.8 Vulnérabilités | CVE des dépendances et images, gravité, exploitabilité, échéance | accepter un risque avec motif et date de fin (S) |

#### 9. Infrastructure
| Écran | Affiche | Actions |
|---|---|---|
| 9.1 Serveur | CPU, mémoire, disque, charge, horloge, mises à jour système, redémarrage requis | L |
| 9.2 Conteneurs | Image et empreinte, santé, redémarrages, limites, durcissement réel | L |
| 9.3 Base | Connexions, requêtes lentes, verrous, taille, autovacuum, réplication | annuler une requête de l'application (S) |
| 9.4 File pg-boss | Profondeur, débit, plus ancienne tâche | L (actions en 7.3) |
| 9.5 Stockage et sauvegardes | Dernière sauvegarde, taille, chiffrement, copie distante, **dernier test de restauration** | déclarer un test (E) |
| 9.6 Réseau | Ports publiés, certificats et expiration, DNS, refus safeFetch | L |

#### 10. Conformité
| Écran | Affiche | Actions |
|---|---|---|
| 10.1 Demandes des personnes | Échéances, état, organisations concernées (sans identité en clair) | relancer (E) |
| 10.2 Oppositions | Volume, échecs d'application | L |
| 10.3 Règles pays et sources | Statut légal, pays autorisés, version des règles | activer / désactiver (**2**) |
| 10.4 Registre et preuves | Traitements, sous-traitants, durées, inventaire des journaux (ASVS 16.1.1) | exporter (E) |

#### 11. Journal et audit
| Écran | Affiche | Actions |
|---|---|---|
| 11.1 Journal opérateur | Qui, quoi, quand, motif, avant/après | filtrer, exporter (E) |
| 11.2 Journal plateforme | Tous les événements normalisés | idem |
| 11.3 Intégrité du journal | État de la chaîne, dernière ancre externe | vérifier maintenant (L) |

#### 12. Réglages et accès
| Écran | Affiche | Actions |
|---|---|---|
| 12.1 Mon compte | Mes passkeys, sessions, élévations | ajouter / retirer une passkey (S) |
| 12.2 Alertes et canaux | Email, Slack, webhook, horaires calmes, maintenance | modifier (S), envoyer un test (E) |
| 12.3 Règles de détection | Seuils, état, taux de faux positifs | modifier (S ; désactiver une règle P1 : **2**) |
| 12.4 Paramètres | Réglages non secrets, référence attendue | modifier (S) |
| 12.5 Approbations | Demandes en attente et passées | approuver, refuser, annuler |

## 3. Accès et sécurité du centre

### 3.1 Porte d'entrée
- SaaS seulement, comme aujourd'hui (`requireOperator`, 404 en licence, 2FA, mot de passe seul, revérification SQL).
- Nom d'hôte séparé (`ops.…`), cookie propre, **non exposé à Internet** : VPN (WireGuard) ou liste d'IP au proxy, puis revérification dans l'application.
- **Passkey obligatoire**, deux par opérateur. Attention : le hook `session.create.before` refuse aujourd'hui les passkeys ; l'extension Better Auth passkey demande de l'adapter, avec `userVerification` exigée et tests de contournement (cf. revue opérateur C1).
- Session : 15 min d'inactivité, 8 h au maximum, une seule active par défaut, email à chaque nouvelle connexion.
- CSP stricte, aucun script tiers, `no-store`, contrôle d'origine (existant).

### 3.2 Rôles (refus par défaut)
`observateur` (L) · `support` (3, 10.1) · `finance` (4) · `sécurité` (8, 11) · `exploitant` (2, 6, 7, 9) · `propriétaire` (accès, réglages). Rôle attribué en CLI comme aujourd'hui pour le premier ; les suivants dans 8.5 avec double validation.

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
| `apiRoute` (point unique) | compteurs par route, latence, 401/403/429, erreurs, action refusée | 2.2, 2.3, 8.3 |
| Better Auth / `security.ts` (`security_events`, écrit mais sans écran) | `authn_*`, 2FA, mot de passe, sessions, rôles | 8.4, 8.5 |
| `audit_log` d'organisation | actions sensibles (exports, clés, connexions) : code seulement | 3.1, 8.3 |
| `operator_audit_log` | toute lecture et écriture opérateur | 11.1 |
| `queue` (`publish`/`work`) | début, fin, échec, durée, âge | 7.3, 9.4 |
| Répartiteur d'événements, webhooks | livraisons, abandons, désactivations | 7.3, 7.4 |
| Moteur de synchronisation, connecteurs, `CircuitBreaker` | santé, état du disjoncteur, quotas | 7.1, 7.2 |
| `packages/ai`, agents, missions | `usage_events` (existant), refus, sorties rejetées | 6 |
| Crédits, abonnements, paiements | mouvements, webhooks refusés, écart de solde | 4, 8.1 |
| `safeFetch` | cibles refusées (SSRF) | 8.3, 9.6 |
| Webhooks entrants | signature invalide, rejeu | 7.4, 8.3 |
| MCP et API v1 | clé, outil, volume lu | 2.2, 8.3 |
| Licence, rotation de clés, purge, index, sauvegarde | état et résultat de chaque exécution | 4.5, 5, 8.7, 9.5 |
| Démarrage de chaque processus | version, empreinte de configuration (noms + HMAC des valeurs), migrations | 1.3, 8.6 |
| CI / livraison | déploiement, commit, SBOM, résultat d'audit | 1.3, 8.8 |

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

## 6. Plan d'implémentation

| Lot | Back-end | Front-end | Terminé quand |
|---|---|---|---|
| **L0 Porte blindée** (P0) | passkeys opérateur, sessions courtes, élévation, limite IP, rôles, CLI bris de glace | écran de connexion, bandeau Lecture/Élevé, dialogue de confirmation | aucune écriture sans élévation ; tests de contournement verts |
| **L1 Journal unifié** (P0) | `platform_events` chaîné, `app_platform_emit`, branchement `apiRoute`/auth/queue/opérateur, ancre externe | navigation 12 catégories (écrans vides marqués « à venir »), 11.1–11.3, 1.3 | modification manuelle d'une ligne détectée |
| **L2 Voir et être prévenu** (P0) | battements, agrégats, alertes, déduplication, email + webhook/Slack, Uptime Kuma externe, coupe-circuits | 1.1, 1.2, 2.1–2.3, 2.5, 7.3, 8.1, 12.2 | worker arrêté ou serveur éteint signalé en < 5 min |
| **L3 Détection** (P1) | règles §4.5, blocages, connexions et sessions, incidents | 8.2–8.5, 12.3 | chaque règle a un test et un runbook |
| **L4 Intégrité et infra** (P1) | collecteur hôte, référence attendue, CVE, sauvegardes, secrets (âge) | 8.6–8.8, 9 | un port ou conteneur ajouté à la main lève une alerte |
| **L5 Métier** (P1) | agrégats clients, coûts, marge, connecteurs, IA ; reprise des écrans existants | 3, 4, 5, 6, 7 | plus besoin de SQL manuel pour le support |
| **L6 Gouvernance** (P2) | approbations / exécution différée, conformité, SLO et budgets, CrowdSec, OpenTelemetry | 2.4, 10, 12.4–12.5 | action **2** impossible en un seul geste |

Ordre : L0 → L1 → L2 avant la mise en production ouverte ; L3–L4 dès les premiers clients ; L5 en continu ; L6 avec la deuxième personne. L0 et L1 touchent l'authentification et la base : revue de sécurité après chacun.

Prérequis de l'audit du 26/12/2026 : le statut de correction de chaque constat est à vérifier avant L2 (notamment sauvegardes chiffrées M4 et rotation de clé M7, que le centre affichera).

## 7. Questions à trancher
1. Accès au centre : VPN (recommandé) ou liste d'IP ?
2. Canal d'alerte principal en plus de l'email : Slack, Telegram, SMS ?
3. Écran de santé en mode licence : oui ou non ?
4. Durée de conservation du journal plateforme ?
5. Où héberger la sonde externe et les ancres du journal (deuxième petit serveur) ?
