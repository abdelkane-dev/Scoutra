# Structure internationale pour Scoutra (état au 2 janvier 2027)

Complète `paiement-2027.md`. Ce n'est pas un avis juridique ou fiscal.
**[CONFIRMÉ]** = page officielle lue ou citée par la recherche. **[SECONDAIRE]** = cabinet, comparateur, forum. **[SUPPOSÉ]** = déduction ou estimation, à vérifier.
Hypothèse : fondateur **résident au Mali**. La nationalité change certaines réponses (e-Residency), elle est à préciser.

## 1. L'essentiel

1. **La résidence suit le fondateur.** Une société à l'étranger ne change ni la banque qui vous refuse pour votre adresse, ni les règles de change UEMOA, ni l'impôt au Mali.
2. **Le produit compte autant que le pays.** Paddle et Polar interdisent des catégories qui touchent la prospection. Aucun accord n'est acquis sans réponse écrite.
3. **Recommandation : deux temps.** Encaisser d'abord avec une société au pays et un merchant of record (MoR) qui accepte par écrit. Créer ensuite une **LLC américaine (Wyoming) avec Stripe**, seulement après trois feux verts (banque, autorisation de change, accord Stripe).

## 2. Compatibilité du produit avec les prestataires

| Prestataire | Ce que disent les règles | Lecture pour Scoutra |
|---|---|---|
| **Stripe** (direct) [CONFIRMÉ, liste du 22/09/2026] | Interdit « Telemarketing », « Sales of online traffic or engagement », et ce qui « infringe or facilitate infringement upon [...] privacy rights of any third party ». La génération de leads n'est pas nommée | Le plus ouvert sur le papier. « Non cité » ne veut pas dire accepté. Vendre des données personnelles sans base légale est risqué [SECONDAIRE] |
| **Paddle** [CONFIRMÉ, 13/04/2026] | Interdit « Mass Marketing Products, including [...] SMS marketing and Message App marketing », « Automated Social Media Marketing », l'offre « marketed through the use of outbound telemarketing » ou qui « Contravenes the requirements for the provision of consent under the [...] GDPR » | Refus probable |
| **Polar** [CONFIRMÉ, 01/10/2026] | Interdit « Advertising and unsolicited marketing services, including [...] lead generation, bulk SMS and automated outreach » et les « OSINT platforms » qui exposent des données sur des personnes | Refus quasi certain (et Mali absent des versements) |
| **Dodo** [CONFIRMÉ, voir `paiement-2027.md`] | Interdit « lead scraping, mass outreach or spam tools » ; « Marketing & outreach tools » en revue renforcée | Possible après revue écrite |
| **Stripe Managed Payments** [CONFIRMÉ] | SaaS éligible ; exclut les services « consulting, marketing [...] » ; 37 pays d'implantation (US, UK, UE, CH, NO, LI, CA, AU, HK, JP, SG) ; revue d'éligibilité | Possible avec une société là-bas |
| **Chargebee** [SECONDAIRE] | Logiciel de facturation, **pas un MoR** : il faut une passerelle (donc un compte Stripe ou autre) et gérer les taxes. 0 $ + 0,80 % ou 99 $/mois + 0,65 % | Inutile au démarrage |
| **Lemon Squeezy** | Fermé aux nouveaux, arrêt le 31/03/2027 [SECONDAIRE] | Non |

Conseil : décrire le produit honnêtement (recherche commerciale B2B, entreprises, base légale, désinscription, aucun envoi automatique). Ne pas maquiller « prospection » : un fondateur refusé à cause d'une page « cold email » raconte que la décision reste attachée au produit [SECONDAIRE].

## 3. Comparatif des juridictions

