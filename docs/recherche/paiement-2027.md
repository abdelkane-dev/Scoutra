# Encaisser des abonnements par carte depuis le Mali (état au 2 janvier 2027)

Recherche en ligne du 2 janvier 2027. Complète `verifications.md` §3. Ce n'est pas un avis juridique ou fiscal.
**[CONFIRMÉ]** = page du prestataire lue. **[SECONDAIRE]** = source tierce. **[INCERTAIN]** = non vérifié.

## L'essentiel

1. **Nouveau : Dodo Payments (merchant of record) accepte le Mali**, en compte individuel ou société, versements compris [CONFIRMÉ, liste mise à jour le 27/08/2026].
2. **Blocage possible : Scoutra est un outil de prospection.** La politique Dodo interdit « lead scraping, mass outreach or spam tools, sensitive private information databases » et les outils qui collectent des données personnelles sans base légale claire. Les « Marketing & outreach tools » passent en revue renforcée (« no spam, scraping ») [CONFIRMÉ]. **Aucun prestataire ne doit être considéré comme acquis avant un accord écrit.**
3. La voie « société américaine + Stripe » est très difficile : Mercury refuse les fondateurs **résidant** au Mali [CONFIRMÉ], Relay aussi [SECONDAIRE].

## Tableau comparatif

