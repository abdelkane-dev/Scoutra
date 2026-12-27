# Revue de sécurité : purge des copies et onglet Actions

Périmètre : commits 8d4ef31 et b1d2aac, migration 0033. Revue par lecture du code (lecture seule) : aucun test ni attaque exécutés. 2026-12-27.

## Vérifié conforme

- Isolation : la purge ne tourne que sous `withTenant` (`platform/src/purge.ts:78,127`), RLS FORCE ; `delete(api_idempotency)` sans `where` reste borné à l'organisation (`crm/src/purge.ts:11`).
- `/api/optins` GET/POST/DELETE : `message:write` + `visibleProspect` (fiche livrée, portée « own » respectée), pas d'IDOR ; `recordedBy` vient de la session.
- `error.reason` : liste blanche de constantes (`apps/web/src/server/http.ts:12-25,44`), aucune valeur saisie ni détail technique.
- WhatsApp côté serveur : `confirm: true` littéral, modèle approuvé, consentement du numéro actuel, opposition, validation humaine en attente, règle pays `evaluate()` : non contournables par le client.
- Enrichissement : aucun débit Scoutra, conforme au « 0 crédit » affiché ; `contact:write` et particuliers refusés côté serveur.
- Masquage par permissions doublé côté serveur ; pas de HTML injecté ni de nouveau lien issu de données dans `prospect-actions.tsx`.
- `export_logs.filters` n'enregistre pas le texte recherché (`crm/src/exports.ts:13`).

## Constats