| Juridiction | Ouvert à notre cas | Création / an | Délai | Impôt de la société (sur place) | Banque à distance | Paiement | Verdict |
|---|---|---|---|---|---|---|---|
| **US, LLC Wyoming** | Oui, aucune condition de résidence [SECONDAIRE] | 100 $ + agent ; 60 $ de rapport annuel + agent [SECONDAIRE] | Jours ; EIN sans SSN 10 à 40 jours ouvrés | 0 $ fédéral en général sans activité aux US ; **Form 5472 + 1120 pro forma obligatoire, amende 25 000 $** | Difficile (voir §4) | Stripe US, sur dossier | **Cible** |
| **US, Delaware (Stripe Atlas)** | « From anywhere in the world » [CONFIRMÉ] ; interdits Atlas : 5 pays sous sanctions [SECONDAIRE] | 500 $ puis 100 $/an [CONFIRMÉ] ; LLC : taxe **400 $/an** depuis l'exercice 2026 ; C-Corp : franchise tax dès 400 $ (méthode par actifs) + 50 $ [SECONDAIRE] | 1 jour ouvré | C-Corp : 21 % + retenue 30 % sur dividendes (pas de convention US-Mali connue [SUPPOSÉ]) | Idem | Stripe US | Seulement si levée de fonds (alors C-Corp) |
| **Royaume-Uni, Ltd** | Oui, vérification d'identité obligatoire | 100 £ ; 50 £ + comptable dès env. 950 £/an [SECONDAIRE] | 24 h | 19 % (jusqu'à 50 k£), 25 % au-delà de 250 k£, **même gérée de l'étranger** | Banques classiques : résident UK exigé ; Wise, Revolut, Tide selon pays [SECONDAIRE] | Stripe UK, Managed Payments. TVA : pas de seuil si dirigée hors UK (ventes aux particuliers UK) | 2e choix |
| **Estonie, OÜ** | **Fermé si citoyen du Mali, Burkina Faso, Nigeria** (et 7 autres), sauf exceptions [CONFIRMÉ] ; retrait de carte : Le Caire seul en Afrique [SECONDAIRE] | e-Residency 165 € dès 2027 + env. 265 € ; environ 600 € la 1re année [SECONDAIRE] | 6 à 8 semaines | 0 % tant que non distribué, 22/78 à la distribution | LHV 300 € non-résident, Wise, Revolut, sans garantie | Stripe, Managed Payments | Écartée si nationalité restreinte |
| **Irlande, Ltd** | Administrateur EEE ou caution 25 000 € (prime env. 1 500 à 2 500 € pour 2 ans) | 50 € ; 900 à 6 500 $ la 1re année [SECONDAIRE] | 1 à 2 semaines | 12,5 % | Banques irlandaises réticentes | Stripe, Managed Payments | Trop chère |
| **Pays-Bas, BV** | Oui, sans administrateur local | Notaire 500 à 1 500 € + 85 € ; 3 000 à 4 000 €/an [SECONDAIRE] | env. 7 jours ouvrés | 19 % puis 25,8 % | Banques souvent réticentes | Stripe, Managed Payments | Trop chère |
| **Émirats (Meydan, IFZA, RAKEZ, DMCC)** | Oui | Meydan dès 12 500 AED ; IFZA avec visa 22 à 29 k AED ; RAKEZ env. 3 500 à 18 000 AED ; DMCC env. 35 à 40 k [SECONDAIRE] | Jours | 9 % au-delà de 375 000 AED ; Small Business Relief prolongé à 2029 (CA ≤ 3 M AED, pas pour un « Qualifying Free Zone Person ») | Ouverture incertaine | Stripe AE | Pertinent seulement si vous vivez aux Émirats |
| **Singapour** | Administrateur résident obligatoire (prête-nom env. 1 800 à 3 500 $US/an) | 315 S$ + prête-nom | 1 à 3 jours | 17 % (exonérations jeunes sociétés) | Difficile à distance | Stripe, Managed Payments | Non |
| **Hong Kong** | Aucun administrateur local ; secrétaire local ; audit obligatoire | env. 3 900 HK$ + secrétaire + audit | 1 jour | 8,25 % puis 16,5 % | Difficile ; fintechs possibles | Stripe, Managed Payments | Non |
| **Maurice** | Société « domestic » : 1 administrateur résident ; GBC : administrateur agréé et substance | Élevé | Semaines | Selon statut | Visite souvent attendue | Stripe non disponible selon un cabinet [SECONDAIRE] | Non |
| **Canada** | **Non étudié en détail** | - | - | - | - | Stripe, Managed Payments | À revoir si besoin |
| **Société au Mali + MoR** | Oui | SARL/RCCM (voir autres docs) | Quelques semaines | IS 30 %, minimum 1 % du CA [SECONDAIRE] | Banque locale | Dodo (accord écrit), FastSpring (à demander) | **Maintenant** |

## 4. Banque : le vrai verrou

