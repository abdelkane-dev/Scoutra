# Revue de sécurité — console opérateur, purge, notifications, XLSX (64dfe24..289adc9)

Date : 26/12/2026 · Lecture seule (security-auditor).

| ID | Gravité | Où | Problème | Correctif |
|---|---|---|---|---|
| C1 | Critique (si Google activé) | `0013_operator.sql:77`, `server/session.ts:133`, `packages/auth/src/auth.ts:218` | Connexion Google sans TOTP + délier le compte Google → accès complet à la console opérateur | Refuser toute création de session d'un utilisateur 2FA hors chemins mot de passe/TOTP (hook `session.create.before`) ; `disableImplicitLinking` ; `mfaVerifiedAt` exigé pour opérateur et actions sensibles ; révocation des sessions |
| H1 | Haute (si Google activé) | `server/session.ts:109`, `auth.ts:338` | Owner 2FA connecté via Google passe les actions sensibles | Même correctif |
| M1 | Moyenne | `api/messages/[id]/regenerate` | Régénérations simultanées : coût IA non enregistré | Réservation sous verrou avant l'appel IA |
| M2 | Moyenne | `packages/crm/src/retention.ts` | Campagnes en pause (dont suspension) jamais purgées | Ne pas protéger les pauses anciennes |
| B1 | Basse | worker campagnes, hooks invitation | Suspension non vérifiée par le worker et certaines routes d'invitation | Vérifier suspended_at |
| B2 | Basse | `operator/.../credits` | Pas de plafond cumulé ; auto-octroi | Plafond journalier, refus si membre |
| B3 | Basse | `server/session.ts` | 500 au lieu de 403 | Traduire 42501 |
| B4 | Basse | `api/email/unsubscribe` | Limite globale saturable | Limite par IP |

Conformes : fonctions SECURITY DEFINER, auto-promotion impossible, purge par organisation, désinscription HMAC, XLSX sans formules.

## Suivi (26/12/2026)

- **C1 / H1** : corrigés. Hook `session.create.before` en refus par défaut (variantes couvertes :
  Google redirection et idToken, `verify-email` avec connexion automatique, tout appel sans chemin
  connu ; lien magique, passkey, impersonation non activés et refusés de fait), `mfaVerifiedAt`
  exigé, appareil de confiance désactivé, liaison implicite désactivée, sessions révoquées.
- **M1, M2, B1, B2, B3, B4** : corrigés, avec tests (B4 sans test dédié).
