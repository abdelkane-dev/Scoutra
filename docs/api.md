# Scoutra — contrat de l'API (pour l'interface)

Toutes les routes sont sous `/api`, en JSON, avec la session Better Auth (cookie HttpOnly).
L'organisation est TOUJOURS l'organisation active de la session (jamais un paramètre).

## Conventions communes

- **Erreurs** : `{"error": {"code": "...", "message": "texte traduit"}}` (+ `issues` pour
  `invalid_input`). Codes : `unauthenticated` 401, `forbidden` 403, `two_factor_required` 403,
  `organization_suspended` 403, `not_found` 404, `invalid_input` 400, `conflict` 409, `insufficient_credits` 402,
  `quota_exceeded` 429, `rate_limited` 429, `read_only` 423 (licence en lecture seule),
  `internal` 500.
- **Mutations** (POST/PUT/PATCH/DELETE) : en-tête `Origin` de l'application obligatoire
  (le navigateur l'envoie) et `Content-Type: application/json`, corps ≤ 64 Ko.
- **Permissions** : l'interface masque ce que `GET /api/me` ne liste pas dans
  `organization.permissions`, mais le serveur revérifie toujours.
- Dates en ISO 8601 UTC ; identifiants en UUID.

## Session, rôles, profil

### `GET /api/me`

```json
{
  "user": {
    "id": "uuid",
    "email": "a@b.c",
    "name": "Awa",
    "emailVerified": true,
    "twoFactorEnabled": false,
    "platformRole": null,
    "platformOperator": false
  },
  "mode": "saas",
  "organization": {
    "id": "uuid",
    "role": "manager",
    "countryCode": "SN",
    "accountType": "sme",
    "sectors": ["f_construction"],
    "onboardingComplete": true,
    "permissions": ["org:read", "campaign:write", "..."],
    "twoFactorRequiredFor": ["prospect:export"],
    "dataScope": "team",
    "license": { "mode": "saas", "status": "valid" }
  }
}
```

- `organization` vaut `null` sans organisation active.
- Rôles : `owner` (Propriétaire), `admin` (Administrateur), `manager` (Chef d'équipe),
  `member` (libellé générique « Membre / Commercial »), `viewer` (Lecture seule),
  `billing` (Facturation).
- `twoFactorRequiredFor` : actions permises par le rôle mais bloquées tant que la 2FA n'est pas
  activée (afficher « Activez la double authentification »).
- `dataScope` : `team` (voit toute l'organisation), `own` (ne voit que ses campagnes et prospects),
  `none` (billing : aucune donnée de prospection).
- `platformRole` : `"operator"` ou `null` ; `platformOperator` : booléen équivalent. Toujours
  `null` / `false` en mode licence. Voir « Console opérateur ».
- `organization.suspended` : `true` si un opérateur a suspendu l'organisation (`permissions` vide ;
  toutes les routes métier répondent `403 organization_suspended`).
- `onboardingComplete` : faux tant que type de compte et secteurs ne sont pas renseignés.

Actions de la matrice (`packages/auth/src/access.ts`) : `org:read|update|delete|profile`,
`member:list|invite|remove|change_role`, `campaign:read|read_all|write`,
`prospect:read|read_all|write|assign|export`, `contact:read|write`, `signal:read`,
`message:read|write`, `task:read|write`, `automation:read|manage`, `pipeline:read|write|manage`,
`sequence:read|enroll|manage`, `report:read_own|read_team`, `credits:read`,
`billing:read|manage`, `apikey:manage`, `integration:manage`, `compliance:read|manage`,
`license:manage`, `audit:read`. « Leads » dans l'interface = prospects (`prospect:*`).

### `GET /api/reference` (action `org:read`)

Référentiels avec libellés FR/EN : `accountTypes` (`{code, fr, en}`), `sectors`
(`{code, isic, fr, en}`, sections ISIC Rév. 4), `roles`, `prospectingModels`
(`{code, defaultKinds, involvesIndividuals}`), `prospectKinds`.

### `PUT /api/organization/profile` (action `org:profile` : owner, admin ; sans 2FA)

Onboarding et paramètres. Corps strict :

```json
{ "accountType": "startup", "sectors": ["j_tech_media", "m_professional"], "website": "https://www.acme.sn" }
```

- `website` (facultatif, `null` pour effacer) : site de l'expéditeur, normalisé en domaine
  (`acme.sn`). C'est le **seul domaine dont les liens sont conservés** dans les brouillons générés
  (les autres liens sont retirés). Renvoyé dans `GET /api/me` (`organization.website`).

- `accountType` : `individual | freelancer | sme | startup | enterprise | nonprofit |
public_sector | agency`.
- `sectors` : 1 à 10 codes de `GET /api/reference` (doublons retirés).
- Réponse 200 : le profil enregistré. Le pays d'établissement n'est pas modifiable.

## Recherche (campagnes)

Cycle : `interpreting` → `awaiting_confirmation` (fiche + estimation à relire) → `running` →
`completed` ; annulation : `cancelling` → `cancelled` (avant lancement : `cancelled` direct).
Portée : un `member` ne voit que ses campagnes (`dataScope: own`) ; manager, admin, owner et
viewer voient toute l'organisation ; `billing` n'y a pas accès.

### `POST /api/campaigns` (action `campaign:write`, 20/min)

```json
{ "prompt": "Restaurants et hôtels à Dakar", "name": "Dakar CHR", "model": "b2b", "maxProspects": 50, "quality": "standard" }
```

- `prompt` 10–2000 caractères (obligatoire). `model` facultatif (un des 23 codes de
  `GET /api/reference`) : sinon l'Interprète le choisit. `maxProspects` 5–1500 (plafond de la
  formule). `quality` : `standard` (1 crédit / prospect livré), `careful` (+1), `premium` (+3).
- Réponse **202** `{ "id": "uuid", "status": "interpreting" }`. Suivre ensuite le flux SSE ou
  `GET /api/campaigns/:id`. Erreurs : `quota_exceeded` (prospects par campagne, interprétations
  par jour).

### `GET /api/campaigns?status=&limit=25&offset=0` (action `campaign:read`)

`{ "items": [Campaign], "nextOffset": 25 | null }`.

### `GET /api/campaigns/:id` (action `campaign:read`)

```json
{
  "id": "uuid", "name": "…", "prompt": "…", "model": "b2b", "modelForced": false,
  "status": "awaiting_confirmation", "quality": "standard", "maxProspects": 50,
  "credits": { "reserved": 50, "consumed": 12 },
  "counts": { "candidates": 80, "duplicates": 4, "delivered": 12, "rejected": 30 },
  "degraded": true, "costMode": "normal",
  "estimate": {
    "prospects": { "requested": 50, "low": 30 },
    "credits": { "low": 30, "high": 50, "perProspect": 1 },
    "costUsd": { "low": 0.2, "high": 1.02 },
    "plannedQueries": 9, "degraded": true, "assumptions": ["delivery_ratio_default", "free_sources_only"]
  },
  "sources": {
    "selected": ["osm_overpass", "crtsh"],
    "excluded": [{ "code": "google_places", "reason": "missing_key" }],
    "degraded": true, "costMode": "normal"
  },
  "target": {
    "version": 1, "confirmed": false,
    "spec": { "model": "b2b", "kinds": ["company"], "summary": "…", "language": "fr", "countries": ["SN"],
              "regions": ["Dakar"], "keywords": ["restaurant"], "sectors": ["i_hospitality"], "roles": [],
              "signals": [{ "key": "new_company", "required": false }], "exclusions": [], "channels": ["email", "phone"] },
    "interpretation": { "method": "ai" | "heuristic", "confidence": 0.9, "clarifyingQuestions": ["…"] }
  },
  "createdBy": "uuid", "createdAt": "…", "startedAt": null, "finishedAt": null
}
```

- `credits` vaut `null` dans `estimate` en mode licence (pas de crédits ; `costUsd` = coût des
  clés du client).
- **Mode dégradé** (`degraded: true`) : seules des sources gratuites sont utilisées (aucune clé,
  ou garde-fou de coût). Afficher l'explication avec `sources.excluded[].reason` :
  `missing_key`, `missing_service` (SearXNG non configuré), `cost_guard`, `circuit_open`
  (source en panne, écartée temporairement), `country`, `kind`, `model`, `not_in_playbook`,
  `search_provider_already_chosen`. `interpretation.method = "heuristic"` : aucune IA configurée,
  fiche approximative à relire. Rien n'est jamais inventé : sans source, 0 prospect et 0 débit.
- `costMode` : `normal`, `economy` (≥ 70 % du plafond de coût réel : sources et modèles les moins
  chers), `free_only` (≥ 100 %).

### `PUT /api/campaigns/:id/target` (action `campaign:write`, statut `awaiting_confirmation`)

Corps : `{ "spec": TargetSpec, "maxProspects"?: number, "quality"?: "standard" | "careful" | "premium" }`
(schéma strict, mêmes champs que `target.spec`). Crée une nouvelle version confirmée, recalcule
estimation et sources ; renvoie la campagne complète. `409 conflict` si la campagne est lancée.

### `POST /api/campaigns/:id/launch` (action `campaign:write`)

Corps : `{ "budgetCredits"?: number }` (plafond « ne pas dépasser N crédits »). Réserve
`min(maxProspects × crédits par prospect, budget, solde)` puis lance la recherche.
Réponse **202** `{ "id", "status": "running", "reservedCredits": 50 }`. Erreurs :
`insufficient_credits` (402), `quota_exceeded` (campagnes simultanées de la formule),
`conflict` (pas en `awaiting_confirmation`). En SaaS, une organisation sans abonnement reçoit
une seule fois l'essai de 100 crédits. **Pas de résultat = pas de débit** : seuls les prospects
livrés (score ≥ seuil du playbook ET au moins un canal autorisé par le garde-fou juridique)
consomment ; le reste de la réservation est remboursé à la clôture.

### `POST /api/campaigns/:id/cancel` (action `campaign:write`)

**202** `{ "id", "status": "cancelling" }`. Les tâches en file sont annulées, les prospects déjà
livrés conservés, la réservation non consommée remboursée.

### `GET /api/campaigns/:id/stream` — suivi en direct (SSE)

`EventSource('/api/campaigns/:id/stream')` (cookies de session). Reprise automatique : le
navigateur renvoie `Last-Event-ID` (ou `?lastEventId=` à la main). Battement `: ping` toutes les
20 s ; fermeture à la fin de la campagne ou après 10 min (reconnexion automatique, `retry: 3000`).
Événements (`event:` / `data:` JSON, toujours avec `at`) :

| event                   | data                                                                              |
| ----------------------- | --------------------------------------------------------------------------------- |
| `campaign.target_ready` | `{ method, confidence }`                                                          |
| `campaign.status`       | `{ status, reservedMc? , delivered?, consumedMc?, refundedMc? }` (1 crédit = 1000 mc) |
| `campaign.progress`     | `{ phase: "searching", queries, sources }`                                        |
| `campaign.warning`      | `{ code: "degraded_free_sources_only" \| "no_source_available" \| "source_failed", connector?, reason?, excluded? }` |
| `prospect.created`      | `{ prospectId, source }`                                                          |
| `prospect.updated`      | `{ prospectId, status: "drafted" \| "rejected", score, reason }`                  |
| `message.drafted`       | `{ prospectId, messageId }`                                                       |

Raisons de rejet (`reason`) : `low_score`, `no_allowed_channel`, `excluded`,
`budget_exhausted`, `quota_reached` (plafond journalier ou nombre demandé atteint).

## Prospects (« Leads »)

### `GET /api/prospects` (action `prospect:read`)

Paramètres : `campaignId`, `status` (`found|drafted|rejected|…`), `delivered=true|false`,
`minScore`, `country` (ISO), `kind`, `q` (nom, ≥ 2 caractères), `sort=score|recent|name`,
`limit` (≤ 100), `offset`. Un `member` ne voit que ses prospects.

```json
{ "items": [{ "id": "uuid", "campaignId": "uuid", "kind": "company", "model": "b2b",
  "displayName": "Restaurant Le Baobab", "countryCode": "SN", "city": "Dakar",
  "websiteDomain": "lebaobab.sn", "status": "drafted", "rejectionReason": null, "score": 82,
  "sourceCodes": ["osm_overpass"], "category": "restaurant", "signals": ["no_website"],
  "channels": [{ "channel": "email", "outcome": "allow_with_conditions" }],
  "ownerUserId": "uuid", "deliveredAt": "…", "createdAt": "…" }], "nextOffset": null }
```

Aucune coordonnée en clair dans la liste.

### `GET /api/prospects/:id` (action `prospect:read`)

```json
{
  "prospect": { "id", "displayName", "kind", "countryCode", "city", "websiteDomain", "status", "stage": "new", "stageLabel": { "fr": "Nouveau", "en": "New" },
    "stagePosition": 0, "qualification": "unqualified", "valueAmount": null, "attributes": {}, "deliveredAt": "…" },
  "score": { "value": 82, "reasons": [{ "criterion": "fit|signals|reachability|quality|ai_adjustment|exclusion",
             "points": 25, "max": 35, "finding": "keywords_matched", "params": { "matched": "restaurant" } }] },
  "channels": [{ "channel": "email", "outcome": "allow_with_conditions", "conditions": { "requireOptOut": true, "footer": "eu_notice", "retentionDays": 1095, "maxFollowUps": 2 },
                 "ruleIds": ["eu-business-email"], "rulesetVersions": ["EU@2026-11-22"], "reasons": [], "warnings": [] }],
  "evidence": { "display_name": [{ "id", "source": "osm_overpass", "url": "…", "collectedAt": "…", "legalBasis": "legitimate_interest", "license": "ODbL", "snippet": null }],
                "contact.email": [ … ] },
  "contacts": [{ "id", "channel": "email", "value": "contact@lebaobab.sn", "revealed": true, "found": true,
                 "verificationStatus": "valid|unknown|risky|accept_all|webmail|invalid|disposable", "isRoleAddress": true, "evidence": ["uuid"] }],
  "messages": [{ "id", "channel": "email", "language": "fr", "subject": "…", "body": "…", "footer": "mention légale + STOP", "quality": "standard", "generatedBy": "ai|template", "status": "draft" }]
}
```

- Coordonnées en clair **uniquement pour un prospect livré ET un canal autorisé par le garde-fou**
  (`revealed: true`) ; sinon `value: null` et `found: true` (la coordonnée existe, rien n'en est
  montré). Chaque consultation est journalisée (`prospect.contacts_viewed`).
- `outcome` du garde-fou : `allow`, `allow_with_conditions`, `manual_only` (page publique ou
  formulaire : l'utilisateur ouvre le lien lui-même) ; les canaux refusés n'apparaissent pas.
- Le message est toujours un **brouillon** : aucun envoi automatique (copier puis envoyer à la
  main). Le pied de page légal (`footer`) est ajouté par le code, à afficher sous le corps.

## Crédits et playbooks

### `GET /api/credits` (action `credits:read`)

SaaS : `{ "mode": "saas", "balance": 90, "buckets": [{ "origin": "trial|plan|rollover|pack|adjustment", "remaining": 90, "expiresAt": "…" }],
"plan": { "code": "research", "monthlyCredits": 1000, "concurrentCampaigns": 2, "maxProspectsPerCampaign": 500, "dailyProspectCap": 150, "pipeline": false },
"periodStart": "…", "trial": { "eligible": true, "granted": false, "amount": 100 }, "costMode": "normal", "deliveryCredits": { "standard": 1, "careful": 2, "premium": 4 },
"packs": [{ "code": "pack_500", "credits": 500, "priceUsd": 14.99, "validityMonths": 12 }] }`.
`trial` : `eligible` = première organisation de son propriétaire et sans abonnement ; `granted` =
essai déjà octroyé (au premier lancement, une seule fois). « Essai disponible » : `eligible && !granted`.
Licence : `{ "mode": "license", "credits": null }`. Le barème vient d'une configuration unique
(`packages/billing/src/plans.ts`).

### `GET /api/playbooks` (action `campaign:read`)

`{ "items": [{ "model": "real_estate", "version": 1, "relevance": 4.5, "kinds": [], "connectors": [],
"signals": [], "channels": [], "audience": "business|individual|per_prospect",
"rules": { "publicSignalsOnly": false, "minScore": 45, "defaultMaxProspects": 100 },
"messageAngle": { "fr": "…", "en": "…" } }] }`, triés par pertinence pour le profil de
l'organisation (type de compte + secteurs).

## Client Better Auth (interface)

Déclarer les rôles côté client pour que les invitations `manager`, `viewer`, `billing` soient
typées : `import { BETTER_AUTH_ROLES } from '@scoutra/auth/roles'` puis
`organizationClient({ roles: BETTER_AUTH_ROLES, schema: … })`.

## Paiement par carte (Dodo Payments)

Actif seulement en mode SaaS avec `DODO_PAYMENTS_API_KEY` et `DODO_PAYMENTS_WEBHOOK_KEY`
(`DODO_ENVIRONMENT=test` par défaut). Sinon ces trois routes répondent `404`. Adaptateur :
`packages/billing/src/providers/dodo.ts`.

- `POST /api/billing/checkout` (`billing:manage`, 2FA) : `{ "kind": "plan", "plan", "seats"?,
  "confirmChange"? }` ou `{ "kind": "pack", "pack" }` → `{ url }` (page hébergée) ou
  `{ changed: true }` (changement d'offre d'un abonnement payé par carte, au prorata). `409`
  avec `reason` : `confirm_plan_change`, `already_active`, `managed_offline` (formule facturée
  hors ligne). Rien n'est crédité par cette route.
- `POST /api/billing/portal` (`billing:manage`, 2FA) → `{ url }` du portail client.
- `POST /api/billing/webhook` : réservé au prestataire. Signature « Standard Webhooks »
  (`webhook-id`, `webhook-timestamp`, `webhook-signature` ; ±5 min ; temps constant) : `400` si
  elle est fausse, `500` si le traitement doit être réessayé.

Événements normalisés (`packages/billing/src/payments.ts`), appliqués une seule fois par
`eventId` (table `billing_events`) ; un événement d'abonnement plus ancien, d'un autre abonnement
ou d'une période déjà ouverte est ignoré (`stale`) :

| Événement | Effet |
|---|---|
| `subscription.activated` / `renewed` | crédits du mois (report de 50 % au renouvellement) |
| `subscription.plan_changed` | nouvelles limites ; montée : seule la différence est créditée |
| `subscription.past_due` | accès conservé (délai de grâce) |
| `subscription.on_hold` | limites gratuites jusqu'à régularisation |
| `subscription.canceled` | limites gratuites ; les crédits déjà payés expirent à leur date |
| `subscription.contract_changed` | prolonge ou raccourcit un engagement hors ligne |
| `pack.purchased` | crédits valables 12 mois |
| `payment.reversed` (`refunded`) | retire les crédits du paiement ; abonnement en attente |
| `payment.reversed` (`dispute_opened` / `won` / `lost`) | retrait / restitution / résiliation |

Un remboursement partiel ou celui d'un mois antérieur ne retire rien.

## CRM : prospects (étape 3)

Portée identique partout : un `member` n'agit que sur ses prospects (`ownerUserId` = lui) ; un
prospect hors de sa portée répond `404`.

### `GET /api/prospects` — compléments

Nouveaux filtres : `stage`, `ownerUserId`, `listId`, `qualification`
(`unqualified|qualified|disqualified`). Nouveaux champs par ligne : `stage`, `qualification`,
`valueAmount`, `ownerName` (nom du membre propriétaire), `emailStatus`
(`valid|risky|invalid|none`, meilleur email vérifié).

### `PATCH /api/prospects/:id` (action `prospect:write`)

```json
{ "stage": "meeting", "ownerUserId": "uuid|null", "valueAmount": 1200, "qualification": "qualified", "note": "Rappeler jeudi" }
```

Au moins un champ. `ownerUserId` exige `prospect:assign` (manager, admin, owner) et un membre de
l'organisation (`invalid_input` sinon). `stage` : une clé de `GET /api/pipeline/stages`. Chaque
changement est historisé ; un changement d'étape déclenche les automatisations. Réponse :
`{ id, stage, ownerUserId, valueAmount, qualification, updatedAt }`.

### `POST /api/prospects/bulk` (action `prospect:write`, 30/min)

```json
{ "ids": ["uuid", "…"], "action": { "type": "add_to_list", "listId": "uuid" } }
```

`action.type` : `add_to_list` / `remove_from_list` (`listId`), `move_stage` (`stage`),
`assign` (`ownerUserId`, exige `prospect:assign`), `enroll` (`sequenceId`), `qualify`
(`qualification`). 500 identifiants au plus. Réponse `{ affected, skipped }` (`skipped` :
prospects hors de votre portée ou déjà présents).

### `GET /api/prospects/:id/activities` (action `prospect:read`)

`{ items: [{ id, type, payload, actorUserId, actorName, at }] }`, du plus récent au plus ancien.
Types : `stage_changed`, `owner_changed`, `qualification_changed`, `note`, `message_status`,
`reply_logged`, `task_created`, `task_done`, `sequence_enrolled`, `list_added`, `automation`.

### Listes : `GET /api/lists`, `POST /api/lists`, `DELETE /api/lists/:id`

`GET` → `{ items: [{ id, name, size, createdBy, createdAt }] }`. `POST { name }` → 201
(`conflict` si le nom existe). `DELETE` : auteur de la liste ou chef d'équipe ; les prospects
restent. Ajout/retrait de prospects : `POST /api/prospects/bulk`.

### Vues enregistrées : `GET /api/views`, `POST /api/views`, `DELETE /api/views/:id`

`POST { name, filters, shared }` où `filters` reprend les paramètres de `GET /api/prospects`
(+ `columns: string[]`). `GET` renvoie mes vues et les vues partagées (`mine: boolean`).
Seul l'auteur supprime une vue.

## Pipeline et campagnes (pause)

### `GET /api/pipeline/stages` (action `pipeline:read`) · `PUT /api/pipeline/stages` (`pipeline:manage`)

`GET` → `{ items: [{ key, label: { fr, en }, kind: "open|won|lost", position }] }` (étapes par
défaut : `new`, `contacted`, `replied`, `meeting`, `won`, `lost`). `PUT { stages: [{ key, label,
kind }] }` remplace la configuration (ordre = position, `new` obligatoire, 2 à 15 étapes) ; les
prospects d'une étape supprimée reviennent à `new`.

### `GET /api/pipeline?ownerUserId=&perStage=100` (action `pipeline:read`)

`{ stages: [{ key, label, kind, count, value, items: [{ id, displayName, countryCode, city, score,
ownerUserId, ownerName, valueAmount, qualification, stageChangedAt }] }] }` : prospects **livrés**,
portée par rôle. Déplacer une carte : `PATCH /api/prospects/:id { "stage": "meeting" }` ;
historique : `GET /api/prospects/:id/activities`.

### `POST /api/campaigns/:id/pause` · `POST /api/campaigns/:id/resume` (action `campaign:write`)

`running` → `paused` → `running` (sinon `409 conflict`). En pause, les tâches de recherche et de
traitement se reportent d'une minute : rien n'est perdu ni débité. Événement SSE
`campaign.status`. Une campagne en pause compte dans les campagnes simultanées.

## Messages et boîte unifiée (aucun envoi automatique)

Scoutra n'envoie **jamais** de message (ni email, ni DM sur une plateforme). L'utilisateur copie
le brouillon, l'envoie lui-même, puis saisit le statut.

### `PATCH /api/messages/:id` (action `message:write`)

```json
{ "status": "sent_manually" }
{ "status": "replied", "replyText": "Intéressé, rappelez-moi jeudi" }
{ "subject": "…", "body": "texte corrigé" }
```

`status` : `draft`, `to_send`, `copied`, `sent_manually`, `replied`, `discarded`. Effets :
`sent_manually` → `sentAt`, prospect `new` → `contacted` ; `replied` → `repliedAt`, réponse
historisée (`reply_logged`), séquences du prospect arrêtées, automatisations « a répondu ».
Le corps n'est plus modifiable après envoi (`409`). Le pied de page légal n'est jamais modifiable.
Réponse : `{ id, status, subject, body, footer, sentAt, repliedAt }`.

### `POST /api/messages/:id/regenerate` (action `message:write`, 20/min)

Corps `{ language?: "fr"|"en", tone?: string }`. Nouveau brouillon (même canal, même décision du
garde-fou), l'ancien passe à `discarded`. **3 régénérations par prospect** (`429 quota_exceeded`
au-delà). Au-delà du plafond de coût, ou sans IA : message modèle (`generatedBy: "template"`).
Réponse 201 `{ id, replaces, channel, subject, body, footer, generatedBy, status }`.

### `GET /api/inbox/threads?status=&limit=50` (action `message:read`)

`{ items: [{ prospectId, prospectName, countryCode, channel, lastAt, subject, preview,
awaitingAction, items: [{ from: "me"|"them", kind: "draft"|"sent"|"reply", body, subject, channel,
status?, messageId?, at }] }] }` — un fil par prospect visible ; `status` filtre `replied`,
`to_send` ou `sent_manually`.

## Tâches, agenda, séquences, automatisations, notifications

### Tâches : `GET /api/tasks`, `POST /api/tasks`, `PATCH /api/tasks/:id`, `DELETE /api/tasks/:id`

Actions `task:read` / `task:write`. Un `member` voit les tâches qui lui sont assignées ou qu'il a
créées ; l'équipe voit tout. `GET ?status=open|done|cancelled&due=overdue|today|week&mine=true&limit=`
→ `{ items: [{ id, title, kind, status, source: "manual|sequence|automation", dueAt, endAt,
overdue, prospectId, prospectName, assigneeUserId, assigneeName, createdAt }] }`.
`POST { title, kind: "call|email|whatsapp|meeting|follow_up|linkedin_manual|other", dueAt?, endAt?,
prospectId?, assigneeUserId? }` (assigner à quelqu'un d'autre exige `prospect:assign`). `PATCH`
accepte les mêmes champs + `status`.

### `GET /api/agenda?from=ISO&to=ISO` (action `task:read`, 31 jours au plus)

`{ items: [{ id, title, kind, start, end, who, prospectId, prospectName, done }] }` (fin par défaut
: début + 30 min).

### Séquences : `GET /api/sequences` (`sequence:read`), `POST /api/sequences`, `PATCH /api/sequences/:id` (`sequence:manage`), `POST /api/sequences/:id/enroll` (`sequence:enroll`)

`POST { name, status?, steps: [{ day, channel: "email|phone|whatsapp|linkedin_manual|other", kind:
"task|draft", title, template? }] }` (jours croissants, 20 étapes au plus). Chaque minute, le worker
exécute les étapes dues : **tâche** pour l'utilisateur, ou **brouillon** email (si le garde-fou
autorise l'email pour ce prospect ; `{{name}}` remplacé). **Aucun envoi.** Une réponse saisie
arrête la séquence du prospect. `GET` → `{ items: [{ id, name, status, steps, enrolled, active,
replyRate, createdBy, createdAt }] }`. `enroll { prospectIds }` → `{ enrolled, skipped }`.

### Automatisations : `GET /api/automations` (`automation:read`), `POST`, `PUT /api/automations/:id`, `DELETE` (`automation:manage`)

`{ name, enabled, trigger, triggerArg, action, actionArg }` :
- `trigger` : `delivered` (prospect livré), `score_above` (`triggerArg` = score), `signal`
  (`triggerArg` = clé de signal), `replied` (réponse saisie), `stage_changed` (`triggerArg` =
  étape, vide = toutes) ;
- `action` : `assign` (`actionArg` = id de membre), `create_task` (`actionArg` = titre),
  `move_stage` (`actionArg` = étape), `notify` (`actionArg` = id de membre ou `owner`).
Réponse : `{ id, name, enabled, trigger, triggerArg, action, actionArg, runs, lastRunAt }`.
Actions internes uniquement ; une action d'automatisation ne redéclenche pas d'automatisation.

### Notifications : `GET /api/notifications` · `POST /api/notifications/read { ids? }`

`{ unread, items: [{ id, title, body, link, read, at }] }` (les miennes). `read` sans `ids` :
tout marquer comme lu.

## Signaux et recherches enregistrées

### `GET /api/signals?types=funding,hiring&days=30&limit=100` (action `signal:read`)

Signaux **réellement collectés** (preuves `signals.*`) sur les prospects visibles :
`{ items: [{ id, type, prospectId, prospectName, countryCode, score, text, source, url, at }] }`.
`types` parmi les clés de signaux (`new_company`, `new_domain`, `hiring`, `funding`,
`public_request`, `new_location`, `no_website`, `outdated_website`, `recent_reviews`,
`public_tender`, `insolvency`, `leadership_change`, `product_launch`, `event_participation`,
`active_listing`).

### Recherches enregistrées et alertes : `GET/POST /api/saved-searches`, `PATCH/DELETE /api/saved-searches/:id`

Les miennes. `POST { name, filters: { q?, countries?, kind?, minScore?, signals?, campaignId? },
alert }`. `GET` → `{ items: [{ id, name, filters, alert, results, fresh, lastSeenAt, createdAt }] }`
où `results` compte les prospects livrés correspondants et `fresh` ceux livrés depuis ma dernière
consultation. `PATCH { name?, filters?, alert?, markSeen?: true }` (`markSeen` remet `fresh` à 0).
Les alertes sont calculées sur les prospects déjà trouvés : relancer une recherche (et dépenser des
crédits) reste une action explicite (`POST /api/campaigns`).

## Rapports

### `GET /api/reports?range=7d|30d|90d|365d` (action `report:read_own`)

Calculés sur les vraies tables. Les rôles avec `report:read_team` (manager, admin, owner,
viewer) voient l'équipe et la ventilation par membre ; un `member` ne voit que ses chiffres.

```json
{
  "range": { "days": 90, "since": "…" }, "scope": "team",
  "funnel": [{ "stage": "new", "label": { "fr": "Nouveau", "en": "New" }, "n": 754 }],
  "channels": [{ "channel": "email", "sent": 310, "replied": 34, "rate": 0.11 }],
  "countries": [{ "cc": "FR", "n": 168 }],
  "weekly": [{ "week": "2026-11-16", "delivered": 96, "meetings": 4 }],
  "credits": [{ "day": "2026-11-22", "used": 2186 }],
  "members": [{ "userId": "uuid", "name": "…", "prospects": 120, "meetings": 9, "won": 3 }]
}
```

- `funnel` : prospects livrés sur la période, cumulés (un prospect à « Rendez-vous » compte aussi
  dans « Contacté »…), étapes perdues exclues.
- `channels` : taux de réponse sur les messages saisis comme envoyés (`sent_manually` /
  `replied`).
- `credits` : consommation cumulée par jour (crédits). `members` absent pour un `member`.

## Conformité

### Oppositions : `GET /api/compliance/suppressions` (`compliance:read`), `POST` (`prospect:write`), `DELETE /api/compliance/suppressions/:id` (`compliance:manage`)

`POST { kind: "email|phone|domain", value, reason?: "opt_out|erasure|bounce|complaint", note? }` :
seule une **empreinte** est conservée (indice masqué `j•••@domaine` ; un domaine reste lisible).
Effets immédiats : coordonnées correspondantes supprimées ; pour un domaine, prospects de ce
domaine passés en `suppressed` ; jamais recollectés. Réponse `{ id, duplicate, contactsDeleted,
prospectsSuppressed }`. `GET` → `{ items: [{ id, kind, hint, reason, note, by, at }] }`. Le
retrait (admin, 2FA) est journalisé.

### Demandes des personnes : `GET/POST /api/compliance/requests`, `POST /api/compliance/requests/:id/process`

`POST { type: "erasure|opposition|access|rectification", kind: "email|phone", value, receivedAt? }`
(tout commercial peut enregistrer une demande reçue) → délai légal de 30 jours. `GET` →
`{ items: [{ id, type, requester (masqué), status, receivedAt, dueAt, daysLeft, completedAt,
result }] }`. `process` (`compliance:manage`, 2FA) : effacement → coordonnées supprimées, prospect
**personne** supprimé entièrement (preuves, messages, historique, tâches), valeur ajoutée aux
oppositions ; opposition → coordonnées supprimées + opposition ; accès → inventaire (comptes, sans
valeurs). `409` si déjà traitée. Journalisé.

### `GET /api/compliance/audit?action=&before=&limit=` (`audit:read`, 2FA)

`{ items: [{ id, at, actorType, actor, action, targetType, targetId, metadata }], nextBefore }`.

### `GET /api/compliance/rules?country=FR` (`compliance:read`)

`{ country, senderCountry, covered, jurisdictions: [{ jurisdiction, version, sources, retentionDays,
maxFollowUps }], business: [{ channel, outcome, conditions, ruleIds, reasons }], individual: [...],
disclaimer }` — décision du garde-fou par canal, pour un professionnel et un particulier.

## Intégrations, clés d'API, exports, support

### Clés d'API des fournisseurs : `GET/POST /api/api-keys`, `DELETE /api/api-keys/:id` (`apikey:manage`, 2FA)

Clés de l'organisation pour ses propres comptes (`provider` : `serper`, `brave`, `tavily`,
`google_places`, `companies_house`). `POST { provider, label, key }` : chiffrée par enveloppe
(AES-256-GCM), **jamais renvoyée** ; `GET` → `{ items: [{ id, provider, label, last4, createdAt,
lastUsedAt, revokedAt }], providers }`. `DELETE` révoque (journalisé). Le worker utilise la clé
de l'organisation en priorité, sinon la clé plateforme. (Clés d'accès à une API publique Scoutra :
non disponibles.)