| Compte pour une LLC US | Fondateur résident au Mali |
|---|---|
| **Mercury** | **Refusé** (résidence) [CONFIRMÉ]. Idem Burkina, Nigeria, Cameroun ; le Sénégal ne figure pas sur la liste [SECONDAIRE] |
| **Relay** | **Refusé** (résidence ou nationalité) [SECONDAIRE] |
| **Wise Business** | Mali absent des listes d'exclusion des coordonnées USD [CONFIRMÉ]. Il faut une adresse d'activité réelle dans un pays servi (pas l'agent enregistré ni une boîte postale). Ouverture pour le Mali **non confirmée**. Nevada refusé [SECONDAIRE] |
| **Payoneer** | Accepte des entreprises du Mali [SECONDAIRE]. Pour une LLC : possible, mais c'est un compte de réception et des versements Stripe sont parfois rejetés [SECONDAIRE] |
| **Airwallex** | Décide selon la résidence et demande un lieu d'activité réel aux US [SECONDAIRE] : peu probable |
| **Revolut Business** | Non disponible pour ce cas [SUPPOSÉ, non vérifié] |
| **Stripe Treasury (Atlas)** | Représentant hors US : solde en stablecoins seulement (voir `paiement-2027.md`) |

Stripe US [CONFIRMÉ] : société immatriculée aux US, adresse physique du lieu principal d'activité (pas de boîte postale), EIN, vérification du représentant (pièce d'identité ; sans SSN, un identifiant fiscal local peut être demandé). Les versements vont sur un compte en USD aux US au nom de la société [SECONDAIRE]. La recevabilité d'une adresse d'activité au Mali reste **à faire confirmer par Stripe**.

**Rapatriement.** Flux prévu : Stripe → compte USD de la LLC → banque malienne (Wise, Payoneer ou SWIFT). Techniquement possible [SUPPOSÉ] ; légalement encadré (§5).

## 5. Droit et fiscalité du pays de résidence (à ne pas rater)

- **Investir hors UEMOA** (créer et capitaliser une LLC) : autorisation préalable du ministre des Finances, et au moins **75 % financés par des ressources mobilisées à l'étranger** (Règlement 06/2024/CM/UEMOA, art. 12) [CONFIRMÉ].
- **Compte à l'étranger** : autorisation préalable après avis conforme de la BCEAO (art. 7) [CONFIRMÉ]. Application à un compte au nom de la LLC : à demander.
- **Recettes et revenus en devises** : à céder à un intermédiaire agréé et à rapatrier [CONFIRMÉ, SECONDAIRE pour les détails]. Laisser la trésorerie à l'étranger n'est donc pas libre.
- **Établissement stable** : le CGI malien vise le « siège de direction » et le « lieu de direction effective » au Mali [CONFIRMÉ, annexe fiscale DGI]. Une LLC dirigée depuis le Mali risque l'**IS à 30 %** au Mali, même si elle paie 0 $ aux US.
- **Dividendes** : imposables au Mali (IRVM) ; taux et crédit d'impôt étranger à confirmer.
- **AML** : le Mali est sorti de la liste grise du GAFI en juin 2025, la Côte d'Ivoire en octobre 2026 [SECONDAIRE]. Les contrôles d'identité des prestataires restent stricts.

## 6. Retours réels

- Banque : des fondateurs d'Algérie et du Pakistan avec LLC et EIN refusés par Mercury, Relay ou Airwallex, faute de preuve d'adresse ou à cause de la résidence [SECONDAIRE, Reddit].
- Comptes fermés : Atlas + Stripe fermé après un premier encaissement, fonds retenus 120 jours (HN, juin 2026) ; fermeture sans explication d'une société créée avec Atlas (HN, février 2026) [SECONDAIRE].
- Wise approuvé puis fermé, Mercury fermé en quelques heures (r/digitalnomad) [SECONDAIRE].
- Outil d'emailing : Stripe Inde et Paddle refusent, Dodo accepte (Indie Hackers) [SECONDAIRE].
- Conseil récurrent : un MoR évite la gestion des taxes ; toujours avoir un second prestataire.
- Limites : extraits de Reddit, HN et Indie Hackers seulement ; rien d'exploitable trouvé sur X et LinkedIn ; aucun retour d'un fondateur SaaS malien.

## 7. Recommandation

### 1re option : LLC Wyoming + Stripe (la cible), en passant par un MoR

