# Système d'information de Scoutra

Qui parle à qui, par quel canal, avec quelles garanties. Contrat HTTP : `docs/api.md` ;
connecteurs : `docs/integrations/connecteurs.md`.

## Composants

```mermaid
flowchart LR
  subgraph Entrées
    UI[Interface web]
    API[API publique v1]
    MCP[Serveur MCP]
    HOOKS[Webhooks entrants signés]
  end
  subgraph Web["Application web (Next.js)"]
    SVC[Services métier : crm, platform]
  end
  subgraph Données["PostgreSQL (RLS forcée)"]
    DB[(Tables métier)]
    BUS[(domain_events + event_deliveries)]
    Q[(File pg-boss)]
    IDX[(Index public de lieux, lecture seule)]
  end
  subgraph Worker
    MIS[Missions et agents]
    DISP[Répartiteur d'événements]
    SYNC[Moteur de synchronisation]
    WH[Livraison des webhooks]
  end
  IA[Fournisseur IA]
  EXT[Outils du client : CRM, tableurs, messageries, campagnes, agendas, enrichissement]
  AUTO[n8n, Zapier, Make]

  UI --> SVC
  API --> SVC
  MCP --> SVC
  EXT -- rendez-vous, réponses --> HOOKS --> SVC
  SVC --> DB
  SVC --> BUS
  SVC --> Q
  Q --> MIS --> DB
  MIS --> IDX
  MIS --> IA
  BUS --> DISP --> SYNC
  DISP --> NOTIF[Notifications]
  SYNC -- safeFetch --> EXT
  BUS --> WH -- signés --> AUTO
  AUTO -- clé d'API --> API
```

Une seule logique métier : interface, API et MCP appellent les mêmes fonctions. L'organisation
vient de la session, de la clé ou d'un jeton signé, jamais d'un paramètre.

## Bus d'événements

`emitEvent(tx, orgId, type, ref)` (`@scoutra/crm`) s'appelle dans la transaction métier.

| Événement | Émis quand | Exposé à l'extérieur |
|---|---|---|
| `prospect.found` | prospect retenu par une recherche | non (avant validation humaine) |
| `prospect.delivered` | prospect livré, après validation si la mission l'exige | oui |
| `prospect.stage_changed` | changement d'étape (utilisateur, règle, rendez-vous) | oui |
| `message.drafted` / `approved` / `sent` / `replied` | cycle d'un message (`approved` = « à envoyer ») | oui |
| `meeting.booked` | Calendly ou Cal.com | oui |
| `task.due` | tâche échue (une fois) | oui |
| `signal.detected`, `mission.run_completed`, `campaign.completed`, `credits.low`, `suppression.added` | inchangés | oui |

| Consommateur | Mode | Garantie |
|---|---|---|
| Automatisations | même transaction | exactement une fois ; ses effets ne redéclenchent aucune règle |
| Webhooks sortants | même transaction (boîte d'envoi `webhook_deliveries`) | au moins une fois, 7 reprises, désactivation après 20 échecs |
| Notifications | asynchrone | exactement une fois (effet et accusé dans une transaction) |
| Connecteurs (`connector:<id>`) | asynchrone | au moins une fois ; idempotent par `record_links` |
| API (`GET /events`), Zapier, Make, agents | interrogation par curseur | rejouable à volonté (90 jours) |

Livraisons asynchrones :

- **Ordre par prospect** : une livraison attend les plus anciennes du même consommateur et du même
  prospect. Une livraison abandonnée ne bloque pas la suite.
- **Reprises** : 10 s, 1 min, 5 min, 30 min, 2 h, 6 h ; une limite de débit ou un disjoncteur ouvert
  reporte sans consommer de tentative.
- **File des échecs** : `GET /api/events/failures`, rejeu `POST …/{id}/replay`. Un rejeu peut arriver
  après des événements plus récents.
- **Ajout seul** : le rôle applicatif ne peut ni modifier ni supprimer `domain_events` ; purge à
  90 jours par une fonction dédiée. Les événements ne portent que des identifiants et des codes.
- Les messages de salon (Slack, Teams, Discord) peuvent, rarement, arriver en double.

## Flux de bout en bout

```mermaid
sequenceDiagram
  participant W as Worker (mission)
  participant DB as PostgreSQL
  participant D as Répartiteur
  participant C as CRM du client
  W->>DB: prospect livré + événement + livraisons (une transaction)
  D->>DB: livraisons dues (ordre par prospect)
  D->>DB: droits des sources, oppositions, validation
  D->>C: création ou mise à jour (safeFetch)
  D->>DB: lien prospect ↔ fiche, journal, accusé
```

```mermaid
sequenceDiagram
  participant A as Cal.com / Calendly
  participant H as /api/hooks/{jeton}
  participant DB as PostgreSQL
  A->>H: rendez-vous pris (signé)
  H->>DB: signature vérifiée, identifiant déjà vu ?
  H->>DB: étape « Rendez-vous », meeting.booked, séquences arrêtées
  DB-->>A: notification au responsable, CRM et webhooks mis à jour
```

## Isolation et sécurité

- Toutes les tables (dont bus, connexions, journaux, liens) : `organization_id`, RLS ENABLE + FORCE,
  `TENANT_TABLES`. Les fonctions de répartition ne renvoient que des identifiants.
- Secrets chiffrés par enveloppe, liés à l'organisation et au connecteur ; repris par
  `pnpm keys:rewrap` ; jamais renvoyés ni journalisés.
- Sorties : `safeFetch` + hôtes épinglés par manifeste, redirections refusées.
- Envois : jamais automatiques. Campagnes et WhatsApp exigent un geste explicite, le garde-fou pays
  et l'absence d'opposition ; WhatsApp exige en plus un consentement enregistré et un modèle approuvé.

## Observabilité

| Quoi | Où |
|---|---|
| Santé de chaque connexion (dernier succès, erreur, pause) | `GET /api/connectors` |
| Journal par exécution (créés, mis à jour, ignorés, refusés, codes) | `GET /api/connections/{id}/runs` |
| Échecs du bus | `GET /api/events/failures` |
| Livraisons de webhooks | `GET /api/webhooks/{id}/deliveries` |
| Actions des utilisateurs | journal d'audit (`connection.*`, `whatsapp.*`, `event.replayed`) |
| Processus | `/healthz` (worker), `/api/health` (web), journaux sans donnée personnelle |
