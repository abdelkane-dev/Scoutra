# Lancer et mettre Scoutra en production

Guide pas à pas, à suivre dans l'ordre. Les commandes se tapent dans un terminal.

---

## A. Essayer Scoutra

Les conteneurs Docker tournent toujours en mode production : ils exigent une adresse **HTTPS** et un envoi d'emails réel. Le plus simple pour essayer est donc de suivre directement la partie B sur un petit serveur.

Pour un développeur sur son ordinateur : section « Développement local » du `README.md` (Postgres local + `pnpm dev:web` et `pnpm dev:worker` ; les liens de vérification s'affichent alors dans le terminal).

Sans clé d'API, Scoutra marche en **mode dégradé** : uniquement les sources gratuites (OpenStreetMap, registres, nouveaux domaines), sans IA. C'est clairement indiqué dans l'app.

---

## B. Mettre en production (serveur + nom de domaine)

### 1. Ce qu'il faut acheter / ouvrir

| Élément | Conseil |
|---|---|
| Serveur (VPS) | Ubuntu 24.04, **4 Go de RAM minimum** (8 Go conseillé), 2 à 4 cœurs, 40 Go de disque. Hébergeurs : Hetzner, OVHcloud, DigitalOcean, Scaleway. |
| Nom de domaine | `scoutra.ai` (libre au 22/11/2026). Crée un enregistrement DNS **A** `app.scoutra.ai` → IP du serveur. |
| Email (obligatoire) | Compte [Resend](https://resend.com), domaine vérifié (enregistrements DNS fournis par Resend), clé API. |
| IA | Clé [Anthropic](https://console.anthropic.com) (`ANTHROPIC_API_KEY`). Mets un plafond de dépense mensuel dans la console. |
| Recherche web (au moins une) | [Serper](https://serper.dev) (le moins cher), ou Brave Search API, ou Tavily. |
| Optionnel | Google Places API (commerces locaux), Companies House (Royaume-Uni). |

> Port 25 sortant (vérification d'emails avec Reacher) : souvent bloqué par les hébergeurs. Sans lui, Scoutra vérifie la syntaxe et le domaine de l'email. À demander au support de l'hébergeur plus tard.

### 2. Préparer le serveur

```bash
ssh root@IP_DU_SERVEUR
apt update && apt upgrade -y
curl -fsSL https://get.docker.com | sh            # installe Docker et Docker Compose
apt install -y git caddy                          # Caddy = HTTPS automatique
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

### 3. Installer Scoutra

```bash
git clone https://github.com/abdelkane-dev/Scoutra.git /opt/scoutra
cd /opt/scoutra
git checkout ccr-e418a790-fxs8iz
scripts/init-secrets.sh --url https://app.scoutra.ai
nano .env
```

Dans `.env`, renseigne (laisse les secrets générés tels quels) :

```
SCOUTRA_MODE=saas
SCOUTRA_ALLOW_SIGNUP=false           # passe à true à l'étape 5, après création de ton compte
RESEND_API_KEY=re_...
SCOUTRA_EMAIL_FROM=Scoutra <noreply@scoutra.ai>
SCOUTRA_AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
SCOUTRA_SEARCH_PROVIDERS=serper
SERPER_API_KEY=...
GOOGLE_PLACES_API_KEY=...            # optionnel
SCOUTRA_TRUSTED_PROXIES=127.0.0.1/32 # Caddy tourne sur le serveur
```

```bash
docker compose up -d --build
docker compose ps                  # tous les services doivent être "running" (migrate : "exited 0")
curl -s http://127.0.0.1:3000/api/health
```

### 4. HTTPS avec Caddy

```bash
cat > /etc/caddy/Caddyfile <<'EOF'
app.scoutra.ai {
  encode zstd gzip
  reverse_proxy 127.0.0.1:3000
}
EOF
systemctl reload caddy
```

Le certificat HTTPS est obtenu automatiquement.

### 5. Créer ton compte propriétaire

Le **premier compte** créé devient propriétaire. Crée-le **avant** d'ouvrir l'inscription :
1. Va sur https://app.scoutra.ai/signup, crée ton compte, vérifie ton email, crée l'organisation.
2. Active la double authentification (Paramètres > Sécurité) : elle est exigée pour les actions sensibles.
3. Ouvre l'inscription au public :

```bash
cd /opt/scoutra
sed -i 's/^SCOUTRA_ALLOW_SIGNUP=.*/SCOUTRA_ALLOW_SIGNUP=true/' .env
docker compose up -d
```

### 5 bis. Te donner la console opérateur (mode SaaS)

La console `/operator` (organisations, formules, crédits, suspension, santé) demande un compte **avec mot de
passe** (pas de connexion Google) et la double authentification activée.

```bash
cd /opt/scoutra
docker compose run --rm migrate node dist/operator.js ton@email.com            # accorder
docker compose run --rm migrate node dist/operator.js ton@email.com --revoke   # retirer
```

### 6. Sauvegardes chiffrées (indispensable)

Une sauvegarde contient les empreintes de mots de passe, les jetons de session et les données
prospects : elle n'est **jamais** écrite en clair. Chiffrement avec [`age`](https://age-encryption.org) :
la clé publique est sur le serveur, la clé privée reste hors du serveur.

```bash
apt install -y age
# Sur TON ordinateur : age-keygen -o scoutra-backup.key   (ne le mets jamais sur le serveur)
mkdir -p /opt/backups && chmod 700 /opt/backups
echo 'age1...TA_CLE_PUBLIQUE' > /opt/scoutra/backup.pub
cat > /etc/cron.daily/scoutra-backup <<'CRON'
#!/bin/sh
set -eu
umask 077
cd /opt/scoutra
docker compose exec -T postgres pg_dumpall -U postgres | gzip | age -R backup.pub \
  > /opt/backups/scoutra-$(date +%F).sql.gz.age
CRON
chmod 700 /etc/cron.daily/scoutra-backup
```

Copie les fichiers `.age` hors du serveur (autre hébergeur ou disque) et définis une durée de
conservation (14 jours conseillés) : les fichiers plus anciens sont à retirer par tes soins ou par
la règle de cycle de vie de ton stockage.

Restaurer : `age -d -i scoutra-backup.key fichier.age | gunzip | docker compose exec -T postgres psql -U postgres`.
**Après une restauration**, rejoue les effacements et oppositions reçus depuis la date de la
sauvegarde (consigne-les hors de la base), puis contrôle la page Conformité.

Copie aussi `.env` dans un endroit sûr (gestionnaire de mots de passe) : sans la clé
`SCOUTRA_MASTER_KEY`, les clés chiffrées et les coordonnées sont perdues.

### 6 bis. Faire tourner la clé maître (après une fuite ou périodiquement)

1. Dans `.env` : `SCOUTRA_MASTER_KEY_PREVIOUS=1:<ancienne clé>`, puis
   `SCOUTRA_MASTER_KEY=<nouvelle clé : openssl rand -base64 32>` et `SCOUTRA_MASTER_KEY_VERSION=2`.
2. `docker compose up -d` (le web et le worker lisent les deux clés).
3. `docker compose run --rm worker node dist/rewrap-keys.js` (ré-enveloppe tous les secrets).
4. Retire `SCOUTRA_MASTER_KEY_PREVIOUS`, puis `docker compose up -d`.

### 7. Mettre à jour

```bash
cd /opt/scoutra && git pull && docker compose up -d --build
```

---

## C. Mode licence (client qui installe chez lui)

Guide complet (vendeur et client) : [`docs/licence.md`](licence.md). Résumé : vous générez une paire
de clés sur **votre** ordinateur (`pnpm -s license keygen`), construisez l'image avec la clé
**publique** (`SCOUTRA_LICENSE_BUILD_KEYS`), puis signez une licence par client
(`pnpm -s license sign`).

---

## D. Vendre pendant la bêta (sans prestataire de paiement)

Vous pouvez encaisser par **virement** (ou tout autre moyen traçable) sur facture, puis attribuer la
formule à la main.

1. Le client crée son compte et son organisation (formule Gratuit + essai).
2. Vous lui envoyez une **facture** numérotée (montant, formule, période, coordonnées de virement).
   Vérifiez avec un comptable les mentions obligatoires et la TVA de votre pays.
3. Quand l'argent est **reçu** (pas sur simple avis), ouvrez `/operator`, cliquez sur
   l'organisation, puis **Formule** : formule, date de début, nombre de mois, référence de facture,
   motif.
4. Le client voit sa formule, sa date de fin et la référence dans Paramètres > Facturation.
5. Les crédits sont ouverts mois par mois par le worker, jusqu'à la date de fin ; la formule revient
   ensuite au Gratuit toute seule. Aucune relance automatique : notez les échéances.
6. Renouvellement : nouvelle facture, puis **Formule > Renouveler**. Impayé ou remboursement :
   **Formule > Résilier** (immédiat : les crédits de forfait restants sont retirés).

Chaque action est journalisée (journal opérateur et audit de l'organisation). Vous ne pouvez pas
attribuer une formule à une organisation dont vous êtes membre. Les packs de crédits se vendent de la
même façon avec **Octroyer des crédits** (motif = référence de facture).

---

## D bis. Paiement par carte avec Dodo Payments

> Avant tout paiement réel : obtenez leur **accord écrit** pour un outil de prospection (leur
> politique interdit le « lead scraping » ; message type dans `docs/recherche/paiement-2027.md`).
> Sans accord, restez à la vente sur facture (partie D).

1. Créez un compte sur https://app.dodopayments.com (compte « Individual » ou société, pièce
   d'identité). Publiez d'abord sur votre site les tarifs, conditions, remboursement et contact.
2. Restez en **mode test** (interrupteur du tableau de bord).
3. **Produits** : créez quatre abonnements mensuels en USD (Recherche 19,99 ; Pipeline 49,99 ; API
   249 ; API 749), trois produits à paiement unique (packs 500, 2 500, 10 000 crédits) et, pour les
   sièges en plus, un module complémentaire mensuel à 9,99 par formule Pipeline et API.
4. **Developer > API Keys** : créez une clé de test.
5. **Developer > Webhooks** : ajoutez l'URL `https://app.scoutra.ai/api/billing/webhook`, cochez
   les événements `subscription.*`, `payment.succeeded`, `refund.succeeded`, `dispute.*`, puis
   copiez le secret (`whsec_…`).
6. Activez le portail client dans les réglages, puis renseignez `.env` :

```
DODO_PAYMENTS_API_KEY=dodo_test_...
DODO_PAYMENTS_WEBHOOK_KEY=whsec_...
DODO_ENVIRONMENT=test
DODO_PRODUCT_RESEARCH=pdt_...
DODO_PRODUCT_PIPELINE=pdt_...
DODO_PRODUCT_API_SCALE=pdt_...
DODO_PRODUCT_API_VOLUME=pdt_...
DODO_PRODUCT_PACK_500=pdt_...
DODO_PRODUCT_PACK_2500=pdt_...
DODO_PRODUCT_PACK_10000=pdt_...
DODO_ADDON_SEAT_PIPELINE=adn_...
DODO_ADDON_SEAT_API_SCALE=adn_...
DODO_ADDON_SEAT_API_VOLUME=adn_...
```

7. `docker compose up -d`, puis faites un achat avec une carte de test : la formule doit
   apparaître dans Paramètres > Facturation. Testez aussi un renouvellement, un échec de carte, un
   changement d'offre et un remboursement (onglet « Testing » des webhooks).
8. Passage en réel : nouveaux produits, clé et webhook **live**, `DODO_ENVIRONMENT=live`.

La licence auto-hébergée reste vendue sur facture.

---

## E. Ce qui manque encore avant d'encaisser de l'argent

1. **Paiement par carte** : Dodo Payments est branché mais jamais essayé avec un vrai compte (partie D bis) ; leur accord écrit est nécessaire. D'ici là : vente sur facture (partie D).
2. **Contrats** : CGU/CGV, licence, accord de traitement des données, politique de confidentialité (pages présentes, marquées « à rédiger »). À faire relire par un avocat.
3. **Proxy de sortie filtrant** (sécurité réseau du worker) et **Crawl4AI** : recommandés avant l'ouverture à grande échelle.
4. **Règles juridiques par pays** : à faire valider par un juriste.

## F. En cas de problème

```bash
docker compose ps                     # état des services
docker compose logs --tail 100 web    # erreurs de l'application
docker compose logs --tail 100 worker # erreurs des recherches
docker compose restart web worker
```

Au démarrage, l'application **refuse de se lancer** si un secret manque ou est trop faible : le message dans les journaux indique lequel.
