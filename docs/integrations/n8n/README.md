# Scoutra avec n8n

## Installer le nœud

Paquet `packages/n8n-nodes-scoutra` (MIT, aucune dépendance d'exécution). Non publié sur npm :

```bash
cd packages/n8n-nodes-scoutra && pnpm build
# n8n auto-hébergé : copier le dossier (package.json + dist) dans ~/.n8n/custom/n8n-nodes-scoutra
# puis redémarrer n8n.
```

La publication et la demande de nœud « vérifié » (dépôt public, publication npm avec provenance
depuis GitHub Actions) restent à faire par le porteur.

## Identifiants

Créer une clé dans Scoutra (Développeurs → Clés) avec les portées `usage:read` (test de connexion),
`index:read`, `credits:spend` (toute recherche payante), puis selon les flux `prospects:read`, `missions:write`, `suppressions:write`,
`webhooks:manage` (déclencheur ; il faut AUSSI la portée de lecture des événements choisis, par
exemple `prospects:read` pour un prospect livré). `Base URL` : adresse de votre Scoutra.

Le déclencheur crée lui-même le webhook à l'activation, le retire à la désactivation et refuse
toute requête dont la signature est absente, fausse ou vieille de plus de 5 minutes. n8n doit être
joignable en HTTPS public.

## Modèles (importer le fichier JSON dans n8n)

- `companies-to-google-sheets.json` : chaque matin, entreprises de l'index vers une feuille.
- `delivered-prospect-to-slack.json` : prospect livré annoncé sur Slack.
- `unsubscribe-form-to-optout.json` : formulaire de désinscription vers la liste d'opposition.

Après import, choisir les identifiants Scoutra, Google Sheets ou Slack et la destination.
Ces modèles ne déclenchent aucun envoi de prospection.

# Scoutra avec un assistant IA (MCP)

Adresse : `https://<votre-scoutra>/api/mcp` (HTTP « Streamable »), en-tête
`Authorization: Bearer sk_live_…`. Les outils proposés dépendent des portées de la clé ; chaque
appel applique les mêmes droits, crédits, oppositions et audit que l'API. Aucun outil d'envoi.