### `GET /api/integrations` (action `org:read`)

`{ items: [{ code, name, role, status: "ready|missing_key|not_configured", requiresKey,
legalStatus, costTier, countries, dataLicense, legalNotes }], ai: { provider, available },
verification: { reacher } }` — état des sources de données pour l'organisation.

### Exports : `GET /api/exports`, `POST /api/exports` (`prospect:export`, 2FA)

`POST { name, filters?: { q?, countries?, kind?, minScore?, signals?, campaignId? }, listId?,
includeContacts?, format? }` (`format` : `csv` par défaut ou `xlsx`) → **fichier CSV ou XLSX** (`text/csv` ou type XLSX, `Content-Disposition: attachment`), prospects
livrés de votre portée, 5 000 lignes au plus. Colonnes : `name, kind, country, city, website,
score, stage, qualification, owner, email, phone, sources, delivered_at`. Cellules commençant par
`= + - @` neutralisées ; coordonnées seulement pour les canaux autorisés par le garde-fou.
Chaque export est journalisé (`GET` → `{ items: [{ id, name, format, rows, by, at, filters }] }`).

### `POST /api/support` (action `org:read`, 5 par heure)

`{ category: "question|bug|billing|privacy|other", subject, message }` → 201 `{ id, status,
createdAt }`.

