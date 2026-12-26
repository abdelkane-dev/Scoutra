# Charte Scoutra v2 — « Instrument de terrain »

Remplace `docs/design/guidelines.md` (v1). Date : 26/12/2026. Source des jetons : `packages/ui/src/styles/tokens.css`.

## 1. Idée directrice
Scoutra est un **instrument** : on lui décrit une cible, six agents vont sur le terrain, et l'écran rend compte de ce qu'ils font, en direct, comme un relevé. Le design emprunte au vocabulaire des instruments de mesure (relevés, registres, traces, repères) plutôt qu'à celui du marketing.
- **Un seul moment fort par écran.** Sur la landing : la démonstration du relevé d'agents. Dans l'app : la file d'attention de l'accueil et le registre d'agents de la recherche. Tout le reste est calme.
- **La trace.** Le logo « Trace » (un S-itinéraire terminé par un point) fournit le seul motif graphique : une ligne en pointillés qui relie des points (étapes d'agents, frise de séquence, parcours de pipeline). Jamais décoratif : il relie toujours des étapes réelles.
- **Le chrome s'efface.** Rail et panneau sur le ton du canevas, contenu sur la surface. La couleur n'apparaît que pour l'action principale (orange), l'état (ok/attention/erreur, toujours avec icône + mot) et les données.

## 2. Grille et mise en page
- Unité 4 px. Espacements utilisés : 4, 8, 12, 16, 20, 24, 32, 48, 64, 96.
- **App** : rail d'espaces 60 px + panneau de pages 240 px (repliable, touche `[`, mémorisé) + contenu fluide + inspecteur latéral 440 px (fiche prospect). Contenu : marges 16 px (mobile), 24 px (≥ 640), 32 px (≥ 1280) ; largeur de lecture max 1240 px pour les pages de réglages et de documentation.
- **Mobile (< 1024 px)** : barre haute 52 px (logo, ⌘K, notifications) + barre d'onglets basse 60 px (5 espaces) ; les pages d'un espace s'ouvrent dans une feuille. Cibles tactiles ≥ 44 px.
- **Landing** : 12 colonnes, gouttière 24 px, conteneur 1200 px ; texte aligné à gauche (jamais centré au-delà de deux lignes).

## 3. Typographie
Une seule famille : **Mona Sans** (SIL OFL 1.1, variable graisse 200–900 et largeur 75–125 %, auto-hébergée via `next/font/local`). La personnalité vient de l'axe de **largeur** : titres élargis (112–125 %), texte courant à 100 %, données à 100 % en chiffres tabulaires.

| Rôle | Taille / interligne | Graisse | Largeur | Approche |
|---|---|---|---|---|
| display (landing) | 44/44 → 84/80 | 640 | 125 % | −0,045 em |
| h1 page landing | 32/36 → 48/52 | 620 | 118 % | −0,035 em |
| h1 app (`t-title`) | 22/28 → 26/32 | 620 | 112 % | −0,025 em |
| h2 (`t-heading-20`) | 18/24 → 20/28 | 600 | 108 % | −0,012 em |
| h3 (`t-heading-16`) | 15/22 → 16/24 | 600 | 104 % | 0 |
| corps | 14/22 (app), 16/26 (landing), 18/28 (chapô) | 420 | 100 % | 0 |
| libellé | 12/16, 13/18, 14/20 | 520 | 100 % | 0 |
| chiffre clé (`t-figure`) | 28/32 → 34/36 | 560 | 112 % | −0,03 em, tabulaire |

Règles : phrases en casse normale (pas de capitales espacées), lignes ≤ 72 caractères, pas de mot isolé mis en couleur dans un titre.

## 4. Couleur
Contrastes vérifiés (WCAG 2.1, calcul relatif) — tous ≥ 4,5:1 pour le texte.

### Clair
| Jeton | Valeur | Usage | Contraste |
|---|---|---|---|
| canvas | #F4F5F7 | fond app, rail, panneau | — |
| surface | #FFFFFF | contenu, cartes | — |
| sunken | #EDEFF2 | champs, pistes de jauge | — |
| line / line-strong | #E3E6EA / #CBD0D8 | filets / bordures de contrôle | — |
| ink | #14161B | texte | 17,9:1 |
| ink-2 | #464C57 | texte secondaire | 7,9:1 sur canvas |
| ink-3 | #69707C | méta, aides | 5,0:1 (4,6 sur canvas) |
| accent | #FF5B1F | action principale, signal agent | encre dessus 5,8:1 |
| accent-text | #B23A0B | texte orange | 6,0:1 |
| info | #2457E6 | liens d'information, série 1 | 5,9:1 |
| ok / warn / bad | #12805C / #A15C00 / #C8261C | états | ≥ 4,7:1 |

### Sombre (choisi, pas inversé)
| Jeton | Valeur | Contraste |
|---|---|---|
| canvas / surface / sunken | #0F1115 / #15171C / #1B1E24 | — |
| line / line-strong | #262A31 / #363B44 | — |
| ink / ink-2 / ink-3 | #EDEFF3 / #AEB4BF / #868D99 | 16,2 / 8,6 / 5,4:1 |
| accent / accent-text | #FF6A33 / #FF8F66 | encre dessus 6,3:1 / 8,0:1 |
| info | #6E92FF | 6,2:1 |
| ok / warn / bad | #3DBE8B / #E6A23C / #F2685E | 7,6 / 8,2 / 5,9:1 |

Le texte posé sur l'orange est toujours à l'encre (#14161B), jamais blanc (2,9:1 seulement).

### Thème
`data-theme="light|dark"` sur `<html>`, rendu par le serveur depuis le cookie `scoutra_theme` (`light`, `dark`, `system`). En `system`, `prefers-color-scheme` décide. Bascule dans le rail, la palette ⌘K et le menu utilisateur.

## 5. Élévation, rayons, filets
- Niveau 0 : canvas. Niveau 1 : surface + filet `line` (aucune ombre). Niveau 2 (menus, popovers, palette) : surface + `--shadow-pop`. Niveau 3 (dialogues, inspecteur) : `--shadow-window`.
- Rayons selon la hiérarchie : 6 px contrôles, 8 px puces et champs, 12 px panneaux, 16 px fenêtres et visuels landing. Pas de rayon unique partout.
- Les panneaux d'une même page se touchent par un filet (grille « en tôle ») plutôt que de flotter comme des cartes séparées.

## 6. Iconographie
Lucide, trait 1,75, 16 px (app) / 20 px (landing). Toujours accompagnée d'un libellé, sauf bouton icône avec `aria-label` + infobulle. Pas d'emoji, pas de drapeaux : codes pays ISO (`CountryCode`).

## 7. Composants (packages/ui)
- **Button** : `primary` (orange, un seul par zone), `ink`, `secondary`, `ghost`, `danger`, `link`. Hauteurs 32 / 36 / 44 (mobile ≥ 40).
- **Badge**, **Status** (icône + mot), **Score** (nombre + jauge), **CountryCode**, **Kbd**, **Avatar**.
- **Panel / PanelHeader / PanelTitle**, **EmptyState** (titre, phrase qui dit quoi faire, action), **Skeleton** (immobile).
- **Meter** (jauge linéaire), **Segmented**, **Tabs** (soulignement), **Dialog**, **Sheet**, **Command** (⌘K), **Tooltip**, **Toaster**.
- App : `PageHeader` (fil d'Ariane, titre, méta, actions, onglets), `AgentLedger` (registre d'agents), `StatStrip` (rangée de chiffres reliés par des filets), `AttentionList`.

## 8. Navigation
Six espaces, chacun avec ses pages (filtrées par les permissions effectives) :
1. **Accueil** — Accueil, Messages, Tâches et agenda.
2. **Prospecter** — Nouvelle recherche, Recherches enregistrées, Playbooks, Signaux, Campagnes.
3. **Base** — Prospects, Leads, Contacts.
4. **Engager** — Pipeline, Séquences, Automatisations.
5. **Piloter** — Analytique, Équipe, Exports.
6. **Organisation** — Intégrations, Conformité, Paramètres, Documentation, Centre d'aide.
Console opérateur (`/operator`) : visible seulement pour le rôle plateforme opérateur en mode SaaS.

## 9. Mouvement
`motion/react`, `MotionConfig reducedMotion="user"`. Uniquement `transform` et `opacity`. Durées : 120 ms (survol), 180 ms (ouverture menu), 240 ms (panneau, inspecteur), ressort doux pour les réordonnancements. Un seul mouvement orchestré par page (landing : le relevé d'agents ; recherche : arrivée des lignes). Pas d'apparition au défilement sur chaque section. Le point « agent au travail » pulse en opacité, jamais en taille.

## 10. Data-viz
Méthode du skill `dataviz`. Une série : accent (orange) ; comparaison : palette catégorielle validée, ordre fixe — 1 bleu #257DE0 (sombre #338CED), 2 orange #F47230 (#E76624), 3 aqua #00B894 (#00A888) ; au-delà : « Autres ». Traits 2 px, barres fines à extrémité arrondie 4 px, grille récessive, un seul axe, info-bulle au survol, tableau équivalent disponible. Le texte reste à l'encre, jamais à la couleur de série. Statuts réservés (ok/attention/erreur) avec icône.

## 11. Ton
Phrases courtes, verbes d'action, vouvoiement en français, « you » direct en anglais. Un bouton dit ce qu'il fait (« Lancer la recherche ») et le toast reprend le même verbe (« Recherche lancée »). Les états vides disent quoi faire ensuite. Les erreurs disent ce qui s'est passé et comment corriger, sans s'excuser. Aucune donnée inventée dans l'app ; la landing marque toute démonstration « Données de démonstration ».

## 12. Accessibilité (AA)
Contrastes ci-dessus ; focus visible 2 px `accent-text` décalé de 2 px ; lien d'évitement ; navigation complète au clavier (G + lettre, ⌘K, `[`, `?`) ; libellés ARIA sur les boutons icônes ; l'état n'est jamais porté par la seule couleur ; `prefers-reduced-motion` respecté ; contenu lisible sans JavaScript sur la landing.

## 13. Anti-clichés (à refuser en revue)
Dégradés violets, lueurs, verre dépoli ; grilles de trois cartes identiques ; capitales espacées au-dessus des titres ; « → » ajouté aux liens ; emojis ; KPI géants avec flèche verte ; ombres grises identiques sous chaque carte ; même rayon sur tout.