| Prestataire | Marchand malien ? | Abonnements / API | Taxes mondiales | Frais | Délai / versement au Mali |
|---|---|---|---|---|---|
| **Dodo Payments** (MoR) | **Oui** [CONFIRMÉ] (selon le pays de la pièce d'identité de tous les dirigeants) | Oui, SDK TypeScript, webhooks « Standard Webhooks », mode test | Gérées (MoR) | 4 % + 0,40 $, +1,5 % hors USA, +0,5 % abonnement ; litige 30 $, remboursement 1 $ ; SWIFT USD non-US 25 $ [SECONDAIRE] + banques intermédiaires | Vérification 24-72 h ouvrées ; virement bancaire au nom vérifié ; 2 fois/mois ; minimum 100 $ (abaissable à 50 $) ; 5 $ sous 1 000 $ |
| **FastSpring** (MoR) | [INCERTAIN] : pas de liste positive ; seuls les pays sous sanctions sont exclus | Oui | Gérées | Sur devis ; minimum de versement 100 $ ; retenue de surveillance 45 jours sur compte neuf [SECONDAIRE] | Demander par écrit |
| **2Checkout / Verifone** | Formules 2Sell et 2Subscribe **refusées** au Mali [CONFIRMÉ]. La formule MoR 2Monetize n'est pas citée dans le refus [INCERTAIN] | Oui | Gérées en 2Monetize | 3,5 à 6 % + fixe [SECONDAIRE] | Versements USD/EUR/GBP ; demander |
| **Paddle** | **Non** (cf. verifications.md) ; interdit aussi « Mass Marketing Products » et les offres contraires au consentement RGPD | Oui | Gérées | 5 % + 0,50 $ | — |
| **Polar** | **Non** : Mali absent des pays de versement (Sénégal, Côte d'Ivoire, Bénin, Niger présents) [CONFIRMÉ, 01/01/2027] | Oui | Gérées | env. 5 % + 0,50 $ [SECONDAIRE] | — |
| **Creem** | **Non** : Mali dans les pays non pris en charge, acheteurs et marchands [CONFIRMÉ, 28/12/2026] | Oui | Gérées | 3,9 % + 0,40 $ [SECONDAIRE] | — |
| **Lemon Squeezy** | **Non** ; plus d'inscriptions, arrêt au 31/03/2027 | — | — | — | — |
| **Gumroad** | Versement par PayPal seulement [SECONDAIRE] ; réception PayPal au Mali [INCERTAIN] | Limité | Gérées | 10 % + 0,50 $ + frais carte | Déconseillé |
| **Whop** | Mali dans les pays de versement [SECONDAIRE] ; **interdit les « data-scraping tools »** [CONFIRMÉ] | Oui | Partielles | 2,7 % + 0,30 $ +1,5 % international | Déconseillé pour Scoutra |
| **Stripe direct** | **Non** [CONFIRMÉ] | Oui | Non | — | — |
| **Stripe Managed Payments** | Entreprise USA/Canada/Europe/Asie-Pacifique seulement [CONFIRMÉ] | Oui | Gérées | Stripe + supplément | Nécessite une société là-bas |
| **Stripe Atlas** (société US) | Ouvert « du monde entier » ; mais voir ci-dessous | Oui | Non (sauf Managed Payments) | 500 $ puis 100 $/an + taxes et déclarations US | EIN 10 à 35 jours ouvrés sans SSN [SECONDAIRE] |
| **SasPay** (saspay.me, Bénin) : intégrateur technique, **pas un MoR** | **Mali couvert** (Visa/Mastercard + mobile money) ; particulier accepté [SECONDAIRE] | API REST, webhooks signés, mode test. Abonnements annoncés, **aucun point d'API d'abonnement documenté** | Non : à notre charge | Carte 5 %, en USD uniquement [CONFIRMÉ] | KYC validé à la main, délai non publié ; retrait depuis le tableau de bord ; vers le Mali [INCERTAIN] |
| **CinetPay** | Mali couvert [CONFIRMÉ] ; société exigée [INCERTAIN] | Cartes de 195 pays ; **prélèvement récurrent non documenté** | Non : à notre charge | cartes env. 3,5 % (grille CI) | FCFA, banque ou mobile money |
| **PayDunya** | Oui, RCCM + CNI + RIB malien [SECONDAIRE] | API ; récurrent carte non documenté | Non | env. 1,5 à 3,5 % [SECONDAIRE] | FCFA, J+2 [SECONDAIRE] |
| **Hub2** | Mali couvert en encaissement, **mais l'abonnement par carte est réservé aux marchands de Côte d'Ivoire** [CONFIRMÉ] | Non pour nous | Non | 2,5 à 3,5 % [SECONDAIRE] | — |
| **FedaPay** | Contradictoire : la page « pays » ne liste pas le Mali pour les marchands, une autre le liste [INCERTAIN] | Récurrent non documenté | Non | 3,6 % carte | — |
| **Flutterwave** | Limité / sur invitation pour une société malienne [SECONDAIRE] | Oui ailleurs | Non | env. 4,8 % carte internationale en UEMOA | Déconseillé |
| **Paystack** | **Non** (Côte d'Ivoire en bêta, pas le Mali) [CONFIRMÉ en extrait] | — | — | — | — |

Frais réels estimés chez Dodo (carte hors USA, hors frais de versement et change) : 19,99 $ → env. 1,60 $ (8 %) ; 49,99 $ → 3,40 $ ; 249 $ → 15,34 $ ; 749 $ → 45,34 $ ; licence 1 990 $ (paiement unique) → 109,85 $.

## SasPay (ajout demandé par le porteur)

**Le service existe** : saspay.me, édité par **Payix LLC**, Bohicon (Bénin), RCCM RB/ABY/25 A 33151 [CONFIRMÉ, mentions légales]. Il est jeune (page LinkedIn : fondé en 2026, 2 à 10 salariés). « SaaSPay » (Inde) et « SaasPay » (Australie) sont des entreprises sans rapport (paiement différé ou crédit pour acheter des logiciels).

- **Statut** : ses conditions (16/10/2026) disent qu'il n'est ni établissement de paiement, ni agrégateur, ni PSP, et ne détient pas les fonds [CONFIRMÉ]. Pourtant l'accueil annonce des fonds « sous séquestre » et la documentation décrit des portefeuilles de solde, gelables par la plateforme [CONFIRMÉ : contradiction à faire éclaircir]. Absent des listes BCEAO d'établissements agréés [SECONDAIRE, Paymap, 01/12/2026].
- **Cartes** : traitées « via Stripe », en USD seulement [CONFIRMÉ]. On ne sait pas au nom de qui est le compte Stripe ; ses règles s'appliquent aussi.
- **Abonnements** : l'accueil en promet (« plans, renouvellements, rappels »), mais la liste des routes de l'API n'en contient aucune. À traiter comme des paiements ponctuels tant que ce n'est pas prouvé.
- **Interdits** : paris, jeux, VPN, IPTV, illégal. La prospection n'est pas citée [CONFIRMÉ]. Cela ne vaut pas accord pour Scoutra.
- **Coût estimé** (carte 5 %, hors change et retrait ; frais fixe éventuel de 100 FCFA) : 19,99 $ → env. 1 $ ; 749 $ → env. 37,50 $. Les taxes des clients étrangers restent à notre charge.
- **Retours d'utilisateurs** : aucun avis indépendant trouvé. Un service tiers (Monetiz) l'utilise et nomme son exploitant « Cadix », pas Payix : à demander aussi.
- **Verdict** : repli possible pour des **achats ponctuels** pendant la bêta, après un premier petit paiement **suivi d'un retrait réellement reçu au Mali**. Pas la solution cible.

**Services du même type** : Moneroo (orchestrateur au-dessus de plusieurs passerelles, cartes en USD/XOF, Orange et Moov Mali listés) et LigdiCash (Burkina Faso, annonce le Mali et la carte Visa avec redirection). Aucun n'est MoR, et je n'ai vérifié ni leurs conditions pour un marchand malien ni un prélèvement récurrent par carte [INCERTAIN].

## Ce que disent les marchands (pièges)

- **Dodo** : Trustpilot 3,8/5 sur 226 avis, dont 29 % à une étoile (relevé du 12/12/2026). Plainte principale : compte fermé juste avant un versement, solde retenu (souvent 120 jours), clients remboursés [SECONDAIRE]. Fils Reddit dans le même sens. Avis positifs : accord en moins d'un jour, bonne API.
- La revue de conformité a lieu **avant le premier versement** : on peut encaisser avant de savoir si l'on sera payé. Le contrat permet une réserve sans durée fixée, et la résiliation si remboursements/annulations/litiges dépassent 0,5 % des commandes d'un mois [SECONDAIRE : à vérifier dans le contrat].
- **Paddle** : refus fréquents des jeunes SaaS [SECONDAIRE].
- **CinetPay** : cyberattaque de septembre 2025, reversements retardés à des marchands, litige public avec un partenaire début 2026 ; l'entreprise dit avoir remboursé la grande majorité [SECONDAIRE].
- Je n'ai **trouvé aucun retour d'un fondateur SaaS malien** ; Reddit vu par extraits seulement, X et LinkedIn pas explorés.

## Société américaine : pourquoi je la déconseille pour l'instant

- Mercury : refus selon le pays de **résidence**, Mali listé [CONFIRMÉ]. Relay : résidence ou nationalité, Mali listé [SECONDAIRE].
- Stripe Treasury (compte Atlas) : un représentant hors des USA n'a droit qu'à un solde en **stablecoins** (avec numéros de compte USD). Le Mali n'est pas dans la liste d'exclusion [CONFIRMÉ, 28/12/2026], mais l'accord reste à la discrétion de Stripe.
- Détenir des recettes en stablecoins ou à l'étranger pose une vraie question au regard des changes UEMOA.
- Un associé « prête-nom » à l'étranger n'est pas une solution (risque de gel et de fausse déclaration).

## Argent reçu au Mali : règles à respecter

Les recettes d'exportation de services d'un résident UEMOA doivent être encaissées et rapatriées par une banque agréée ; au-delà de 20 millions FCFA, dossier de domiciliation (Règlement 06/2024/CM/UEMOA et instructions d'août 2025) [SECONDAIRE]. À confirmer avec la banque et un comptable. Avec un MoR, prévoir aussi la déclaration du chiffre d'affaires au Mali.

## RECOMMANDATION

### 1. Bêta : la voie la plus rapide

1. **Bêta gratuite** tant qu'aucun accord écrit n'existe (le plan `free` existe déjà).
2. **Dès maintenant, écrire à Dodo** (support@dodopayments.com) avant tout paiement réel. Modèle :
   > We are building Scoutra, a B2B sales-research SaaS (subscriptions $19.99–$749/month, credit packs, annual licence). It finds companies and professional business contacts from public company websites, with a documented legal basis and opt-out handling. It does not scrape personal social profiles and does not send messages automatically. The founder is a resident of Mali. Is this product acceptable under your Merchant Acceptance Policy, and can we receive payouts to a Malian bank account? Please confirm in writing, including any reserve and the payout fee.
3. **Envoyer la même demande en parallèle à FastSpring et à 2Checkout (2Monetize).**
4. Si Dodo accepte : compte **Individual** (pièce d'identité + selfie + compte bancaire à son nom exact), seuil de versement à 50-100 $, ne pas laisser grossir le solde, remboursements et litiges très surveillés.
5. Si tous refusent ou tardent, et dès que le RCCM est prêt : CinetPay ou PayDunya (ou SasPay, après un test de retrait) en **carte uniquement**, achats ponctuels (accès 30 jours ou packs, sans renouvellement automatique), petits montants et retraits fréquents. Taxes des clients étrangers à notre charge.

### 2. Cible

- **Merchant of record au nom de la société malienne** (Dodo « Registered Entity », ou FastSpring selon l'accord écrit obtenu), avec compte bancaire professionnel.
- **Toujours un second prestataire validé** (ne jamais dépendre d'un seul).
- Société étrangère + Stripe : seulement si un avocat, un comptable et la banque du futur compte confirment, et avec un dirigeant réellement éligible.

## À faire par le porteur

- Choisir et ouvrir un compte bancaire à son nom ; demander le code SWIFT, la réception en USD et les frais.
- Pièce d'identité valide (passeport de préférence).
- Publier le site **avant** la demande : tarifs, CGU, politique de confidentialité, remboursement/résiliation, contact, mention de la base légale et du retrait des données (le prestataire compare le formulaire au site ; les pages « bientôt disponible » sont refusées).
- Envoyer les demandes d'accord ; conserver les réponses écrites.
- Terminer SARL/RCCM/NIF, puis compte professionnel et comptable.

## À coder (une fois un prestataire accepté ; exemple Dodo)

- `packages/billing/src/providers/dodo.ts` : classe implémentant `PaymentProvider` (`packages/billing/src/payments.ts`), SDK officiel `dodopayments` (à auditer avant ajout).
- `createCheckout` : session de paiement hébergée ; table de correspondance plan/pack → identifiant produit (variables d'environnement) ; `organizationId` en métadonnées ; sièges supplémentaires en add-on ; `successUrl`/`cancelUrl`.
- `parseWebhook` : signature **Standard Webhooks** (en-têtes `webhook-id`, `webhook-timestamp`, `webhook-signature`), via `client.webhooks.unwrap` ; `verifySignedPayload` actuel (format `t=,v1=`) **ne convient pas**. Fenêtre anti-rejeu, `eventId` = `webhook-id`, `occurredAt` = `timestamp` (les événements peuvent arriver dans le désordre).
- Correspondance : `subscription.active` → `subscription.activated` ; `subscription.renewed` → idem ; `subscription.cancelled` / `expired` → `subscription.canceled` ; `payment.succeeded` d'un pack → `pack.purchased` (ne pas compter le paiement d'un abonnement comme un pack).
- **Manques du schéma `BillingEvent`** à ajouter : changement d'offre ou de sièges (`subscription.plan_changed`), impayé (`on_hold`, `past_due`, `failed`), remboursement et litige (`refund.succeeded`, `dispute.*`) pour retirer les crédits.
- `getCustomerOverview` et lien vers le portail client du prestataire.
- Brancher dans `apps/web/src/server/payments.ts` ; variables `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_WEBHOOK_KEY`, environnement test/réel ; tests (signature invalide, rejeu, désordre).
- La licence annuelle 1 990 $ : paiement unique puis génération manuelle (`pnpm license sign`) ; à ajouter à `CheckoutRequest` si achat en ligne. Vérifier que le prestataire accepte la vente de licences auto-hébergées.
- Garder l'adaptateur isolé pour pouvoir changer de prestataire.

## Sources (consultées le 2 janvier 2027 ; date de la page si connue)

- Dodo, pays (27/08/2026) : https://docs.dodopayments.com/miscellaneous/accepted-countries-and-territories
- Dodo, politique d'acceptation : https://docs.dodopayments.com/miscellaneous/merchant-acceptance
- Dodo, vérification : https://docs.dodopayments.com/miscellaneous/verification-process
- Dodo, versements : https://docs.dodopayments.com/features/payouts/payout-structure
- Dodo, tarifs : https://dodopayments.com/pricing
- Dodo, webhooks : https://docs.dodopayments.com/developer-resources/webhooks et https://docs.dodopayments.com/developer-resources/webhooks/intents/webhook-events-guide
- Avis Dodo (12/12/2026, publié par un concurrent, GoodPay) : https://goodpay.dev/articles/dodo-payments-review
- Avis Dodo : https://trustpilot.com/review/dodopayments.com ; https://reddit.com/r/SaaS/comments/1u7givm/dodopayments_is_litterly_scaam ; https://reddit.com/r/SideProject/comments/1sict14/dodo_payments_suspended_my_account_and_refunded
- Paddle, interdits (13/04/2026) : https://paddle.com/help/start/intro-to-paddle/what-am-i-not-allowed-to-sell-on-paddle
- Polar (01/01/2027) : https://polar.sh/docs/merchant-of-record/supported-countries
- Creem (28/12/2026) : https://docs.creem.io/merchant-of-record/supported-countries
- Lemon Squeezy : https://docs.lemonsqueezy.com/help/getting-started/supported-countries
- 2Checkout (05/11/2026) : https://docs.2checkout.com/get-started/getting-started/help-and-faqs
- FastSpring : https://fastspring.com/terms-use/restricted-countries ; https://founder-rails.com/providers/fastspring
- Gumroad : https://pocketsflow.com/supported-countries/gumroad
- Whop : https://whop.com/prohibited-products-and-services ; https://getpaidatlas.com/country/mali
- Stripe : https://stripe.com/global ; https://docs.stripe.com/payments/managed-payments/eligibility ; https://stripe.com/atlas ; https://stripe.com/legal/restricted-businesses (22/09/2026)
- Stripe Treasury Atlas (28/12/2026) : https://support.stripe.com/questions/treasury-account-availability-for-stripe-atlas-businesses
- Mercury : https://support.mercury.com/hc/en-us/articles/28771710754580-Prohibited-countries
- Relay et comparatif (23/11/2026) : https://nonresidentbanking.org/pages/country-lists-by-provider.html
- Hub2 (17/11/2026) : https://docs.hub2.io/integration/fr/subscriptions/subscriptions_introduction
- CinetPay : https://cinetpay.com/products/payments ; https://financialafrik.com/2026/03/25/entretien-exclusif-avec-daniel-dindji-directeur-general-de-cinetpay ; https://osiris.sn/apres-une-cyberattaque-cinetpay-doit-plus-d-un-milliard-de-francs-cfa-a-des.html
- PayDunya : https://developers.paydunya.com/doc/FR/softpay ; https://kolonell.com/fr/blog/paiement-mobile-money-mali-orange-money-moov-site-2026
- FedaPay : https://support.fedapay.com/portal/fr/kb/articles/dans-quels-pays-intervient-fedapay
- Flutterwave : https://theinternets.money/providers/flutterwave/in/mali
- Paystack : https://support.paystack.com/en/articles/2130562
- SasPay : https://saspay.me ; https://saspay.me/conditions-utilisation (16/10/2026) ; https://saspay.me/mentions-legales ; https://docs.saspay.me/llms.txt ; https://docs.saspay.me/api-reference/reference/formats (16/11/2026) ; https://docs.saspay.me/api-reference/wallet (24/09/2026) ; https://docs.saspay.me/account-setup ; https://paymap.africa/en/providers/saspay (21/12/2026) ; https://linkedin.com/company/saspay ; https://monetiz.app/info/cgv (10/11/2026)
- Services proches : https://moneroo.io/en/coverage ; https://developers.ligdicash.com/api-paiement/cartes-visa/introduction
- Changes UEMOA (09/2026) : https://bankipay.io/blog/rapatriement-recettes-exportation-uemoa
