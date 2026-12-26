# Vérification des applications chez Google et Microsoft

Sans vérification : mode **test** (comptes ajoutés à la main), suffisant pour développer et pour
les premiers utilisateurs invités. Les dépôts attendent la structure juridique et le domaine.

## Mode test (dès maintenant)

### Google

1. Console Google Cloud → nouveau projet → activer **Gmail API** et **Google Sheets API**.
2. Écran de consentement OAuth : type *External*, état *Testing*, ajouter les adresses testeuses.
3. Identifiants → *ID client OAuth* (application Web) ; URI de redirection :
   `https://<domaine>/api/oauth/google/callback` (local : `http://localhost:3000/...`).
4. `.env` : `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`.
5. En état *Testing*, les jetons de rafraîchissement expirent au bout de 7 jours : la boîte passe
   « à reconnecter ».

### Microsoft

1. Portail Entra → Inscriptions d'applications → comptes de tout annuaire et comptes personnels.
2. URI de redirection (Web) : `https://<domaine>/api/oauth/microsoft/callback`.
3. Permissions déléguées Microsoft Graph : `Mail.Send`, `offline_access`, `openid`, `email`.
4. Secret client → `.env` : `MICROSOFT_OAUTH_CLIENT_ID`, `MICROSOFT_OAUTH_CLIENT_SECRET`,
   `MICROSOFT_OAUTH_TENANT=common`.

## Portées demandées (et pourquoi)

| Fournisseur | Portée | Catégorie | Usage |
| --- | --- | --- | --- |
| Google | `openid`, `email` | non sensible | afficher l'adresse connectée |
| Google | `gmail.send` | sensible | envoyer le message validé par l'utilisateur |
| Google | `drive.file` | non sensible | créer la feuille d'export (et elle seule) |
| Microsoft | `Mail.Send`, `offline_access`, `openid`, `email` | déléguées | idem |

Aucune lecture de boîte : ni portée restreinte Google (pas d'audit CASA), ni `Mail.Read`. Les
réponses sont saisies à la main par l'utilisateur.

## À déposer chez Google (vérification de portée sensible)

- [ ] Entreprise enregistrée et adresse de contact ; nom et logo de l'application.
- [ ] Domaine vérifié dans Search Console.
- [ ] Page d'accueil publique, **politique de confidentialité** (mention « Limited Use » des
      données Google) et **conditions d'utilisation** sur ce domaine.
- [ ] Justification de chaque portée (tableau ci-dessus).
- [ ] Vidéo de démonstration : écran de consentement (avec l'ID client visible), envoi d'un message
      validé, export Sheets, désinscription.
- Délai indicatif : environ 10 jours, 2 à 6 semaines avec les allers-retours.

## À déposer chez Microsoft

- [ ] Compte du programme partenaire Microsoft (entreprise) et vérification d'éditeur.
- [ ] Domaine d'éditeur vérifié (`/.well-known/microsoft-identity-association.json`).
- [ ] Liens vers confidentialité et conditions dans l'inscription d'application.
- Sans éditeur vérifié : écran « non vérifié » ou blocage par l'administrateur du client.

## Avant d'ouvrir l'envoi

SPF, DKIM et DMARC du domaine de l'expéditeur ; plafond par défaut de 30 messages par jour et par
boîte ; lien de désinscription et `List-Unsubscribe` en un clic sur chaque message.