## Facturation (lecture)

### `GET /api/billing/overview` (action `billing:read` : owner, admin, billing)

SaaS : `{ mode: "saas", provider: null | "<code>", subscription: { plan, status, seats,
periodStart, periodEnd, renewsOn } | null, plan: { code, priceUsdMonthly, monthlyCredits,
seatsIncluded, extraSeatPriceUsd }, credits: { balance, plan, rollover, packs, trial, nextExpiry },
paymentMethod: { brand, last4, expMonth, expYear } | null, invoices: [{ id, date, amountUsd,
status, url? }], catalog: { plans, packs } }`. Tant qu'aucun prestataire de paiement n'est branché,
`provider`, `paymentMethod` valent `null` et `invoices` est vide : l'interface affiche « paiement
bientôt disponible » (aucune donnée inventée). Licence : `{ mode: "license", license }`.

## Console opérateur (`/api/operator/*`, mode SaaS uniquement)

Réservée aux utilisateurs `platformRole = "operator"` **avec 2FA activée** (obligatoire même si
`SCOUTRA_ENFORCE_ADMIN_2FA=false`) et connectés par mot de passe (un compte lié à Google est
refusé : la 2FA ne s'y applique pas). Réponses : `401` sans session, `404` en mode licence, `403
forbidden` (pas opérateur), `403 two_factor_required`. Limites par opérateur : 120/min par route,
30/min pour la santé, 10/min pour les écritures. Chaque appel est journalisé.

Promotion (serveur, rôle propriétaire de la base, `DATABASE_MIGRATOR_URL`) :
`pnpm operator:grant <email>` ; retrait : `pnpm operator:grant <email> --revoke` ; image de
production : `node dist/operator.js <email>`. La personne active ensuite la 2FA dans son compte.

Les montants `…Mc` sont en millicrédits (1 crédit = 1000), les coûts `…MicroUsd` en micro-dollars.

### `GET /api/operator/organizations?q=&limit=25&offset=0`

`q` : nom (contient) ou identifiant exact ; `limit` ≤ 100.

```json
{ "items": [{ "id": "uuid", "name": "…", "countryCode": "SN", "accountType": "sme",
    "plan": "research", "subscriptionStatus": "active", "members": 3, "creditsMc": 90000,
    "used30dMc": 12000, "delivered30d": 12, "costMicroUsd30d": 52000,
    "status": "active", "suspendedAt": null, "createdAt": "…" }],
  "total": 1, "nextOffset": null }
```

`plan` et `subscriptionStatus` valent `null` sans abonnement.

### `GET /api/operator/organizations/:id`

`{ id, name, countryCode, accountType, sectors, website, createdAt, status, suspendedAt,
suspendedReason, subscription: { plan, status, seats, periodStart, periodEnd } | null,
members: [{ userId, name, email, role, twoFactorEnabled }],
credits: [{ origin, remainingMc, grantedMc, expiresAt }], ledger: [{ at, deltaMc, reason }],
campaigns: { "<statut>": n }, usage30d: [{ kind, provider, units, costMicroUsd }],
audit: [{ at, action, actorType }] }` (30 dernières lignes pour `ledger` et `audit`). Aucune donnée
de prospect. `404` si inconnue.

### `POST /api/operator/organizations/:id/credits`

`{ "credits": 50, "reason": "geste commercial", "requestId": "<uuid généré par l'interface>",
"expiresInDays": 365 }` (`credits` 1 à 100 000 ; `reason` 3 à 500 caractères, obligatoire). Réponse
`201 { granted: true, balanceMc }` ; rejouer le même `requestId` : `200 { granted: false, balanceMc }`.

### `POST /api/operator/organizations/:id/subscription`

Formule payée hors ligne (virement, facture). Corps, selon `action` :

- `{ "action": "assign", "plan": "free|research|pipeline|api_scale|api_volume", "months": 1-12,
  "startsAt": ISO (31 jours dans le passé au plus, jamais futur), "seats": n (formules à sièges
  supplémentaires), "reference", "reason", "requestId" }` (`plan: "free"` : résiliation
  immédiate, sans `reference`).
- `{ "action": "renew", "months": 1-12, "reference", "reason", "requestId" }` : prolonge
  l'engagement en cours.
- `{ "action": "cancel", "when": "now" | "period_end", "reason", "requestId" }`.

Réponse `201` (`200` si `requestId` déjà appliqué) : `{ applied, plan, status, periodStart,
periodEnd, contractEnd }`. L'action émet les mêmes événements de facturation qu'un prestataire
(`billing_events`) ; le worker ouvre chaque mois suivant et clôt à l'échéance. « now » retire les
crédits de forfait restants (les packs restent). Refus `409` avec `reason` : `provider_managed`,
`already_active`, `no_subscription`, `own_organization`, `retry_later` ; `429 daily_cap`
(1 500 000 crédits engagés par opérateur et par 24 h) ; `400` pour `start_date` ou des sièges
invalides.

### `POST /api/operator/organizations/:id/suspension`

`{ "suspended": true, "reason": "…" }` (motif obligatoire, aussi pour réactiver). Réponse `{ id,
status: "active" | "suspended", changed }`. `409 conflict` sur une organisation dont l'opérateur est
membre. Effets d'une suspension : routes métier et actions Better Auth d'organisation refusées
(`organization_suspended`), campagnes en cours mises en pause, séquences arrêtées tant qu'elle
dure. La réactivation ne relance pas les campagnes (bouton « Reprendre » côté organisation).

### `GET /api/operator/health`

```json
{ "queue": [{ "queue": "prospect.process", "state": "created", "count": 3, "oldestAt": "…" }],
  "jobErrors24h": [{ "kind": "search.run", "errorCode": "error", "count": 2, "lastAt": "…" }],
  "campaigns": { "running": 1, "completed": 12 },
  "connectors24h": [{ "connector": "osm_overpass", "calls": 40, "failures": 1, "costMicroUsd": 0 }],
  "aiCosts": { "last24hMicroUsd": 0, "last30dMicroUsd": 0,
    "bySource30d": [{ "provider": "anthropic", "source": "drafter:…", "inputTokens": 0, "outputTokens": 0, "costMicroUsd": 0 }] },
  "allCosts30dMicroUsd": 0 }
```

`queue` : tâches des 7 derniers jours par file et état pg-boss. Les disjoncteurs vivent en mémoire de
chaque worker : la console montre les **échecs réels** par connecteur (`failures`), pas leur état
instantané.

### `GET /api/operator/audit?before=&limit=50`

`{ items: [{ id, at, action, operatorUserId, operator, organizationId, metadata }], nextBefore }`.

## Règles transverses ajoutées (26/12/2026)

- **Plafonds de nombre** (`429 quota_exceeded`) : 50 vues et 50 recherches enregistrées par personne ;
  200 listes, 100 séquences, 50 automatisations, 20 clés d'API actives par organisation.
- **Vues et recherches enregistrées** : créer, modifier, supprimer exige `prospect:write`
  (le rôle « lecture seule » ne peut que lire et marquer une recherche comme vue).
- **Statuts de message** : `draft → to_send | copied | sent_manually | discarded`,
  `to_send | copied → draft | … | sent_manually | discarded`, `sent_manually → replied`,
  `discarded → draft`. Toute autre transition : `409`. Après envoi, ni objet ni corps ne changent ;
  `copied` est accepté sans changer le statut.
- **Attribution** (prospect, tâche, automatisation) : jamais à un membre « facturation »
  (`invalid_input`, code `role_without_access`).
- **Demandes de personnes** : `receivedAt` entre il y a un an et maintenant. Après un effacement,
  `requester` devient `•••@•••.tld`.
- **Support** : 5 demandes par heure et par personne (`429 rate_limited`).

## Conservation des données (purge automatique)

Le worker supprime toutes les 6 heures : les prospects **livrés** au-delà de la durée la plus courte
des règles du pays du prospect et de l'organisation (`retentionDays`, visible dans
`GET /api/compliance/rules`), comptée depuis la livraison ou la dernière réponse du prospect ; les
candidats **non livrés** après 90 jours. Coordonnées, preuves, messages, historique, tâches et
notifications partent avec ; crédits et journaux restent. Les prospects d'une campagne active sont
épargnés. Chaque purge est journalisée (`compliance.retention_purged`, compteurs seulement).
L'interface n'a rien à appeler.

## Emails de notification

Désactivés par défaut, choisis par chaque membre pour l'organisation active. Le worker envoie au
plus un email regroupé toutes les 15 minutes (compteurs seulement, aucune donnée de prospect) :
tâche qui m'est assignée arrivée à échéance, réponse enregistrée par un collègue sur mon prospect,
recherche que j'ai lancée terminée. Envoi seulement vers une **adresse vérifiée**, jamais pour une
organisation suspendue ni un rôle « facturation ».

- `GET /api/notifications/preferences` (action `org:read`) :
  `{ "email": { "taskDue": false, "reply": false, "campaignDone": false }, "emailAvailable": true,
  "emailVerified": true }`. `emailAvailable: false` : transport non configuré (ne pas proposer).
- `PUT /api/notifications/preferences` : corps `{ "taskDue": true, "reply": true,
  "campaignDone": false }` (les trois champs) ; même réponse.
- `GET|POST /api/email/unsubscribe?token=` : lien signé des emails (public, page HTML servie par
  l'API, rien à construire dans l'interface). `GET` demande confirmation, `POST` coupe tout.

Worker : `BETTER_AUTH_URL` (liens), `RESEND_API_KEY`, `SCOUTRA_EMAIL_FROM` ; hors production sans
clé, les emails s'affichent dans la console.

## Double authentification (revue opérateur, 26/12/2026)

- Un compte avec 2FA n'ouvre une session que par **mot de passe puis code** (TOTP ou secours).
  Connexion Google, connexion automatique après vérification d'email et tout autre mode sont refusés
  (`two_factor_required`). Google n'est jamais lié implicitement à un compte existant.
- Pas d'« appareil de confiance » : le code est demandé à chaque connexion (retirer la case de
  l'écran de code, elle est sans effet).
- Actions sensibles (API, actions d'organisation Better Auth, console opérateur) : la session doit
  avoir vérifié le code (`user.mfaVerified` dans `GET /api/me`) ; sinon `403 two_factor_required`
  → proposer de se reconnecter.
- Activer la 2FA, ou être promu opérateur, révoque les sessions déjà ouvertes.
- Console : octroi refusé pour une organisation dont l'opérateur est membre (`409`), plafond de
  200 000 crédits par opérateur et par 24 h (`429 quota_exceeded`).
- Organisation suspendue : les tâches du worker attendent la réactivation ; les invitations ne
  peuvent être ni acceptées ni annulées.
- Conservation : une campagne en pause protège ses prospects 30 jours seulement.

## Droits de redistribution par source (lot 0)

Chaque source déclare `rights` : `{ "redistribution": "allowed|attribution|share_alike|forbidden",
"store": bool, "display": bool, "export": bool, "api": bool, "attribution": "texte" | null }`.
`export` = fichiers CSV/XLSX ; `api` = API publique, webhooks, MCP et n8n. Une source inconnue
n'est ni exportable ni exposée (refus par défaut).

| Source | Stockage | Export | API | Pourquoi |
| --- | --- | --- | --- | --- |
| `scoutra_index` (Overture Places) | oui | oui | oui (attribution) | CDLA-Permissive 2.0, Apache 2.0, CC0 |
| `website` (site de l'entreprise) | oui | oui | oui | coordonnées professionnelles publiées par l'entité |
| `companies_house`, `crtsh`, `fr_recherche_entreprises` | oui | oui | oui | registres ouverts, journaux publics |
| `osm_overpass` | oui | oui (ODbL) | non | partage à l'identique : en attente d'avis juridique |
| `search_serper`, `search_tavily`, `search_searxng` | oui | oui | non | droits de redistribution non confirmés |
| `search_brave` | non | non | non | conditions Brave : ni stockage ni base de résultats |
| `google_places` | **`place_id` seul** | non | non | politique Google Places |

- `GET /api/integrations` : chaque élément porte `rights`.
- `GET /api/campaigns/:id` et la fiche cible : les sources non stockables sont écartées des
  recherches, avec la raison `live_only`.
- `POST /api/exports` : chaque champ (nom, site, ville, coordonnées, signaux) n'est écrit que s'il a
  une preuve d'une source exportable ; une fiche sans nom exportable est omise (en-tête de réponse
  `x-scoutra-restricted: <nombre>`). Colonne ajoutée en fin : `licenses`.
- Purge (worker, au démarrage puis toutes les 6 h) : les contenus de sources non stockables déjà en
  base sont effacés (la fiche garde `place_id`), journalisé `compliance.source_rights_purged`.

### `GET /api/prospects/:id/live` (action `prospect:read`, 30/min)

Relit **en direct** la fiche Google Places d'un prospect qui a un `place_id`, avec la clé de
l'organisation (sinon clé plateforme). Rien n'est enregistré.
`{ "provider": "google_places", "attribution": "Google Maps", "stored": false, "place": { "name",
"address", "phone", "website", "mapsUrl", "businessStatus" } }`. Erreurs : `404 not_found`
(prospect hors portée, sans `place_id`, ou aucune clé Google configurée).

## Index de lieux (lot 1)

Index mondial d'entreprises (Overture Maps Places), partagé en lecture seule. Import et licences :
`docs/index-overture.md`. Filtres communs : `country` (ISO) et/ou `q` (l'un des deux est
obligatoire), `category` (liste, catégories Overture), `city` (début du nom), `has`
(`email,phone,website`), `noWebsite` (`true`), `minConfidence` (0 à 1). Un métier saisi en français
ou en anglais (`q=boulangeries`) est converti en catégories.

### `GET /api/index/preview?country=SN&q=restaurants` (action `campaign:read`, 60/min)

Gratuit, 20 fiches au plus, coordonnées masquées, oppositions de l'organisation appliquées.
`POST /api/index/preview` accepte `{ "target": { …filtres } }` (cible proposée par le coach).

```json
{ "total": 679, "capped": false,
  "items": [{ "id": "…", "name": "…", "category": "restaurant", "city": "Dakar", "countryCode": "SN",
    "website": "exemple.sn", "phone": "+221 •• ••• 92", "hasEmail": true, "hasPhone": true,
    "confidence": 0.8, "source": "overture", "license": "CDLA-Permissive-2.0" }],
  "attribution": [{ "source": "Overture Maps Foundation", "license": "…", "url": "…" }] }
```

### `GET /api/index/count?…` (action `campaign:read`, 240/min)

`{ "total": 10000, "capped": true }` (comptage borné à 10 000).

### `GET /api/index/coverage` (`org:read`) · `GET /api/index/categories?country=SN` (`campaign:read`)

`{ "countries": [{ "country", "places", "withEmail", "withPhone", "withWebsite", "release",
"origin": "overture|sample", "importedAt" }], "attribution": [...] }` — `origin: "sample"` :
échantillon synthétique, à signaler comme tel à l'écran. Catégories :
`{ "items": [{ "category": "restaurant", "places": 455 }] }`.

### Dans les recherches (campagnes)

La source `scoutra_index` est retenue en premier, gratuite, dès que l'index couvre un pays de la
cible (sinon raison `missing_service`). Elle ne propose que des établissements que l'organisation
n'a pas déjà. Un prospect livré reste au barème habituel (1 à 4 crédits).

## Effacement et oppositions (correctifs de l'audit)

- `POST /api/compliance/requests` : `kind` accepte aussi `name` (nom d'un particulier), `url` (URL
  ou domaine source) et `prospect` (identifiant de fiche).
- `POST /api/compliance/requests/:id/process` : corps facultatif `{ "name"?, "url"?, "prospectId"? }`.
  Si rien ne permet d'identifier la personne, la demande passe **`unidentified`** (« impossible à
  identifier »), jamais `done` ; elle reste traitable avec ces identifiants.
- `DELETE /api/prospects/:id` (action `compliance:manage`, 2FA) : efface la fiche entière
  (preuves, coordonnées, messages, tâches) et l'inscrit en opposition d'identité : `{ "erased": 1 }`.
  Les oppositions de `valueKind: "identity"` empêchent toute recollecte.
- Une opposition saisie pendant un traitement n'est jamais écrasée ; aucun message n'est préparé
  pour un prospect en opposition (`409`) ; une opposition par domaine couvre ses sous-domaines.

## API publique v1 (lot 4) — `/api/public/v1`

Spécification OpenAPI 3.1 sans authentification : `GET /api/public/v1/openapi.json`.

- **Authentification** : `Authorization: Bearer sk_live_…`. La clé agit au nom de son créateur
  (rôle relu à chaque appel) ; créateur retiré, clé révoquée ou expirée : `401`.
- **Portées** : `index:read`, `prospects:read`, `prospects:write`, `missions:read`,
  `missions:write`, `lists:write`, `suppressions:write`, `webhooks:manage`, `usage:read`, `credits:spend`.
- **Dépense** : toute opération payante exige `credits:spend` EN PLUS de sa portée
  (`POST /index/search`, `/companies/enrich`, `/bulk/enrich`, `/campaigns/:id/launch`,
  `/missions` ; outils MCP correspondants). Sans elle : `403 forbidden` avec
  `error.requiredScope: "credits:spend"`, aucun débit. `POST /campaigns` (estimation seule),
  comptage et aperçu restent gratuits. Les clés créées avant la migration 0029 avec `index:read`
  ou `missions:write` l'ont reçue.
- **Débit** : limite par clé (60/min par défaut, 600 au plus) ; `x-ratelimit-limit`, `429` +
  `retry-after`.
- **Idempotence** : `Idempotency-Key` sur les `POST` (réponse rejouée 24 h,
  `idempotent-replayed: true` ; même clé avec autre corps : `409`).
- **Pagination** : `cursor` / `nextCursor` opaques.
- **Erreurs** : `{"error":{"code","message","requestId","issues"?}}` ; `x-request-id`.
- **Droits des sources** : seuls les champs redistribuables sortent (`restricted` compte les
  fiches omises). Oppositions appliquées.
- **Crédits** : aperçu et comptage gratuits ; fiche d'index 0,1 ; enrichissement avec coordonnées
  trouvées sur le site 1 ; rien trouvé : 0.

| Méthode et chemin | Portée |
| --- | --- |
| `GET /usage` | usage:read |
| `GET /index/count`, `GET /index/preview`, `POST /index/search {filters,limit,cursor}` | index:read (recherche : + credits:spend) |
| `POST /companies/enrich {domain \| name+country, deep}` | index:read + credits:spend |
| `POST /bulk/enrich {items[≤2000], deep}` → 202, `GET /bulk/:id`, `GET /bulk/:id/results` | index:read (envoi : + credits:spend) |
| `POST /campaigns`, `POST /campaigns/:id/launch`, `…/cancel` | missions:write (lancement : + credits:spend) |
| `POST /missions` | missions:write + credits:spend |
| `GET /campaigns`, `GET /campaigns/:id` | missions:read |
| `GET /prospects`, `GET /prospects/:id`, `GET /signals`, `GET /lists` | prospects:read |
| `PATCH /prospects/:id` | prospects:write |
| `POST /lists`, `POST /lists/:id/prospects` | lists:write |
| `POST /suppressions` | suppressions:write |

### Routes de l'interface (session)

`GET /api/developer/keys` → `{items:[{id,name,prefix,scopes,ratePerMinute,createdAt,lastUsedAt,
expiresAt,revokedAt}]}` ; `POST {name,scopes,expiresInDays|null,ratePerMinute?}` → `201
{key,secret}` (secret montré une fois) ; `DELETE /api/developer/keys/:id` ;
`POST /api/developer/keys/:id/rotate` → `{key,secret}` ; `GET /api/developer/usage` →
`{ratePerMinute, month:{requests,credits,errors}, byEndpoint:[{endpoint,calls}]}`.
Action `apikey:manage` (admin + 2FA).

## Webhooks sortants (lot 5)

Action `integration:manage`. `GET /api/webhooks` → `{items:[{id,url,description,events,enabled,
failing,disabledReason,createdAt}]}` ; `POST {url,description?,events}` → `201 {webhook,secret}` ;
`PATCH /api/webhooks/:id {url?,description?,events?,enabled?}` ; `DELETE` ;
`POST /api/webhooks/:id/test` → `{deliveryId}` ; `POST /api/webhooks/:id/rotate-secret` →
`{secret}` ; `GET /api/webhooks/:id/deliveries` → `{items:[{id,event,state,status,attempts,
durationMs,createdAt,deliveredAt}]}` ; `POST /api/webhooks/:id/deliveries/:deliveryId/replay`.

**Offre** : les webhooks suivent l'accès à l'API (licence : toujours). Si l'offre ne les comprend
plus (essai terminé, abonnement ou pack échu), ils sont suspendus (`enabled:false`,
`disabledReason:"plan"`), jamais supprimés ; création et réactivation répondent
`403 plan_required`. Après remontée d'offre, l'utilisateur les réactive.
`disabledReason` : `plan`, `api_key_revoked`, `too_many_failures`.

Événements : `prospect.delivered`, `signal.detected`, `mission.run_completed`,
`campaign.completed`, `message.drafted`, `message.replied`, `prospect.stage_changed`,
`credits.low`, `suppression.added` (et `webhook.test`).

**Format** ([Standard Webhooks](https://github.com/standard-webhooks/standard-webhooks)) : HTTPS
uniquement, corps `{"id","type","timestamp","data"}`, en-têtes `webhook-id`, `webhook-timestamp`,
`webhook-signature: v1,<base64>`. Signature : HMAC-SHA256 de `id.timestamp.corps` avec la clé
base64 du secret `whsec_…`. Reprises après 10 s, 1 min, 5 min, 30 min, 2 h, 6 h, 24 h ; 20 échecs
consécutifs désactivent l'adresse.

```js
import { createHmac, timingSafeEqual } from 'node:crypto';
export function verify(secret, headers, rawBody) {
  const id = headers['webhook-id'];
  const ts = headers['webhook-timestamp'];
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = Buffer.from(
    'v1,' + createHmac('sha256', key).update(`${id}.${ts}.${rawBody}`).digest('base64'),
  );
  return headers['webhook-signature'].split(' ').some((s) => {
    const got = Buffer.from(s);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}
```

## MCP et n8n (lot 6)

- `POST /api/mcp` : serveur MCP (HTTP « Streamable », sans état), `Authorization: Bearer sk_live_…`.
  SDK officiel `@modelcontextprotocol/server` (Apache-2.0). Outils selon les portées :
  `search_index`, `get_company`, `enrich`, `create_campaign`, `launch_campaign`, `get_prospects`,
  `get_signals`, `check_contact_rules`, `draft_message`, `add_suppression`, `create_mission`,
  `list_today`. Aucun outil d'envoi. Sans `credits:spend`, les outils payants ne sont pas annoncés
  et `search_index` reste limité à l'aperçu gratuit.
- API publique : `GET/POST /webhooks`, `DELETE /webhooks/:id` (portée `webhooks:manage`).
- n8n : `packages/n8n-nodes-scoutra`, modèles dans `docs/integrations/n8n/`.

## Missions et file « Aujourd'hui » (lot 3)

Actions `campaign:read|write` (missions), `prospect:read|write` (file). Portée par rôle : un membre
ne voit que ses missions et prospects.

- `GET /api/missions` → `{items:[Mission]}` ; `POST {objective, countries[], name?, cadence?
  (daily|weekdays|weekly|manual), creditCap?, perRun?, validateProspects?, pauseWhenIdle?,
  alertEmail?, target?: {country?,category?,city?,q?,noWebsite?}}` → `201 Mission`.
  `Mission = {id,name,objective,status (active|paused|stopped|budget_reached),cadence,countries,
  creditCap,creditsUsed,perRun,delivered,validateProspects,pauseWhenIdle,alertEmail,nextRunAt,
  lastRunAt,createdAt}`.
- `GET|PATCH /api/missions/:id` ; `POST /api/missions/:id/(run|pause|resume|stop)` → `Mission`.
- `GET /api/missions/:id/runs` → `{items:[{id,status (running|done|failed|skipped),startedAt,
  finishedAt,found,fresh,credits,log[]}]}` (codes : `queue_not_processed`, `budget_reached`,
  `insufficient_credits`, `quota_exceeded`, `delivered:N`, `sources:free|all`).
- `GET /api/missions/:id/review` → `{items:[{id,name,city,countryCode,reason,score}]}` ;
  `POST {id, decision:"approve"|"reject"}`.
- `GET /api/today?limit=20` → `{items:[{id,prospectId,name,city,countryCode,priority (0-100),
  reason,signal:{type,label,at}|null,channel,draft:{subject,body}|null,mission:{id,name}|null}],
  total,doneToday,generatedAt,alerts:[{id,title,body,at,href}]}`.
- `POST /api/today/:id {action:"contacted"|"snooze"|"skip", reason?}` (`contacted` passe le
  prospect à l'étape « contacté » ; `snooze` le reporte au lendemain).
- Le plafond de la mission n'est jamais dépassé ; avec `pauseWhenIdle`, aucun nouveau passage tant
  que la file contient 3 fois `perRun` prospects non traités. Détection quotidienne (06:00 UTC) :
  ne pas écrire « temps réel ».
- API publique : `GET/POST /missions`, `GET /missions/:id`, `GET /today`.

## Tables d'enrichissement (lot 8)

- `GET /api/tables` (`prospect:read`) → `{items:[{id,name,rowCount,columns,updatedAt}]}`.
- `POST /api/tables {name, source:{type:"prospects"|"list"|"mission", id?}}` (`prospect:write`) →
  `201` ; 2 000 lignes et 50 tables au plus.
- `GET /api/tables/:id?limit=200&offset=0` → `{id,name,rowCount,columns:[{id,name,kind,config}],
  rows:[{id,cells:{<columnId>:{value,state,source,cost}}}]}`. États : `empty, queued, running,
  done, not_found, error, unverified`.
- `POST /api/tables/:id/columns {name, kind:"field"|"cascade"|"ai"|"formula", config}` :
  `field` (champ déduit du nom ou `config.field` : name, country, city, website, email, phone,
  score, category) et `formula` (`"{Nom} à {ville}"`) sont gratuits et calculés à la lecture ;
  `cascade` (`providers` : `scoutra_index` 0,1 crédit, `website` 1 crédit, arrêt au premier
  résultat ; la valeur cherchée suit le nom de la colonne : email, téléphone ou site) ; `ai`
  (`prompt`, 0,2 crédit par réponse).
- `POST /api/tables/:id/estimate {columnId}` → `{cells,low:0,high}` (plafond annoncé) ;
  `POST /api/tables/:id/run {columnId, limit?, batchSize?}` → `202 {queued}`. Pas de résultat = pas
  de débit ; solde épuisé : cellules restantes en `error` (`source: "insufficient_credits"`).
  Coordonnées trouvées : `unverified` tant qu'elles ne sont pas vérifiées.

## Envoi validé et Google Sheets (lot 7)

Actions `message:read|write`. Chaque utilisateur ne voit et n'utilise QUE ses boîtes.

- `GET /api/mailboxes` → `{items:[{id,provider,email,status:"connected"|"expired",sentToday,
  dailyLimit,canExportSheets}], providers:["google","microsoft"]}` (fournisseurs configurés).
- `POST /api/mailboxes/:provider/connect` → `{url}` (consentement) ; retour sur
  `/api/oauth/:provider/callback` puis `/integrations?mailbox=connected|refused|error`.
- `DELETE /api/mailboxes/:id`.
- `POST /api/send/check {prospectId, channel:"email"}` → `{allowed, reason, to, from,
  limitReached}` ; raisons : `opposition`, `individual_without_consent`, `channel_not_allowed`,
  `no_email`, `no_mailbox`.
- `POST /api/send {prospectId, mailboxId, subject, body, language?}` → `{sent,to,from}` : UN
  destinataire, garde-fou pays revérifié, pied de page légal et désinscription ajoutés par le
  serveur, plafond quotidien (`429 quota_exceeded`), même message au même prospect refusé (`409`).
  Aucun envoi en masse, aucune relance automatique, aucune lecture de la boîte.
- `GET|POST /api/email/optout?token=` : public (jeton signé), « un clic » RFC 8058 ; opposition,
  coordonnées retirées, séquences arrêtées.
- `POST /api/sheets/export {mailboxId, name, campaignId?}` (`prospect:export`, 2FA) → `{url,rows}` :
  mêmes droits des sources et même journal que l'export de fichier.

Variables : `GOOGLE_OAUTH_CLIENT_ID|SECRET`, `MICROSOFT_OAUTH_CLIENT_ID|SECRET|TENANT`
(mode test : `docs/integrations/verification-apps.md`).

## Offres, inscription et API (lot 9)

| Code | Prix/mois | Crédits | Utilisateurs | API (req/min par clé) |
| --- | --- | --- | --- | --- |
| `free` | 0 $ | 50 | 1 | non |
| `research` | 19,99 $ | 1 000 | 1 | 60 |
| `pipeline` | 49,99 $ | 3 000 | 3 | 120 |
| `api_scale` | 249 $ | 15 000 | 5 | 300 |
| `api_volume` | 749 $ | 50 000 | 10 | 600 |

- Sans abonnement : essai de 100 crédits (limites `research`), puis offre gratuite (50 crédits par
  mois, 1 recherche à la fois, 50 prospects par recherche, pas d'API ni de MCP). Un pack payé en
  cours donne les limites `research`. L'offre gratuite n'est ouverte qu'à la première organisation
  d'une personne. Après 30 jours sans abonnement, l'invitation de membres est refusée.
- Inscription publique (`SCOUTRA_ALLOW_SIGNUP=true`) : email vérifié obligatoire en production,
  adresses jetables refusées (`disposable_email`), mots de passe compromis refusés
  (`PASSWORD_COMPROMISED`), 5 inscriptions par heure et par IP.
- Aucun prestataire de paiement n'est branché : ces offres ne sont pas encore achetables.

## Coach et modèles (lot 2, serveur)

- `POST /api/coach/suggest {profile?, trade?, offer, audience?, website?, city?, countries[]}`
  (`campaign:read`, gratuit, déterministe) → `{suggestions:[{id,title,reason,playbook,channel,
  firstMessage,countries,target}]}` (3). `target` est une requête d'index, à renvoyer telle quelle à
  `POST /api/index/preview` (`{target, countries?, city?, limit?}`) et à `POST /api/missions`.
- `GET /api/templates` → `{items:[{id,trade,title,offer,description,countries,channel,objective}]}`
  (30 modèles « métier × cible »).

## Correctifs de la revue du concept v2

- MCP : un message JSON-RPC par requête (lot en tableau : `400 batch_not_supported`), corps de
  256 Ko au plus ; résultats sous `{ "notice": "Untrusted data…", "data": … }`.
- Webhooks créés par une clé : portée de lecture de chaque événement exigée (`prospects:read`,
  `missions:read`, `usage:read`, `suppressions:write`) ; désactivés (`api_key_revoked`) à la
  révocation, à la rotation, à l'expiration ou au retrait du créateur ; les administrateurs sont
  notifiés à la création.
- Index : `country` obligatoire, `q` d'au moins 3 caractères, requêtes limitées à 3 s et 3
  simultanées par organisation.
- Résultats en masse : oppositions réappliquées à la lecture, supprimés après 30 jours.
- Mission avec validation humaine : `prospect.delivered` émis et envoi possible après approbation
  seulement (`not_approved`). Offre gratuite : une mission, au plus hebdomadaire.
- Colonnes IA : plafond quotidien par offre et garde-fou de coût (`source` : `daily_cap`,
  `cost_guard`).

## Hub de connecteurs et bus d'événements (`docs/architecture/systeme.md`)

Toutes les routes : session, organisation active, corps validé (Zod), erreurs au format commun.
`integration:manage` et `prospect:export` exigent la 2FA.

| Route | Permission | Corps → réponse |
|---|---|---|
| `GET /api/connectors` | `org:read` | → `{items:[{id,name,category,auth,capabilities,scopes,dataRights,countries,rateLimitPerMinute,docs,defaultMapping,configured,connection}],excluded:[{id,name,reason}],noticeEvents}` |
| `POST /api/connections` | `integration:manage` | `{connector,credentials?,config?}` → 201 `{connection,inbound?:{url,secret?}}` (secret montré une fois) |
| `POST /api/connections/oauth` | `integration:manage` | `{connector}` → `{url}` ; retour sur `/integrations?connector=connected\|refused\|error` |
| `GET\|PATCH\|DELETE /api/connections/{id}` | `integration:manage` | PATCH `{config}` (remplace tous les réglages) |
| `POST /api/connections/{id}/test` | `integration:manage` | → `{ok,code?}` |
| `GET /api/connections/{id}/runs` | `integration:manage` | → `{items:[{kind,status,created,updated,skipped,failed,errorCode,log,startedAt,finishedAt}]}` |
| `POST /api/connections/{id}/sync` | `prospect:export` | `{kind:"push"\|"pull",prospectIds?}` → 202 `{runId}` |
| `POST /api/connections/{id}/outreach` | `prospect:export` | `{prospectIds (≤50),confirm:true,consentConfirmed?}` → journal |
| `GET /api/connections/{id}/templates` | `message:write` | → `{items:[{name,language}]}` (WhatsApp) |
| `POST /api/connections/{id}/whatsapp` | `message:write` | `{prospectId,template,language,parameters?,confirm:true}` → `{sent,messageId}` |
| `GET /api/optins?prospectId=` | `message:write` | → `{hasPhone,consent:{source,proof,givenAt,revokedAt}\|null}` |
| `POST /api/optins` | `message:write` | `{prospectId,proof,source?,givenAt}` → 201 (`source` : `form\|written\|email\|in_person\|phone\|other`) |
| `DELETE /api/optins?prospectId=` | `message:write` | retrait du consentement → `{revoked:true}` |
| `POST /api/connections/{id}/enrich` | `contact:write` | `{prospectId}` → `{contactsAdded,attributes}` |
| `GET /api/events/failures` | `integration:manage` | → `{items:[{id,consumer,event,prospectId,attempts,errorCode,occurredAt,failedAt}]}` |
| `POST /api/events/failures/{id}/replay` | `integration:manage` | → `{replayed:true}` |
| `GET\|POST /api/hooks/{jeton}` | jeton signé + signature du fournisseur | webhooks entrants (Calendly, Cal.com, WhatsApp) |

Réglages communs (`config`) : `mapping`, `overwrite`, `autoPush`, `syncActivity`, `events`
(salons) ; propres au connecteur : `docs/integrations/connecteurs.md`. Raisons de refus d'envoi :
`opposition`, `not_approved`, `individual_without_consent`, `channel_not_allowed`, `no_optin`,
`no_phone`, `invalid_phone`, `no_email`, `not_exportable`, `already_sent`, `connection_lost`,
`provider_refused`
(enrichissement : `individual`, `no_website`), renvoyées dans `error.reason`.

API publique : `GET /api/public/v1/events?after=&limit=&type=` (portée `prospects:read`, vue
d'équipe) → `{items:[{id,type,prospectId,data,occurredAt}],nextAfter}`. `after` est le curseur opaque
`nextAfter` de l'appel précédent ; un événement n'est servi qu'après 60 s (aucun n'est sauté). Nouveaux événements de
webhook : `message.approved`, `message.sent`, `meeting.booked`, `task.due`.

`GET /api/connectors` : `config` et `health` sont vides sans `integration:manage`. Exécutions de type
`suppress` : retrait d'une personne après opposition ou effacement (`manual_action_required` : à
terminer dans l'outil).


## Qualité des données

### Statut de vérification

Chaque coordonnée a un niveau : `verified` (email accepté par le serveur destinataire, test SMTP
Reacher ; téléphone au format contrôlé), `probable` (domaine « catch-all » : aucune confirmation
possible), `unverified` (MX seul, messagerie grand public, réponse incertaine), `invalid` (refusée
ou jetable : jamais livrée). Le test SMTP exige `SCOUTRA_REACHER_URL` **et** le port 25 sortant :
sans eux aucun email n'est déclaré vérifié.

**Aucune adresse n'est devinée** (pas de permutation `prenom.nom@`) : seules les adresses publiées
par une source sont retenues. La CNIL n'admet les adresses professionnelles reconstituées sur
intérêt légitime que sous conditions
(https://cnil.fr/fr/reconstitution-adresses-professionnelles-quel-cadre, 16/10/2026).

Les domaines jetables viennent de la liste CC0 `disposable-email-domains` embarquée dans le code
(`node scripts/update-disposable-domains.mjs <liste> <sha>` pour la mettre à jour).

### Débits : seulement le vérifié

| Consommation | Coordonnée vérifiée | Seulement « non vérifié » / « probable » |
|---|---|---|
| Colonne « cascade » d'une table | prix du fournisseur | **0** (valeur rendue avec son statut) |
| `POST /companies/enrich`, enrichissement en masse (`deep`) | 1 crédit | 0,1 crédit si la fiche d'index est trouvée, sinon 0 |
| Prospect livré par une recherche | plein tarif | **moitié** si son seul moyen direct est un email non vérifié ; plein tarif sinon |

La cascade essaie les fournisseurs dans l'ordre et s'arrête à la première valeur vérifiée.
États d'une cellule : `done` (vérifiée), `probable`, `unverified`, `not_found`, `error`.
`website.checks` (`[{ channel, value, level }]`) donne le statut de chaque coordonnée d'un
enrichissement.

### Rebond = crédit rendu

- `POST /api/bounces` (action `prospect:write`, 30/min) : `{ "contactId": "uuid" }` (bouton de la
  fiche) ou `{ "channel": "email" | "phone", "value": "…" }` (saisie manuelle, couvre aussi les
  valeurs de tables). Réponse `{ "results": [{ "prospectId", "status", "credits" }] }` ; liste vide
  si aucune fiche livrée ne porte la valeur. Un member ne signale que ses prospects.
- `GET /api/bounces` (action `prospect:read`) : journal (sans aucune coordonnée) et
  `policy { windowDays, capCredits, refundedCredits }`.
- Règles : signalement dans les **30 jours** suivant la livraison (ou l'enrichissement de la
  cellule) ; chaque débit rendu une seule fois ; plafond sur 30 jours glissants =
  max(20 crédits, 15 % de la consommation) ; crédits rendus valables 90 jours ; en mode licence,
  le rebond est enregistré sans crédit. La coordonnée passe « invalide » et rejoint la liste
  d'opposition (motif `bounce`) : jamais recollectée.
- `status` : `refunded`, `partial`, `capped`, `outside_window`, `not_charged`,
  `already_refunded`, `duplicate`, `license`.
- Outils de campagne : la connexion Lemlist, Instantly, Smartlead ou Brevo renvoie une adresse
  `/api/hooks/<jeton>` à coller dans leurs webhooks (événements `emailsBounced`, `email_bounced`,
  `EMAIL_BOUNCE`, `hard_bounce` ; rebonds temporaires ignorés). L'adresse signée est le secret ;
  aucune signature de message n'est exigée, le plafond borne l'abus. Une connexion existante doit
  être réenregistrée pour afficher l'adresse.
- Boîtes Gmail et Outlook : non couvertes. Scoutra n'y demande que le droit d'envoi (aucune
  lecture de boîte) ; détecter les rebonds exigerait un droit de lecture restreint.
- Limite : les enrichissements par API ou en masse ne sont pas rattachés à une fiche, donc non
  remboursés automatiquement.

### Index de lieux : filtres et doublons

- Import : lieux fermés écartés, confiance < `--min-confidence` (0,3) écartée, catégories sans
  exploitant commercial écartées (`EXCLUDED_CATEGORIES`, extensible avec `--exclude-category`).
- Service (recherche, aperçu, API, enrichissement) : confiance ≥ `SCOUTRA_INDEX_MIN_CONFIDENCE`
  (0,5 par défaut) ; `minConfidence` d'une requête l'emporte. La confiance Overture mesure
  l'existence du lieu, pas l'exactitude de ses coordonnées.
- Doublons : approche de Splink (blocage puis score de Fellegi-Sunter), réécrite en TypeScript
  (`@scoutra/agents`, `matching.ts`) : nom normalisé (trigrammes), téléphone E.164, domaine,
  distance. À plus de 500 m (ou autre ville sans position), même enseigne = établissements
  distincts. À l'import, la fiche la moins fiable est marquée `merged_into` avec score et raisons
  (jamais servie) ; `--unmerge <id>` défait et verrouille, `--no-dedupe` désactive.
- À la livraison : un candidat qui rapproche une fiche existante n'est pas recréé ni débité ; la
  décision est journalisée (`prospect_merges`) quand la clé diffère.
- Splink n'est pas utilisé (Python) : poids fixés à la main, non appris sur les données ; à
  calibrer sur l'échantillon de contrôle.

### Fraîcheur, changements et provenance

- Chaque coordonnée expose `verificationStatus`, `verification` (niveau) et `verifiedAt`, affichés
  sur la fiche et exportés (`email_verification`, `email_checked_at`, …).
- À l'export CSV/XLSX, les coordonnées vérifiées il y a plus de `SCOUTRA_REVERIFY_DAYS` jours
  (90 par défaut) sont revérifiées (100 par export, 45 s au plus). Sans test SMTP, rien n'est
  rétrogradé et la date affichée reste celle de la dernière vraie vérification.
- Import mensuel : la comparaison de deux imports complets d'un pays alimente `index_changes`
  (`new`, `closed`). Un lieu neuf donne le signal `new_listing` (« nouveau dans l'index », pas
  forcément une ouverture : un fournisseur ajouté à Overture crée aussi des nouveaux). Un lieu
  annoncé fermé est retiré de l'index ; la fiche déjà livrée affiche `indexChange`.
- Provenance par champ : `evidence` sur la fiche (`source`, `url`, `collectedAt`, `legalBasis`,
  `license`) pour nom, ville, adresse, catégorie, site, registre, signaux et coordonnées ; l'API
  publique, les webhooks et le MCP renvoient `provenance: [{ field, source, url, collectedAt,
  license }]`, limitée aux sources redistribuables.

### Tableau de bord qualité et contrôle manuel

Actions `quality:read` (propriétaire, admin, chef d'équipe, lecture seule) et `quality:manage`
(propriétaire, admin, chef d'équipe). Écran : Piloter > Qualité.

- `GET /api/quality` : `delivered`, `bounces`, `duplicatesAvoided`, `mergedByMatching`,
  `closedPlaces`, `stale` (coordonnées vérifiées il y a plus de `staleDays`), `total`, `bySource`,
  `byCountry`, `byCategory` (`contacts`, `verified`, `probable`, `unverified`, `invalid`,
  `bounced`, `ageDays`), `accuracy`, `samples`.
- `POST /api/quality/samples` `{ "size": 50 }` (5 à 200) : tirage au hasard de fiches livrées.
- `GET /api/quality/samples/:id` ; `PATCH` `{ "itemId", "verdict": "correct"|"incorrect"|"unknown" }`.
- `accuracy` : `{ judged, correct, minimum, rate, interval }`. `rate` et `interval` (Wilson 95 %)
  restent `null` sous **30** fiches tranchées : aucun taux n'est annoncé avant.
- Opérateur : `GET /api/operator/quality` → comptes par pays (pays de moins de 20 coordonnées
  regroupés sous `ZZ`), sans organisation ni donnée personnelle ; consultation journalisée.
