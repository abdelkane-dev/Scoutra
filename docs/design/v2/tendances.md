# Tendances design SaaS B2B — décembre 2026

Recherche faite le 26/12/2026 pour la refonte v2 de Scoutra. Chaque point dit ce qu'on retient et pourquoi.

## Sources consultées
- 925 Studios, *35 SaaS Dashboard Design Examples (2026)* — https://www.925studios.co/blog/saas-dashboard-design-examples-2026
- TheKitBase, *SaaS Dashboard UI Design Trends 2026: 8 patterns from Linear, Vercel and Stripe* — https://thekitbase.app/blog/saas-dashboard-design-trends-2026
- AdminLTE, *10 Best SaaS Dashboard Design Examples (2026)* — https://adminlte.io/blog/saas-dashboard-design-examples/
- Pixelean, *20 SaaS dashboard design examples that actually work (2026)* — https://pixelean.com/blog/20-saas-dashboard-design-examples-that-actually-work-2026/
- Radiant, *20 Best SaaS Dashboard Design Examples 2026* — https://www.heyradiant.com/blog/best-saas-dashboard-design-examples-2026/
- Front End Design Basics, *Linear: redesigning a dense dark UI* (LCH, 3 entrées de thème) — https://frontenddesignbasics.vercel.app/docs/cases/linear-redesign
- Smashing Magazine, *Practical Interface Patterns For AI Transparency (Part 2)*, mai 2026 — https://www.smashingmagazine.com/2026/05/practical-interface-patterns-ai-transparency/
- Fuselab Creative, *Agent UX: designing UI for AI agents in 2026* — https://fuselabcreative.com/ui-design-for-ai-agents/
- Towards AI, *Designing for AI Agents: 8 UX Patterns That Build Trust in 2026* — https://pub.towardsai.net/designing-for-ai-agents-8-ux-patterns-that-build-trust-in-2026-713a0c926933
- SaaSFrame, *SaaS Landing Pages in 2026: Data From 288 Real Products* — https://www.saasframe.io/blog/saas-landing-page-statistics
- Radiant, *12 Best SaaS Landing Page Examples for 2026* — https://www.heyradiant.com/blog/best-saas-landing-page-examples-2026/
- Taqwah, *SaaS Landing Page Design Trends* (démos interactives, chiffres Navattic 2026) — https://taqwah.agency/blog/saas-landing-page-design-trends
- Galeries : https://saaspo.com/ , https://www.saasui.design/application/attio

## Ce que font les produits les plus admirés (Linear, Attio, Vercel, Stripe, Mercury, Raycast, Cursor)
1. **Chrome calme, contenu dense.** Linear a assombri sa barre latérale en mars 2026 « pour que le contenu ressorte ». Bordures et ombres reculent ; la hiérarchie vient de la graisse et de l'espacement ; la couleur est réservée à l'état et au sens.
   → Scoutra : barre latérale en retrait (ton du canevas), un seul accent (orange signal), états en couleur + icône + mot.
2. **Navigation qui s'efface : rail repliable + ⌘K comme route principale.** Commandes groupées par fonction et classées selon la vue courante.
   → Rail d'espaces + panneau de pages repliable (touche `[`), palette ⌘K contextuelle (actions de la page en tête).
3. **Thème généré depuis peu de jetons, en LCH, clair ET sombre conçus ensemble.** Le sombre n'est pas une inversion.
   → Palette sombre choisie marche par marche, validée AA ; bascule persistée (cookie, rendu serveur sans flash).
4. **IA « native », pas un chat posé dessus.** Attio : enregistrements qui se priorisent, résumé + action suivante dans la fiche. Hex/Cursor : la sortie de l'IA est un composant de premier rang.
   → Accueil = « file d'attention » classée ; fiche prospect = pourquoi ce score + prochaine action.
5. **Agents : transparence > spinner.** Smashing (2026) : remplacer l'attente par un journal d'étapes lisible ; Fuselab : séparer le panneau d'activité de la conversation et montrer fait / en cours / bloqué / suivant d'un coup d'œil ; trace d'audit consultable après coup.
   → Recherche : registre d'agents en direct (6 lignes, état, durée, compte), consultable ensuite ; possibilité d'arrêter.
6. **Tableaux de bord par rôle.** 2026 : les modules s'adaptent à la personne (dirigeant, manager, commercial, facturation) au lieu d'un écran unique.
   → 6 accueils distincts (owner, admin, manager, member, viewer, billing) calculés sur les permissions effectives.
7. **Le retour des bons tableaux.** Attio/Stripe investissent dans la densité, l'édition en ligne, le clavier ; moins de « grilles de KPI à icône colorée ».
   → Base de prospects : tableau dense, sélection clavier, inspecteur latéral.

## Landing pages (SaaSFrame, 288 produits)
- Titre médian de 6 mots + sous-titre ; 53 % montrent l'interface au-dessus de la ligne de flottaison ; 52 % un seul bouton.
- Démo interactive dans le héros : +50 % sur un an (Navattic 2026). Les animations lourdes et la 3D WebGL nuisent à la conversion.
  → Héros : titre court en Mona Sans élargie + vraie démonstration de l'expérience (saisie en langage naturel → agents → prospects), marquée « Données de démonstration ». Un seul bouton principal.

## Ce qu'on refuse (clichés repérés)
- Dégradés violets/bleus « IA », lueurs, verre dépoli décoratif.
- Grilles de 3 cartes identiques avec icône colorée, KPI géants à flèche verte.
- Étiquettes en capitales espacées au-dessus de chaque titre, « → » ajouté à chaque lien.
- Emojis, drapeaux emoji (codes pays ISO à la place).
