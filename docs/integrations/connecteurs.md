# Connecteurs : ce qu'il faut créer chez chaque fournisseur

État : **tous les clients sont écrits et testés avec des réponses simulées. Aucun n'a encore été
essayé avec un vrai compte** ; les adresses et formats d'API sont à confirmer à la première
connexion réelle. Coûts et délais indicatifs, à vérifier chez le fournisseur.

Adresse de retour OAuth (la même partout) : `{BETTER_AUTH_URL}/api/oauth/connectors/callback`.
En licence auto-hébergée, chaque client crée ses propres applications.

## Applications OAuth (à créer par l'éditeur de l'instance)

| Connecteur | À créer | Portées | Variables d'environnement | Gratuité et validation |
|---|---|---|---|---|
| <a id="hubspot"></a>HubSpot | compte développeur → app publique | `crm.objects.contacts.read`, `.write` | `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET` | gratuit ; 25 installations avant référencement |
| <a id="pipedrive"></a>Pipedrive | Developer Hub → app (portées `base`, `contacts:full`) | idem | `PIPEDRIVE_CLIENT_ID`, `PIPEDRIVE_CLIENT_SECRET` | gratuit ; revue pour la Marketplace |
| <a id="salesforce"></a>Salesforce | External Client App, PKCE activé | `api`, `refresh_token` | `SALESFORCE_CLIENT_ID`, `SALESFORCE_CLIENT_SECRET` | édition Developer gratuite ; API payante selon l'édition du client |
| <a id="zoho"></a>Zoho CRM | console API → client « Server-based » | `ZohoCRM.modules.leads.ALL`, `…notes.CREATE` | `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET` | gratuit ; comptes du centre `.com` seulement pour l'instant |
| <a id="google_sheets"></a>Google Sheets | même projet que Gmail, API Sheets activée, ajouter l'adresse de retour ci-dessus | `drive.file` (fichiers créés par Scoutra) | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | gratuit ; voir `verification-apps.md` |

## Clés et webhooks (à créer par le client dans son compte)

| Connecteur | Ce que le client fournit | Réglages | Remarques |
|---|---|---|---|
| <a id="brevo_crm"></a>Brevo CRM | clé API v3 | — | offre gratuite |
| <a id="airtable"></a>Airtable | jeton personnel (`data.records:read/write`, base choisie) | `baseId`, `table` | colonnes nommées comme le mappage |
| <a id="notion"></a>Notion | jeton d'intégration interne, base partagée avec l'intégration | `databaseId` | la colonne titre reçoit le nom ; colonnes inconnues ignorées |
| <a id="slack"></a>Slack | URL de webhook entrant (app Slack → Incoming Webhooks) | `events` | gratuit ; un message d'essai est posté |
| <a id="teams"></a>Microsoft Teams | URL du flux « Workflows » du canal | `events` | licence Microsoft 365 |
| <a id="discord"></a>Discord | URL de webhook du salon | `events` | gratuit |
| <a id="lemlist"></a>Lemlist | clé API | `campaignId` | offre payante avec API |
| <a id="instantly"></a>Instantly | clé API v2 (portée leads) | `campaignId` | offre payante |
| <a id="smartlead"></a>Smartlead | clé API | `campaignId` | offre payante |
| <a id="brevo"></a>Brevo (campagnes) | clé API v3 | `listId` | une désinscription reste acquise |
| <a id="mailchimp"></a>Mailchimp | clé API (`…-usXX`) | `listId` | consentement exigé ; ajout en `pending` (Mailchimp demande confirmation) ; la prospection à froid est contraire à ses conditions |
| <a id="calendly"></a>Calendly | jeton personnel | — | les webhooks demandent une offre payante ; abonnement créé automatiquement |
| <a id="calcom"></a>Cal.com | rien ; Scoutra affiche une URL et un secret à coller (Settings → Webhooks, événement *Booking created*) | — | gratuit ; secret montré une fois |
| <a id="whatsapp"></a>WhatsApp Business | jeton système, `appSecret`, jeton de vérification choisi | `phoneNumberId`, `wabaId`, `dailyLimit` | Meta : vérification d'entreprise, numéro dédié, modèles approuvés, messages payants. Configurer l'URL affichée dans Meta (champ `messages`) |
| <a id="hunter"></a>Hunter | clé API | — | crédits du client ; adresses génériques seulement |
| <a id="apollo"></a>Apollo | clé API officielle | — | données d'entreprise ; selon l'offre du client |
| <a id="dropcontact"></a>Dropcontact | clé API | — | crédits du client ; adresses génériques seulement |

Les données d'enrichissement s'affichent dans Scoutra mais ne sortent ni par export, ni par API, ni
vers d'autres connecteurs (droits de redistribution).

## Comportement commun

- **Numéros** : stockés et comparés au format international (E.164).
- **Envoi automatique** (`autoPush`, CRM et tableurs) : à chaque `prospect.delivered`.
- **Activité** (`syncActivity`, CRM) : note sur la fiche à chaque changement d'étape, réponse, rendez-vous.
- **Doublons et conflits** : avant de créer, la fiche est cherchée chez le client ; si elle existe,
  elle n'est **pas modifiée** (sauf `overwrite: true`). `sync` en mode `pull` rapproche à l'avance.
- **Mappage** : `config.mapping` = champ de l'outil → `name`, `email`, `phone`, `website`, `city`,
  `country`, `score` ou `url`. Défauts dans le catalogue.
- **Opposition et effacement** : Lemlist, Instantly, Smartlead, Brevo et Mailchimp désinscrivent
  l'adresse ; Airtable, Notion et Sheets retirent l'enregistrement créé ; Salesforce, Zoho et Brevo CRM
  posent le drapeau d'opposition ; HubSpot et Pipedrive reçoivent une note (les administrateurs sont
  avertis qu'il reste à agir). Rien n'est jamais supprimé d'un CRM.
- **`overwrite` désactivé** : aucune fiche existante n'est modifiée, quel que soit l'outil.
- **Limites** : débit par connexion, `Retry-After` respecté, disjoncteur après 5 pannes consécutives.

## <a id="zapier"></a><a id="make"></a><a id="n8n"></a>Zapier, Make, n8n (API publique + webhooks)

Pas d'application dédiée chez Zapier ou Make (publication soumise à leur revue) : les modules
génériques suffisent. Clé d'API (Développeurs → Clés), portées minimales.

- **Déclencheur instantané** : créer dans l'outil un « Webhook » entrant (Zapier : *Webhooks by
  Zapier → Catch Hook* ; Make : *Custom webhook*), puis
  `POST /api/public/v1/webhooks {"url":"…","events":["prospect.delivered","meeting.booked"]}`
  (ou dans l'écran Développeurs). La signature suit Standard Webhooks.
- **Déclencheur par interrogation** : `GET /api/public/v1/events?after={nextAfter}` (conserver
  `nextAfter`).
- **Action** : module HTTP avec `Authorization: Bearer <clé>` et `Idempotency-Key` sur les écritures
  (`/enrich`, `/missions`, `/suppressions`, `/prospects/…`).
- **n8n** : nœud communautaire `packages/n8n-nodes-scoutra`, modèles dans `docs/integrations/n8n/`.

## Exclus volontairement

LinkedIn, Facebook et Instagram : leurs conditions d'utilisation interdisent l'automatisation
(aspiration de profils, messages ou connexions automatiques). Aucun connecteur ne sera fourni.