**Phase A, maintenant (0 à 3 mois)**
1. Garder la bêta gratuite ; publier tarifs, CGU, confidentialité, remboursement, contact, base légale et retrait des données.
2. Demander un accord écrit à Dodo et FastSpring ; encaisser avec la société au pays.
3. Écrire à Stripe avant toute dépense : « US LLC, sole owner resident in Mali with a Malian passport or ID, B2B sales-research SaaS, no scraping of personal social profiles, no automated messaging. Is this eligible? Which business address do you accept? Which payout account? »
4. Consulter un fiscaliste international **et** la banque sur les art. 7 et 12 ; déposer la demande d'autorisation.

**Phase B, seulement si les trois feux sont verts** (autorisation de change, banque USD confirmée par écrit ou ouverte, Stripe ne dit pas non)
1. LLC Wyoming à un seul associé, agent enregistré (ou Atlas si vous préférez le parcours intégré Delaware : 500 $, taxe LLC 400 $/an).
2. Operating agreement, puis EIN (Form SS-4).
3. Compte USD : Wise Business d'abord, Payoneer en secours, avec une vraie adresse d'activité.
4. Stripe US + Stripe Billing + Stripe Tax ; demander ensuite Managed Payments pour déléguer les taxes. Sans lui, la TVA UE et UK sur les ventes aux particuliers est à votre charge (B2B assujetti : autoliquidation).
5. Convention écrite entre la LLC et la société au pays (ou le fondateur), comptabilité des flux, Form 5472 chaque année, déclarations au Mali.
6. Garder le MoR actif en second rail.

**Budget la 1re année (estimations, hors impôts)**

