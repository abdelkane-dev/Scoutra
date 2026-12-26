# Revue de sécurité — routes CRM (commits 19a90b4..fabdc80)

Date : 23/11/2026 · Lecture seule (security-auditor). **Aucun critique ni haut ; 6 moyens, 14 bas/info.**
Conformes : RLS FORCE sur les 14 tables, fonctions SECURITY DEFINER saines, apiRoute partout, portée par rôle, automatisations sans boucle, séquences sans envoi, clés API chiffrées, export CSV protégé, facturation sans invention.

| # | Gravité | Où | Problème | Correctif |
|---|---|---|---|---|
| 1 | Moyenne | `api/pipeline/route.ts:39` | Somme des valeurs castée en int → débordement → 500 pour toute l'organisation | bigint/numeric |
| 2 | Moyenne | `compliance/suppressions`, `compliance.ts` | Un membre sans 2FA peut opposer un domaine entier (ex. gmail.com) et détruire les contacts d'autres | Domaine réservé à compliance:manage, webmails exclus |
| 3 | Moyenne | `worker/campaign/search.ts`, `compliance.ts` | Opposition par domaine appliquée seulement au domaine principal | Tester le domaine de chaque email et chaque site du groupe |
| 4 | Moyenne | `sequences.ts`, `automations.ts` | Séquences continuent après opposition ; maxFollowUps non appliqué ; export garde les prospects opposés | Arrêt des inscriptions, plafond, exclusion export |
| 5 | Moyenne | `automations.ts`, `compliance.ts` | Effacement incomplet : nom dans notifications, journaux d'export, recherches | Anonymiser / purger |
| 6 | Basse | `messages/[id]/regenerate` | Plafond de régénération contournable | Compter tout, verrou |
| 7-20 | Basses/info | divers | Transitions de messages libres, écritures viewer sur vues, GET avec effet de bord, plafonds de nombre, attribution à un rôle sans lecture, CSV qui corrompt les numéros +221…, fonction worker exposée au web, chiffré conservé après révocation, dates de demandes libres, quota support par org, tone hors encapsulation, pause qui republie, indices pseudonymisés | Voir rapport détaillé de l'agent |

Statut : E1, E4, E8 conformes ; E2, E3 avec réserves ; E6, E7, E9 partiels.

## Suivi des constats bas (26/12/2026)

| # | Sujet | Traitement |
|---|---|---|
| 6 | Régénération contournable | Corrigé : toute régénération compte, recontrôle sous verrou |
| 7 | Transitions de messages libres | Corrigé : table `MESSAGE_TRANSITIONS` (`409` sinon) |
| 8 | Écritures « lecture seule » sur les vues | Corrigé : `prospect:write` (vues et recherches enregistrées) |
| 9 | GET avec effet de bord | Corrigé : les étapes par défaut ne sont plus insérées à la lecture. La journalisation `contacts_viewed` est volontaire |
| 10 | Aucun plafond de nombre | Corrigé : `OBJECT_LIMITS` (`429 quota_exceeded`) |
| 11 | Attribution à un rôle sans lecture | Corrigé : prospects, tâches, automatisations |
| 12 | CSV corrompant les numéros | Déjà corrigé (commit fe94ebe) |
| 13 | Fonctions du balayage exécutables par le web | **Accepté** : web et worker partagent `scoutra_app` ; les fonctions ne renvoient que des identifiants. Séparer les rôles exigerait une seconde identité de base (à faire si le modèle de menace évolue) |
| 14 | Secret chiffré conservé après révocation | Corrigé : `ciphertext` et `wrappedDek` effacés |
| 15 | Dates de demandes libres | Corrigé : ni futur, ni plus d'un an |
| 16 | Quota support par organisation | Corrigé : 5/h par personne, 30/h par organisation |
| 17 | Ton hors encapsulation | Corrigé |
| 18 | Pause qui republie | Corrigé : report de la même tâche (`Deferred`) |
| 19 | Indices pseudonymisés | Corrigé après effacement (`•••@•••.tld`) ; la liste d'opposition saisie à la main garde l'indice masqué, nécessaire pour la reconnaître |
| 20 | (Non détaillé dans ce résumé) | Le rapport détaillé n'a pas été conservé dans le dépôt : à re-vérifier lors de la prochaine revue |
