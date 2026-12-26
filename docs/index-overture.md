# Index de lieux Overture Maps

## Source et licences

Thème `places` d'Overture Maps (https://docs.overturemaps.org/guides/places/). Vérifié sur la version
`2026-12-16.0` (Sénégal et Côte d'Ivoire) : les lignes portent leurs licences dans `sources[].license` :

| Jeu de données | Licence |
| --- | --- |
| Meta, Microsoft, Overture, Uberall, PinMeTo, DAC | CDLA-Permissive-2.0 |
| Foursquare | Apache-2.0 |
| AllThePlaces | CC0-1.0 |

Aucune ligne du thème `places` n'est sous ODbL (ODbL concerne d'autres thèmes, issus
d'OpenStreetMap, non importés). La redistribution est permise avec attribution ; la licence est
conservée ligne par ligne (`index_places.licenses`) et renvoyée avec chaque fiche. Avant d'importer
un autre thème, revérifier sa licence.

## Données personnelles

Une fiche peut désigner un entrepreneur individuel (email personnel publié). Règles appliquées :
garde-fou juridique par pays, oppositions de chaque organisation appliquées en sortie, et retrait
définitif de l'index sur demande :

```sh
pnpm index:import --exclude contact@exemple.sn --exclude exemple.sn
```

## Import (un pays à la fois, rôle propriétaire de la base)

1. Télécharger (outil officiel, `pip install overturemaps`) :

```sh
# Boîte englobante du Sénégal ; l'importeur filtre ensuite sur le pays.
overturemaps download --bbox=-17.6,12.2,-11.3,16.75 -f geojsonseq --type=place \
  -r 2026-12-16.0 -o sn.geojsonseq
```

2. Importer (`DATABASE_MIGRATOR_URL`) :

```sh
pnpm index:import --file sn.geojsonseq --country SN --release 2026-12-16.0
# image de production : node dist/index-import.js --file … --country … --release …
```

Options : `--min-confidence 0.3` (défaut), `--no-prune` (import partiel : ne retire pas les lignes
des versions précédentes), `--sample` (échantillon synthétique, signalé à l'écran).
Boîtes utiles : CI `-8.7,4.2,-2.4,10.8` · ML `-12.3,10.1,4.3,25.0` · FR `-5.2,41.3,9.6,51.1`.
Overture publie une version par mois : relancer l'import avec la nouvelle version.

## Mesures (26/12/2026, Postgres 16 local)

| Pays | Lieux lus | Importés (confiance ≥ 0,3) | Avec email | Avec téléphone | Avec site | Durée d'import |
| --- | --- | --- | --- | --- | --- | --- |
| Sénégal | 13 376 | 11 207 | 6 946 (62 %) | 9 472 (85 %) | 4 788 (43 %) | 2 s |
| Côte d'Ivoire | 26 606 | 20 178 | 10 987 (54 %) | 15 139 (75 %) | 6 319 (31 %) | 3 s |

Requêtes (31 385 lignes) : moins de 15 ms (métier, ville, nom). La qualité des coordonnées n'est pas
mesurée : contrôler un échantillon par ville avant toute communication.
