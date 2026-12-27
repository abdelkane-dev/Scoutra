# Scripts de développement (web)

## `seed-dev.ts` — DONNÉES DE DÉMONSTRATION LOCALES

Remplit l'organisation d'un compte **existant** avec des données **fictives** (26 prospects dans
une vingtaine de pays, 3 campagnes terminées, messages envoyés et réponses, passages d'étape,
relances, signaux, 3 000 crédits, une clé d’API, un webhook
et quatre connexions fictives du hub d’intégrations, avec exécutions et un événement en échec) pour vérifier l'interface remplie et produire des captures
crédibles. Toutes les entreprises, domaines (`*.example`) et chiffres sont inventés ; les
prospects portent `attributes.demo = true`.

- Refuse de tourner si `NODE_ENV=production` ou si la base n'est pas sur `localhost`.
- Ne jamais lancer sur une base qui contient de vraies données.

```bash
set -a; . ./.env; set +a
cd apps/worker && ./node_modules/.bin/tsx ../web/scripts/seed-dev.ts <email-du-compte>
```

Pour repartir à zéro : supprimer l'organisation de test (ou recréer la base locale).