| Poste | Montant |
|---|---|
| Dépôt Wyoming + agent enregistré | 150 à 300 $ |
| Rapport annuel (dès l'année 2) | 60 $ |
| Wise Business | 31 $ |
| Form 5472 par un préparateur | 300 à 800 $ [SUPPOSÉ] |
| Fiscaliste international + conseil local | 500 à 2 000 $ [SUPPOSÉ] |
| **Total** | **environ 1 000 à 3 200 $** |

Années suivantes : environ 500 à 1 500 $ [SUPPOSÉ]. Frais d'encaissement en plus (Stripe US : 2,9 % + 0,30 $, +1,5 % carte étrangère, +1 % de change ; Managed Payments : +3,5 %).

### 2e option : UK Ltd + Stripe UK (si la voie américaine bloque à la banque)

1. Vérifier d'abord qu'un compte (Wise, Revolut, Tide) accepte un administrateur résident au Mali.
2. Vérification d'identité Companies House, adresse enregistrée au Royaume-Uni, immatriculation (100 £).
3. Comptable britannique, comptes annuels, déclaration de corporation tax, TVA dès la première vente à un particulier UK.
4. Budget 1re année : environ 1 500 à 2 500 £ [SECONDAIRE pour les tarifs].
Inconvénient : 19 % d'impôt britannique sur les bénéfices, plus le risque malien (convention UK-Mali non vérifiée, double imposition possible). Les mêmes autorisations UEMOA s'appliquent.

**Si rien ne passe :** rester en société au pays + MoR. Un prête-nom, une fausse adresse ou une résidence de façade n'est pas une option (fermeture, fonds gelés).

## 8. À valider avec un fiscaliste international

1. Autorisation art. 12 : applicable à une LLC peu capitalisée ? Comment satisfaire les 75 % ? Délai et chances au Mali ?
2. Compte au nom de la LLC : relève-t-il de l'art. 7 ? Obligation et délai de rapatriement ?
3. La LLC est-elle traitée comme société ou comme transparente au Mali ? Direction effective, IS 30 %, minimum 1 %, TVA.
4. Imposition des sommes reçues par le fondateur (dividendes, distributions, salaire).
5. US : absence d'activité effective aux US (ECI), Form 5472, déclarations d'État.
6. Prix de transfert entre LLC et société locale.
7. TVA/sales tax des ventes mondiales sans MoR.
8. RGPD : représentant dans l'UE (art. 27) et au Royaume-Uni.
9. Effet d'un déménagement futur (toute la réponse changerait).

## Sources (consultées le 2 janvier 2027 ; date de page si connue)

Prestataires
- https://stripe.com/legal/restricted-businesses (22/09/2026)
- https://paddle.com/help/start/intro-to-paddle/what-am-i-not-allowed-to-sell-on-paddle (13/04/2026)
- https://polar.sh/legal/acceptable-use-policy (01/10/2026)
- https://docs.stripe.com/payments/managed-payments/eligibility
- https://stripe.com/atlas ; https://support.stripe.com/questions/requirements-for-having-a-us-stripe-account
- https://support.stripe.com/questions/business-rep-owner-tax-id-requirements-for-us-companies
- https://docs.dodopayments.com/miscellaneous/accepted-countries-and-territories
- https://creem.io/blog/paddle-vs-chargebee (28/12/2026)
- https://nonresidentbanking.org/pages/stripe-us-llc-owners-abroad.html (25/11/2026)

Banque
- https://support.mercury.com/hc/en-us/articles/28771710754580-Prohibited-countries
- https://nonresidentbanking.org/pages/country-lists-by-provider.html (23/11/2026)
- https://wise.com/help/articles/2810318/can-i-get-usd-account-details
- https://compaqformations.com/wise-business-us-llc-non-resident/ (29/12/2026)
- https://theinternets.money/providers/payoneer/in/mali ; https://foundlie.com/blog/stripe-payouts-to-payoneer-wise-or-airwallex (17/11/2026)
- https://outsidefounder.com/data/us-banking-eligibility-by-country (09/12/2026)

Juridictions
- https://adlega.com/compare/stripe-atlas-pricing (13/10/2026)
- https://zerotax.llc/news/delaware-llc-annual-fee-400 (08/12/2026) ; https://bretifyconsultants.com/blog-wyoming-vs-delaware-llc (29/12/2026)
- https://sprytax.com/blog/form-5472-foreign-owned-llc (30/10/2026) ; https://llcstation.com/2026/01/26/do-non-residents-pay-u-s-taxes-on-an-llc-what-you-must-know-in-2026
- https://blog.launchese.com/uk-company-registration ; https://fileminder.co.uk/en/non-resident-director ; https://taxdigit.co.uk/non-resident-uk-company-package ; https://boruconsulting.com/blog/uk-vat-registration-non-resident-business
- https://learn.e-resident.gov.ee/hc/en-gb/articles/4575271559441-Restrictions-on-e-Residency-applications ; https://euincguide.org/guide/estonia-e-residency-nigeria (27/09/2026) ; https://nomadforums.com/t/estonia-e-residency-company-formation-2026-cost-tax-pe-trap/156
- https://globallawexperts.com/news/ireland-company-formation-cost ; https://lanzamo.com/global/ireland/cost ; https://bvform.nl/compare/bv-vs-irish-ltd ; https://complyglobally.com/netherlands-dutch-bv-costs-annual-expenses
- https://swifthub.ae/ifza-freezone ; https://startupik.com/uae-free-zone-company-cost-startup-2026 ; https://lexology.com/library/detail.aspx?g=9e74074d-be7c-40cb-be3a-a4667665ed66
- https://sleek.com/sg/resources/singapore-vs-hong-kong-where-should-you-incorporate-your-business ; https://peblx.com/blog-posts/hong-kong-vs-singapore-where-to-set-up-your-company-in-2026
- https://mauritiusincorporation.com/secteurs/ict-software-company ; https://brikseka.com/company-formation/mauritius

Mali et UEMOA
- https://labase-lextenso.fr/sites/lextenso/files/lextenso_upload/l_regl._ndeg_062024cmuemoa.pdf
- https://uianet.org/fr/actualites/le-reglement-n062024cmuemoa-et-la-structuration-des-financements-transfrontaliers
- https://www.startyour.llc/fr/from/senegal (23/11/2026)
- https://dgi.gouv.ml/wp-content/uploads/2019/01/Annexe-fiscale-site-web.pdf (texte ancien : vérifier la version en vigueur) ; https://uggcafrica.com/fr/investir-au-mali-ohada
- https://emgovernancereview.com/fatf-grey-list (24/12/2026)

Retours
- https://news.ycombinator.com/item?id=48432117 ; https://news.ycombinator.com/item?id=47171407
- https://reddit.com/r/algeriatech/comments/1vlvbk3/my_experience_with_a_us_llc_still_no_bank_account
- https://reddit.com/r/pakistan/comments/1wqq15z/pakistani_founder_with_a_us_llc_ein_every_bank
- https://reddit.com/r/digitalnomad/comments/1nnlwi6/llc_ein_but_no_bank_wise_closed_me_mercury
- https://reddit.com/r/SaasDevelopers/comments/1wgmem2/our_payment_provider_declined_our_product_and_the
- https://indiehackers.com/post/yWDj5SEqvYxunX8AyRVO
