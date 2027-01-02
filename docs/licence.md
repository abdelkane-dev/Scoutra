# Licence par pays : guide pas à pas

Scoutra peut être installé **chez le client**. Une licence est un petit texte (le « jeton ») que
vous signez sur **votre ordinateur**. L'application du client le vérifie **hors ligne** : signature,
pays, organisation, nombre d'utilisateurs, date de fin.

Deux clés :

- la **clé privée** (`.key`) sert à signer. Elle reste chez vous, jamais sur un serveur, dans le
  dépôt, dans une image Docker ou dans un message ;
- la **clé publique** (`.pub`) sert à vérifier. Elle est inscrite dans l'application du client au
  moment de la construire. La connaître ne permet pas de fabriquer une licence.

## A. Vendeur (vous)

Prérequis sur votre ordinateur : Node 22, `corepack enable`, le dépôt cloné, puis `pnpm install`.

### 1. Créer votre paire de clés (une seule fois)

```bash
pnpm -s license keygen --kid k2027 --out ~/scoutra-cles
```

`kid` est le nom de la clé. Le dossier doit être **hors du dépôt** (la commande refuse sinon) et
une clé existante n'est jamais écrasée. Vous obtenez `k2027.key` (privée) et `k2027.pub`.

### 2. Sauvegarder la clé privée hors ligne

Copiez `~/scoutra-cles` sur deux clés USB chiffrées, rangées à deux endroits, ou chiffrez-la avant
toute copie :

```bash
cd ~ && tar czf - scoutra-cles | age -p > scoutra-cles.tar.gz.age   # demande une phrase de passe
```

Clé perdue : plus aucune licence possible avec elle (voir la rotation). Clé volée : rotation
immédiate.

### 3. Construire l'image du client

```bash
export SCOUTRA_LICENSE_BUILD_KEYS="{\"k2027\":\"$(cat ~/scoutra-cles/k2027.pub)\"}"
docker compose build web worker
```

La construction refuse une clé privée. Une image construite avec une clé **ignore toute clé ajoutée
par le client**. Livrez les images (`docker save`, registre privé) ou le dépôt avec la valeur
`SCOUTRA_LICENSE_BUILD_KEYS` dans son `.env`.

> Limite à connaître : si vous livrez le **code source**, un client peut modifier le code et retirer
> le contrôle. La protection est alors **contractuelle** (contrat de licence à faire rédiger par un
> juriste). Livrer des images déjà construites rend la modification plus difficile, pas impossible.

### 4. Demander au client son identifiant

Après son inscription, son écran « Licence requise » affiche : identifiant de l'organisation, pays
et nombre d'utilisateurs (ensuite : Paramètres > Licence).

### 5. Signer la licence

```bash
pnpm -s license sign --key ~/scoutra-cles/k2027.key --kid k2027 \
  --org "Client SARL" --org-id 00000000-0000-0000-0000-000000000000 \
  --country ML --max-users 5 --days 365 > ~/licences/client-2027.txt
```

Options : `--grace 30` (jours de tolérance après la fin, 90 au plus),
`--features research,pipeline,byo_keys`. Vérifiez avant d'envoyer :

```bash
pnpm -s license verify --token "$(cat ~/licences/client-2027.txt)" --kid k2027 \
  --pub "$(cat ~/scoutra-cles/k2027.pub)" --country ML
```

`"status": "valid"` attendu. Tenez un registre (client, identifiant, pays, utilisateurs, facture,
date de fin).

### 6. Remettre, renouveler

- **Remettre** : envoyez le jeton au client.
- **Renouveler** : après paiement, signez un nouveau jeton (même commande) ; le client remplace
  l'ancien et relance. Plus d'utilisateurs : nouveau jeton avec un `--max-users` supérieur.
- Sans renouvellement : valide jusqu'à la fin, puis période de grâce, puis **lecture seule**
  (consultation, export et droits RGPD restent possibles ; rien n'est supprimé).

### 7. Révoquer : rotation de clé

La vérification est hors ligne : **un jeton déjà remis ne peut pas être coupé à distance**. Il
cesse à sa date de fin (d'où des durées d'un an au plus). Pour invalider avant, ou après un vol de
clé :

1. `pnpm -s license keygen --kid k2028 --out ~/scoutra-cles`
2. construisez les prochaines versions avec **seulement** `k2028` ;
3. resignez avec `k2028` les licences des clients en règle.

Les anciennes images gardent l'ancienne clé : la révocation prend effet quand le client installe la
nouvelle version. Pendant une transition, deux clés peuvent être inscrites :
`{"k2027":"…","k2028":"…"}`.

## B. Client : installer avec Docker

Serveur Linux avec Docker, un nom de domaine en HTTPS et un compte d'envoi d'emails
(voir `docs/DEPLOIEMENT.md`, partie B).

```bash
cd scoutra
scripts/init-secrets.sh --url https://prospection.votre-domaine.com
nano .env
```

Dans `.env` :

```
SCOUTRA_MODE=license
SCOUTRA_LICENSE_TOKEN=                 # vide au premier démarrage
RESEND_API_KEY=re_...
SCOUTRA_EMAIL_FROM=Scoutra <noreply@votre-domaine.com>
SCOUTRA_AI_PROVIDER=anthropic          # VOS clés, à vos frais
ANTHROPIC_API_KEY=...
SCOUTRA_SEARCH_PROVIDERS=serper
SERPER_API_KEY=...
```

1. `docker compose up -d --build` (ou chargez les images remises par le vendeur, puis
   `docker compose up -d`).
2. Créez votre compte et votre organisation (choisissez bien le **pays**).
3. L'écran « Licence requise » affiche les informations à envoyer au vendeur.
4. Collez le jeton reçu dans `SCOUTRA_LICENSE_TOKEN`, puis `docker compose up -d`.

Sans clé IA ni recherche, l'application fonctionne en mode dégradé (sources gratuites). Vos données
restent sur votre serveur ; sauvegardez `.env` (la clé `SCOUTRA_MASTER_KEY` est irremplaçable).

### En cas de problème

| Message | Cause |
|---|---|
| Aucune licence lisible | jeton absent, tronqué, ou image construite pour une autre clé |
| Pays non couvert | le pays de l'organisation diffère de celui de la licence |
| Autre organisation | identifiant transmis au vendeur incorrect |
| Lecture seule | licence expirée (après la grâce) ou trop d'utilisateurs |

## Vérification automatique

`apps/web/test/license-chain.test.ts` rejoue la chaîne (keygen, signature, inscription de la clé
comme à la construction, acceptation, refus d'une licence falsifiée, expirée ou d'une autre clé).