| # | Gravité | Fichier:ligne | Scénario | Correctif |
|---|---|---|---|---|
| 1 | Moyenne | `apps/web/src/app/api/prospects/[id]/route.ts:183`, `packages/crm/src/compliance.ts:259-317` (antérieur au périmètre) | Effacement d'une fiche par DELETE : `eraseProspects` n'appelle pas `removeContacts`. La cascade détruit liens et coordonnées, aucun `contact.opposed` n'est émis : la personne reste dans le CRM ou l'outil d'emailing connecté. `processRequest` (l.513) le fait, pas cette route. | Appeler `removeContacts(tx, orgId, { reason: 'erasure', prospectIds })` au début d'`eraseProspects`, retirer l'appel en double l.513, ajouter un test. |
| 2 | Moyenne | `packages/platform/src/hub/engine.ts:681-699` | Après un retrait, un membre ré-enregistre un consentement avec une date antérieure : `revokedAt: null`, preuve, date et source précédentes écrasées. L'audit (l.700-707) ne les garde pas : preuve falsifiable et historique perdu. | Refuser `givenAt <= revokedAt` ; historiser en ajout seul (table d'historique ou une ligne par collecte) ; au minimum journaliser source, date et empreinte de la preuve. |
| 3 | Moyenne | `packages/platform/src/mail.ts:442`, `apps/web/src/app/api/email/optout/route.ts:60-63`, `packages/crm/src/compliance.ts:189`, `packages/platform/src/purge.ts:78-118,127` | Chaque opposition, même doublon, lance un balayage complet avec déchiffrement, et 2 à 3 requêtes par cellule. Le porteur d'un lien de désinscription peut le rejouer sans limite (seuls les jetons invalides sont limités) et saturer le worker et la base. | Ne demander la purge que si l'opposition est nouvelle ou des coordonnées retirées ; fusionner les demandes en attente par organisation (clé d'ordre fixe) ; vérifier les empreintes par lot et charger la liste utile une fois par page. |
| 4 | Basse | `packages/platform/src/purge.ts:72-118` ; `crm/src/outbox.ts` (bail 180 s), `queue/src/jobs.ts` (`event.dispatch`, 120 s) | Au-delà de 180 s, la livraison est reprise en parallèle. Une seule valeur indéchiffrable fait échouer toute la purge à chaque essai, puis `dead` : les cellules suivantes ne sont jamais nettoyées. | Découper en pages avec curseur persistant ; `try/catch` par ligne (supprimer ou signaler l'illisible) ; alerter sur `purge` en `dead`. |
| 5 | Basse | `packages/platform/src/bulk.ts:230,267` | Course : le lot est lu avant l'opposition, la purge passe pendant `enrichCompany`, puis le résultat est écrit sur la ligne expurgée et y reste jusqu'à une prochaine purge. Même fenêtre pour une cellule en cours de calcul (`tables.ts`). | Écrire sous condition `input->>'redacted' is null` et revérifier l'opposition dans la transaction d'écriture (ou réémettre `requestPurge`). |
| 6 | Basse | `apps/web/src/components/app/prospect-actions.tsx:351,369` | La case de validation reste cochée si l'on change ensuite le modèle ou les paramètres : le texte envoyé n'est pas forcément celui validé. Les lignes au-delà de 10 sont ignorées sans avertir (l.329). | `setConfirm(false)` à chaque changement ; afficher un aperçu ; refuser plus de 10 lignes. |
| 7 | Basse | `packages/crm/src/compliance.ts:356-368` | `update(notifications)` sans `where`, une fois par nom : coût en N x M. Le filtre des vues est large (q « mar » effacé pour « Marie ») et le remplacement du nom est sensible à la casse. | `where` sur les lignes contenant le nom, `regexp_replace` insensible à la casse (nom échappé), comparaison sur mots entiers. |

## Restant connu

### Texte libre saisi non purgé

Titres de tâches d'autres fiches, activités et notes, messages conservés lors d'une simple opposition, support, noms de tables, vues ou séquences, objectifs de campagne. Seule une cellule entière égale à un nom est reconnue.

Correctif : dans le consommateur `purge`, une passe par colonne de texte libre (liste explicite, comme `TENANT_TABLES`, avec un test qui impose de classer toute nouvelle colonne) qui remplace par `•••` les emails et téléphones dont l'empreinte est opposée (réutiliser `EMAIL`, `PHONE`, `suppressionFor`). Les noms ne sont connus qu'à l'effacement : étendre `scrubMentions` aux mêmes colonnes, dans la même transaction. Documenter la limite (nom écrit autrement : traitement manuel).

### Identifiants entrants déjà en base

`inbound.ts:148` hache les nouveaux identifiants, les anciens restent en clair (un `wamid` encode le numéro). De plus, un rejeu du fournisseur après la mise à jour ne correspond plus à l'ancienne ligne et serait retraité. Gravité moyenne si des webhooks réels ont déjà été reçus, sinon basse.

Correctif (nouvelle migration ; `NO FORCE` indispensable, sinon 0 ligne modifiée, comme en 0029) :

```sql
ALTER TABLE inbound_events NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
UPDATE inbound_events SET external_id = encode(sha256(convert_to(external_id, 'UTF8')), 'hex')
  WHERE external_id !~ '^[0-9a-f]{64}$';
--> statement-breakpoint
ALTER TABLE inbound_events FORCE ROW LEVEL SECURITY;
```

Les identifiants de plus de 200 caractères avaient été tronqués : leur empreinte ne correspondra pas au rejeu (cas marginal).

## Corrections (27/12/2026)

- M1 : `eraseProspects` passe par `removeContacts` (retrait demandé aux outils). Autres chemins de suppression vérifiés : purge de conservation, droits des sources et contacts non livrés ne sont pas des oppositions, aucun retrait émis.
- M2 : consentements en ajout seul (déclencheur, DELETE retiré), la dernière saisie serveur fait foi, date antérieure à un retrait refusée.
- M3 : lien et STOP rejoués sans effet ; demande de purge fusionnée tant qu'une passe attend.
- Basses : purge page par page avec curseur dans le bus, lignes illisibles signalées, alerte si abandon ; revérification à l'écriture (masse, tables) ; validation WhatsApp réinitialisée et aperçu ; noms masqués en mots entiers.
- Texte libre : liste `crm/src/free-text.ts` (test de classement) ; anciens identifiants entrants hachés (0035).
