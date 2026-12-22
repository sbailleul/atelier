# Identité visuelle de chara

Décision de l'utilisateur : chara est une étoile du Bouvier. L'idée est de mettre en avant le **parcours de dépendance**, tel un chien qui piste. Le design mêle deux univers :

- **l'espace** : les constellations racontent les graphes de dépendance (une étoile = un nœud, un trait fin = un lien) ;
- **la montagne** : les pistes de randonnée racontent les parcours (un tracé, du balisage, des étapes).

Couleurs principales, décidées : **bleu nuit / noir** (l'espace), **blanc** (les montagnes enneigées), **blanc-jaune scintillant** (les étoiles).

Ce document décline cette identité. Il complète les passations [analyse](8-analyse-depot.md), [recherche](9-recherche.md), [partage](10-partage.md) et [limitations](49-limitations.md), dont les comportements, textes et statuts restent inchangés : **seul l'habillage change**. Aucune fonctionnalité n'est ajoutée.

Livrable : Markdown et SVG, sans fichier Figma (voir « Non vérifié »). Le thème **sombre est le thème par défaut**.

Fichiers de marque, dans ce dossier :

| Fichier | Usage |
|---|---|
| [chara-marque-sombre.svg](chara-marque-sombre.svg) | marque carrée sur fond nuit |
| [chara-marque-claire.svg](chara-marque-claire.svg) | marque carrée sur fond clair |
| [chara-logo-sombre.svg](chara-logo-sombre.svg) | marque + mot, fond nuit |
| [chara-logo-clair.svg](chara-logo-clair.svg) | marque + mot, fond clair |
| [chara-favicon.svg](chara-favicon.svg) | petit format (16 à 32 px), simplifié |

## 1. Palette

Valeurs en hex (référence pour Figma et pour le code) et en oklch (Tailwind v4). Le calcul des contrastes figure au § 1.4.

### 1.1 Les trois familles

| Famille | Rôle | Jeton brut | Hex | oklch |
|---|---|---|---|---|
| **Nuit** (espace) | fonds et encre | `night-950` | `#070b18` | `oklch(15.3% 0.029 269)` |
| | | `night-900` | `#0d1429` | `oklch(19.7% 0.044 268)` |
| | | `night-800` | `#141d38` | `oklch(23.8% 0.054 268)` |
| | | `night-700` | `#243055` | `oklch(31.8% 0.068 269)` |
| | | `night-500` | `#7385b3` | `oklch(62.0% 0.073 268)` |
| | | `night-400` | `#7d8fbf` | `oklch(65.4% 0.075 268)` |
| | | `night-300` | `#a7b4d4` | `oklch(77.1% 0.048 268)` |
| | | `night-100` | `#eef2fb` | `oklch(96.1% 0.013 267)` |
| **Neige** (montagnes) | crêtes, texte sur nuit | `snow-50` | `#f5f8ff` | `oklch(97.9% 0.010 267)` |
| **Étoile** (blanc-jaune) | point d'entrée, action principale, focus | `star-200` | `#fff4c4` | `oklch(96.4% 0.063 97)` |
| | | `star-300` | `#ffe99a` | `oklch(93.4% 0.101 94)` |
| | | `star-700` (sur fond clair) | `#8a5c00` | `oklch(51.2% 0.108 75)` |

Version claire des nuits (encre sur neige) : `ink-950 #0a1128` `oklch(18.6% 0.048 269)`, `ink-800 #1b2a5e` `oklch(30.5% 0.095 268)`, `ink-900 #12204d` `oklch(26.1% 0.085 267)`, `ink-600 #4a5679` `oklch(45.8% 0.059 269)`, `ink-500 #66749b` `oklch(56.3% 0.063 269)`, `snow-100 #f5f8fd` `oklch(97.8% 0.007 261)`, `snow-200 #e8eef8` `oklch(94.7% 0.015 261)`, `snow-300 #d5deee` `oklch(89.9% 0.024 262)`.

L'étoile du thème sombre (`star-300`) est un blanc chaud à peine jaune : elle reste lisible comme « blanc-jaune » et ne se confond pas avec l'orange d'avertissement (voir § 1.3).

### 1.2 Jetons sémantiques

Les noms existants de `frontend/src/styles.css` sont **conservés** pour que la reprise ne casse rien ; les nouveaux sont ajoutés.

| Jeton | Sombre (défaut) | Clair |
|---|---|---|
| `--color-background` | `#070b18` | `#f5f8fd` |
| `--color-foreground` | `#eef2fb` | `#0a1128` |
| `--color-card` | `#0d1429` | `#ffffff` |
| `--color-muted` | `#141d38` | `#e8eef8` |
| `--color-muted-foreground` | `#a7b4d4` | `#4a5679` |
| `--color-border` (décoratif) | `#243055` | `#d5deee` |
| `--color-input` (bord d'un contrôle, contour d'un nœud) | `#7385b3` | `#66749b` |
| `--color-primary` (action) | `#ffe99a` | `#1b2a5e` |
| `--color-primary-hover` | `#fff4c4` | `#12204d` |
| `--color-primary-foreground` | `#070b18` | `#ffffff` |
| `--color-ring` (focus) | `#ffe99a` | `#1b2a5e` |
| **`--color-star`** (étoile, point d'entrée) | `#ffe99a` | `#8a5c00` |
| **`--color-snow`** (crête, trait de la marque) | `#f5f8ff` | `#1b2a5e` |
| **`--color-edge`** (lien du graphe, trait fin) | `#7d8fbf` | `#66749b` |
| `--color-destructive` (erreur) | `#ff8f8f` | `#b3202a` |
| `--color-destructive-subtle` | `#3a1518` | `#fdeaeb` |
| `--color-warning` (avertissement, non analysé) | `#ffb36b` | `#8a4300` |
| `--color-warning-subtle` | `#33210c` | `#fdf0e2` |
| **`--color-success`** | `#6ee7a8` | `#0f6b3f` |
| **`--color-success-subtle`** | `#0e2a1f` | `#e3f5ec` |
| **`--color-limit`** (limitation, quota, borne) | `#c8b6ff` | `#5b3fb5` |
| **`--color-limit-subtle`** | `#221b45` | `#f0ebfc` |

oklch des états : sombre `success oklch(84.2% 0.142 158)`, `warning oklch(82.5% 0.125 63)`, `error oklch(77.0% 0.136 21)`, `limit oklch(81.7% 0.103 295)` ; clair `success oklch(46.6% 0.108 156)`, `warning oklch(46.5% 0.117 54)`, `error oklch(49.8% 0.181 24)`, `limit oklch(46.8% 0.177 289)`. Fonds atténués sombres : `success-subtle oklch(25.9% 0.040 165)`, `warning-subtle oklch(26.5% 0.043 68)`, `destructive-subtle oklch(25.4% 0.059 17)`, `limit-subtle oklch(25.6% 0.076 287)`.

Décoratifs, jamais porteurs d'information : `--color-star-glow` (`star-300` à 35 % d'opacité) et le champ d'étoiles du fond (§ 2.6).

### 1.3 États, jamais par la couleur seule

| État | Jeton | Forme / icône | Texte | Où |
|---|---|---|---|---|
| Succès | `success` | rond avec coche | « copié », « analyse terminée » | partage, fin d'analyse |
| Avertissement | `warning` | triangle « ! » | texte de l'avertissement | `Alert` d'avertissement |
| Erreur | `destructive` | rond avec croix | titre et message | `Alert` d'erreur, pages d'erreur |
| Limitation / quota / borne | `limit` | sablier (quota) ou rond « … » (omis) | « Quota GitHub atteint », « Dépendances omises » | avertissement « Résultat partiel », rond des dépendances omises |
| Nœud non analysé | `warning` | contour **tireté** + triangle « ! » | « Non analysé : {cause} » | graphe, liste, détail |
| Image de conteneur | `input` (neutre) | contour pointillé, aucune marque | « Contenu non analysé : image de conteneur » | graphe, liste |
| Point d'entrée | `star` | contour **épais** (3 px) + grande étoile | « point d'entrée » dans le nom accessible | graphe |

Les formes et les textes sont ceux de l'[issue #49](49-limitations.md) : seules les couleurs changent. La seule modification est la teinte du rond « … » (de `warning` à `limit`), sans effet sur sa forme ni sur son texte.

Proximité de teinte : `star` (jaune pâle, 94°) et `warning` (orange, 63°) sont voisins. Un point d'entrée non analysé les combine : il se lit par son épaisseur de 3 px, son tireté et le triangle, jamais par la teinte (proximité acceptée, voir « Décisions de l'utilisateur »).

### 1.4 Contrastes WCAG 2.2 AA

Calculés avec la formule WCAG de la luminance relative (sRGB linéarisé, `0,2126 R + 0,7152 G + 0,0722 B`, ratio `(L1 + 0,05) / (L2 + 0,05)`), par un script exécuté sur les valeurs ci-dessus, non mesurés dans un navigateur. Seuils : 4,5:1 le texte, 3:1 les éléments non textuels (contour de contrôle, forme, lien du graphe, focus).

**Thème sombre**

| Usage | Premier plan / fond | Ratio | Seuil | |
|---|---|---|---|---|
| Texte | `foreground` / `background` | 17,50 | 4,5 | OK |
| Texte sur carte | `foreground` / `card` | 16,30 | 4,5 | OK |
| Texte secondaire | `muted-foreground` / `background` | 9,46 | 4,5 | OK |
| Texte secondaire sur carte | `muted-foreground` / `card` | 8,81 | 4,5 | OK |
| Texte secondaire sur `muted` | `muted-foreground` / `muted` | 8,02 | 4,5 | OK |
| Lien, texte d'action | `primary` / `background` | 16,24 | 4,5 | OK |
| Bouton principal | `primary-foreground` / `primary` | 16,24 | 4,5 | OK |
| Bouton principal, survol | `primary-foreground` / `primary-hover` | 17,75 | 4,5 | OK |
| Crête, texte neige | `snow` / `background` | 18,46 | 4,5 | OK |
| Bord d'un champ ou d'un nœud | `input` / `background` | 5,36 | 3 | OK |
| Bord d'un champ sur carte | `input` / `card` | 4,99 | 3 | OK |
| Lien du graphe | `edge` / `background` | 6,12 | 3 | OK |
| Lien du graphe estompé | `input` à 85 % sur `background` | 4,17 | 3 | OK |
| Focus et point d'entrée | `ring`, `star` / `background` | 16,24 | 3 | OK |
| Succès | `success` / `background` | 12,76 | 4,5 | OK |
| Succès sur fond atténué | `success` / `success-subtle` | 9,97 | 4,5 | OK |
| Avertissement, non analysé | `warning` / `background` | 11,13 | 4,5 | OK |
| Avertissement sur fond atténué | `warning` / `warning-subtle` | 8,74 | 4,5 | OK |
| Erreur | `destructive` / `background` | 8,95 | 4,5 | OK |
| Erreur sur fond atténué | `destructive` / `destructive-subtle` | 7,37 | 4,5 | OK |
| Limitation | `limit` / `background` | 10,83 | 4,5 | OK |
| Limitation sur fond atténué | `limit` / `limit-subtle` | 8,84 | 4,5 | OK |
| Texte courant sur fond d'avertissement | `foreground` / `warning-subtle` | 13,74 | 4,5 | OK |
| Texte courant sur fond d'erreur | `foreground` / `destructive-subtle` | 14,40 | 4,5 | OK |
| Texte courant sur fond de limitation | `foreground` / `limit-subtle` | 14,29 | 4,5 | OK |
| Texte courant sur fond de succès | `foreground` / `success-subtle` | 13,67 | 4,5 | OK |
| Signe dans la marque (« ! », « … ») | `background` / `warning` | 11,13 | 3 | OK |

**Thème clair**

| Usage | Premier plan / fond | Ratio | Seuil | |
|---|---|---|---|---|
| Texte | `foreground` / `background` | 17,56 | 4,5 | OK |
| Texte sur carte | `foreground` / `card` | 18,69 | 4,5 | OK |
| Texte secondaire | `muted-foreground` / `background` | 6,81 | 4,5 | OK |
| Texte secondaire sur `muted` | `muted-foreground` / `muted` | 6,22 | 4,5 | OK |
| Action, focus | `primary` / `background` | 12,82 | 4,5 | OK |
| Bouton principal | `primary-foreground` / `primary` | 13,64 | 4,5 | OK |
| Bouton principal, survol | `primary-foreground` / `primary-hover` | 15,68 | 4,5 | OK |
| Bord d'un champ ou d'un nœud | `input` / `background` | 4,35 | 3 | OK |
| Bord d'un champ sur carte | `input` / `card` | 4,63 | 3 | OK |
| Lien du graphe | `edge` / `background` | 4,35 | 3 | OK |
| Lien du graphe estompé | `input` à 85 % sur `background` | 3,32 | 3 | OK |
| Étoile et point d'entrée | `star` / `background` | 5,46 | 3 (forme), 4,5 (texte) | OK |
| Étoile sur carte | `star` / `card` | 5,81 | 3 | OK |
| Succès | `success` / `background` | 6,17 | 4,5 | OK |
| Succès sur fond atténué | `success` / `success-subtle` | 5,80 | 4,5 | OK |
| Avertissement, non analysé | `warning` / `background` | 6,84 | 4,5 | OK |
| Avertissement sur fond atténué | `warning` / `warning-subtle` | 6,50 | 4,5 | OK |
| Erreur | `destructive` / `background` | 6,25 | 4,5 | OK |
| Erreur sur fond atténué | `destructive` / `destructive-subtle` | 5,75 | 4,5 | OK |
| Limitation | `limit` / `background` | 6,99 | 4,5 | OK |
| Limitation sur fond atténué | `limit` / `limit-subtle` | 6,37 | 4,5 | OK |
| Texte courant sur fond d'avertissement | `foreground` / `warning-subtle` | 16,68 | 4,5 | OK |
| Texte courant sur fond d'erreur | `foreground` / `destructive-subtle` | 16,15 | 4,5 | OK |
| Signe dans la marque | `background` / `warning` | 6,84 | 3 | OK |

Hors seuil, à dessein : `--color-border` (1,52:1 en sombre) est **décoratif** (séparateur de carte). Le bord d'un contrôle ou d'un nœud utilise toujours `input`. Les ratios du graphe atténué (liens estompés, § 2.1) restent à 3:1 au moins, comme dans [#49](49-limitations.md).

## 2. Principes visuels

### 2.1 Constellation : le graphe

- **Une étoile = un nœud.** Chaque nœud porte une petite étoile à quatre branches (10 px, `--color-star`) devant son nom. Elle est décorative (`aria-hidden`) : le nom accessible et le statut restent ceux de [#49](49-limitations.md).
- **Le point d'entrée est l'étoile la plus brillante** : étoile de 18 px, halo `--color-star-glow` (rayon 12 px, décoratif), contour plein de 3 px en `--color-star`. L'épaisseur du contour reste le signal fiable, le halo n'ajoute que de l'ambiance.
- **Les liens sont des traits fins** : 1,25 px en `--color-edge`, trait plein pour « appelle » et tireté pour « utilise » (sémantique inchangée). Pas de courbe décorative : les courbes de la bibliothèque restent.
- **Le fond est le ciel** : `--color-background`, avec un champ d'étoiles très discret (§ 2.6) hors des zones de texte et sous les nœuds.
- Un nœud reste une **carte lisible** (nom en 14 px minimum, statut écrit) : l'étoile ne remplace jamais le texte.
- **Zoom réduit** (sous 0,6, comportement de [#49](49-limitations.md)) : le nom, le contour et la marque restent ; l'étoile du nœud passe à 14 px pour que le graphe se lise comme un ciel de points reliés ; le point d'entrée garde son halo et son contour de 3 px. À 0,4 de zoom, le triangle « ! » (agrandi 1,6 fois) reste le signe de reconnaissance d'un nœud non analysé, le tireté étant trop fin.
- Nœud ou lien mis en évidence : les liens touchés passent en `--color-primary` (jaune étoile en sombre), 3 px ; les autres s'estompent (`--color-input` mélangé à 85 % avec `--color-background`) mais gardent 3:1. À 78 %, le thème clair tombait à 2,95:1, sous le seuil : la valeur retenue est 85 % (4,17:1 en sombre, 3,32:1 en clair).

### 2.2 Piste : le chemin suivi

La piste est un **traitement visuel** des éléments qui existent déjà (liens de la sélection, liste groupée par workflow, détail « Appelé par » / « Appelle »). Aucune fonction « chemin complet » n'est ajoutée.

- **Tracé** : le lien mis en évidence est la piste. Trait de 3 px en `--color-primary`, tête de flèche pleine, comme aujourd'hui. Le tracé n'est jamais animé (pas de pointillé qui défile).
- **Balisage** : dans la liste, chaque niveau de dépendance est précédé d'une **balise** : un petit rond (8 px, `--color-edge`) relié au suivant par un trait vertical de 2 px, tel un jalonnement. Le rond de l'élément sélectionné devient une étoile `--color-star`. Le trait vertical remplace la seule indentation et la renforce.
- **Étapes** : la profondeur est écrite aussi en texte (« Appelle », « Appelé par »), jamais par la seule position ou la couleur.
- **Crête** : un filet en ligne brisée (silhouette de montagne, 24 px de haut, `--color-snow` à 8 % d'opacité, décoratif, `aria-hidden`) peut séparer l'en-tête du contenu et ornementer l'accueil. Jamais derrière du texte.

### 2.3 Typographie

- Pile **système** par défaut, sans dépendance : `ui-sans-serif, system-ui, "Segoe UI", Roboto, sans-serif` ; références et noms de dépôt en `ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`. Inter a été écartée (voir « Décisions de l'utilisateur »).
- Échelle mobile d'abord (rem, base 16 px) : texte 16 px, secondaire et nœuds 14 px (jamais moins), petit libellé 12 px réservé aux marques, titre de page 28 px (24 px sur 320 px), titre de section 20 px. Interligne 1,5 pour le texte, 1,25 pour les titres.
- Graisses : 400 (texte), 600 (titres, statuts). Le mot « chara » s'écrit toujours en minuscules.
- Zoom et agrandissement du texte : tout en rem, mise en page sans défilement horizontal jusqu'à 320 px et 200 % de texte.

### 2.4 Espacements et formes

- Grille de **4 px** ; paliers 4, 8, 12, 16, 24, 32, 48. Tailwind v4 garde `--spacing: 0.25rem`, aucun jeton à ajouter.
- Cibles tactiles de **44 × 44 px** au minimum pour les actions principales (au-dessus des 24 px de WCAG 2.5.8) ; jamais sous 24 px, même dans le graphe.
- Rayons : `--radius-md` 8 px (champs, boutons), `--radius-lg` 12 px (cartes), `--radius-full` pour les pastilles et étoiles rondes.
- Focus visible : contour de 2 px en `--color-ring`, décalé de 2 px (déjà en place), 16:1 en sombre.
- Ombres : aucune ombre portée ; la profondeur vient du fond `card` et du halo d'étoile.

### 2.5 Mouvement

- **Aucune animation n'est essentielle.** Aucune information ne passe par le mouvement.
- **Scintillement discret** : l'opacité de l'étoile oscille de 1 à 0,7 et son halo de 0,35 à 0,6 sur 2,4 s, uniquement sur le point d'entrée, la marque de l'en-tête et l'état de chargement. **Deux itérations seulement, puis repos** : l'animation ne dure donc pas plus de 5 s (WCAG 2.2.2), et se rejoue au survol ou au focus. Pas de clignotement : jamais plus d'un cycle par seconde et pas de variation brutale (WCAG 2.3.1).
- Transitions de survol et de focus : 150 ms, `ease-out`.
- Pas de parallaxe, pas de déplacement du graphe animé, pas d'animation sur chaque nœud (coût et bruit).
- **`prefers-reduced-motion: reduce`** : scintillement et transitions supprimés (étoile fixe à pleine opacité, halo à 0,35). Les indicateurs de chargement restent un texte visible (« Analyse en cours… »), annoncé comme aujourd'hui.

### 2.6 Densité et lisibilité à zoom réduit

- Densité : un nœud tient en deux lignes (nom, statut) ; les autres faits sont dans le détail, comme dans [#49](49-limitations.md).
- À zoom réduit, seul le nom reste, plus l'étoile (14 px), le contour et la marque d'état. Aucun halo ne chevauche un autre nœud : rayon limité à l'espacement entre nœuds (16 px).
- Champ d'étoiles de fond : au plus 40 points de 1 à 2 px, en `--color-night-500` à 25 % d'opacité, en dégradés radiaux CSS (aucune image), hors des cartes. Sous `prefers-contrast: more`, il est supprimé.
- Le texte ne repose jamais sur un fond étoilé ; il est sur `background`, `card` ou `muted` (ratios du § 1.4).
- `forced-colors: active` : contours et marques gardent leurs formes (le style tireté, l'épaisseur et le triangle portent l'information) ; les couleurs passent en `CanvasText` et `Highlight`.

## 3. Marque

**Proposition** : une **étoile qui guide une piste jusqu'à la crête**. Une ligne de crête enneigée (blanc), une étoile à quatre branches au-dessus du sommet (blanc-jaune), un tracé pointillé qui monte jusqu'au sommet (la piste), et deux points reliés à l'étoile (la constellation). Le mot « chara » s'écrit en minuscules, graisse 600.

| | |
|---|---|
| Marque, fond sombre | [chara-marque-sombre.svg](chara-marque-sombre.svg) |
| Marque, fond clair | [chara-marque-claire.svg](chara-marque-claire.svg) |
| Logo, fond sombre | [chara-logo-sombre.svg](chara-logo-sombre.svg) |
| Logo, fond clair | [chara-logo-clair.svg](chara-logo-clair.svg) |
| Favicon | [chara-favicon.svg](chara-favicon.svg) |

Règles d'usage :

- **Fond sombre** : crête `snow-50`, étoile et piste `star-300`. **Fond clair** : crête `ink-800`, étoile et piste `star-700`. Contrastes : § 1.4 (au moins 5,4:1 pour la forme).
- **Petit format** (16 à 32 px, favicon, onglet) : version simplifiée, sans constellation ni piste, crête de 5 unités et grande étoile (au moins 8 px de large à 16 px). Elle reste sur une tuile nuit arrondie, lisible dans un onglet clair comme sombre. Le dev front fournit un `favicon.ico` et un `apple-touch-icon` de 180 px dérivés du SVG.
- Zone de protection : la moitié de la hauteur de l'étoile autour de la marque. Taille minimale de la marque seule : 16 px ; du logo : 96 px de large.
- Dans l'en-tête, la marque (28 px) a un `alt` vide si le mot « chara » est visible à côté ; seule, elle porte `alt="chara"`.
- Le mot du logo SVG est du **texte provisoire** (Inter, repli système). Le logo final doit être vectorisé avec la police retenue.
- Interdits : étirer, tourner, colorer autrement, ajouter une ombre, placer sur un fond intermédiaire (ni nuit ni neige).

## 4. Application à l'existant

Rien ne change côté comportement, textes ni accessibilité nominale. Découpage en petites PRs pour `dev-front`, dans cet ordre (chaque PR est livrable seule ; les tests UI existants doivent rester verts, seules des assertions sur des classes ou couleurs peuvent bouger).

| PR | Contenu | Fichiers concernés | Critères |
|---|---|---|---|
| **1. Jetons** | remplacer les valeurs de `@theme` par celles du § 1.2 ; ajouter `star`, `snow`, `edge`, `success*`, `limit*`, `radius-full`, `animate-twinkle` ; thème **sombre par défaut**, clair via `prefers-color-scheme: light` | `frontend/src/styles.css` | aucun composant modifié ; contrastes du § 1.4 ; `color-scheme: dark light` |
| **2. Marque** | marque et mot dans `site-header`, favicon SVG + ICO + `apple-touch-icon`, `theme-color`, titre de page | `site-header.tsx`, `routes/__root.tsx`, `public/` | marque de 28 px, `alt` vide quand le mot est visible, favicon lisible à 16 px |
| **3. Composants de base** | boutons, champs, `Alert` (succès, avertissement, erreur, limitation), focus, cibles de 44 px ; icônes d'état en SVG `aria-hidden` | `components/ui.tsx`, `repository-form.tsx`, `view-tabs.tsx`, `node-search.tsx`, `site-footer.tsx` | chaque état a texte + forme ; focus visible 3:1 |
| **4. Graphe** | étoile de nœud, point d'entrée à halo, liens fins `edge`, piste surlignée, légende, zoom réduit | `graph/node-card.tsx`, `graph/flow/dependency-node.tsx`, `dependency-edge.tsx`, `graph-canvas.tsx`, `node-badge.tsx`, `graph-panel.tsx`, `styles.css` | contours et marques de #49 inchangés ; test 0,4 et 0,59 en sombre et clair |
| **5. Liste** | balises et trait vertical de la piste, étoile de la sélection, statuts en `warning` / `limit` avec leurs formes | `dependency-list.tsx`, `node-status.tsx`, `node-detail.tsx` | aucune indentation seule ; `aria-describedby` conservé |
| **6. Erreurs, attente, partage** | pages d'erreur et d'attente (étoile fixe ou scintillante, crête décorative), lien de partage et confirmation « copié » en `success` | `failure-page.tsx`, `not-found-page.tsx`, `crash-page.tsx`, `pending-page.tsx`, `snapshot-*-page.tsx`, `share-link.tsx`, `snapshot-actions.tsx`, `home-page.tsx` | textes inchangés ; focus sur le titre inchangé |
| **7. Mouvement** | scintillement de § 2.5 avec `motion-safe`, deux itérations, rejouable au survol | `styles.css`, composants concernés | `prefers-reduced-motion` testé ; aucune animation essentielle |

Ordre conseillé : 1, 2, 3 (socle), puis 4 et 5 en parallèle, puis 6, 7.

### Jetons Tailwind v4 proposés (`@theme`)

À reprendre tels quels (noms et valeurs ; le code n'est pas modifié ici). Les variables Figma, si l'on ouvre un fichier, portent les mêmes noms.

```css
@theme {
  /* Thème sombre : valeurs par défaut */
  --color-background: #070b18;
  --color-foreground: #eef2fb;
  --color-card: #0d1429;
  --color-muted: #141d38;
  --color-muted-foreground: #a7b4d4;
  --color-border: #243055; /* décoratif */
  --color-input: #7385b3;
  --color-primary: #ffe99a;
  --color-primary-hover: #fff4c4;
  --color-primary-foreground: #070b18;
  --color-ring: #ffe99a;
  --color-star: #ffe99a;
  --color-star-glow: oklch(93.4% 0.101 94 / 0.35); /* décoratif */
  --color-snow: #f5f8ff;
  --color-edge: #7d8fbf;
  --color-destructive: #ff8f8f;
  --color-destructive-subtle: #3a1518;
  --color-warning: #ffb36b;
  --color-warning-subtle: #33210c;
  --color-success: #6ee7a8;
  --color-success-subtle: #0e2a1f;
  --color-limit: #c8b6ff;
  --color-limit-subtle: #221b45;

  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-full: 9999px;

  --font-sans: ui-sans-serif, system-ui, "Segoe UI", Roboto, sans-serif;
  --font-mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;

  --animate-twinkle: twinkle 2.4s ease-in-out 2;
  @keyframes twinkle {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.7; }
  }
}

@layer base {
  :root { color-scheme: dark light; }

  @media (prefers-color-scheme: light) {
    :root {
      --color-background: #f5f8fd;
      --color-foreground: #0a1128;
      --color-card: #ffffff;
      --color-muted: #e8eef8;
      --color-muted-foreground: #4a5679;
      --color-border: #d5deee;
      --color-input: #66749b;
      --color-primary: #1b2a5e;
      --color-primary-hover: #12204d;
      --color-primary-foreground: #ffffff;
      --color-ring: #1b2a5e;
      --color-star: #8a5c00;
      --color-snow: #1b2a5e;
      --color-edge: #66749b;
      --color-destructive: #b3202a;
      --color-destructive-subtle: #fdeaeb;
      --color-warning: #8a4300;
      --color-warning-subtle: #fdf0e2;
      --color-success: #0f6b3f;
      --color-success-subtle: #e3f5ec;
      --color-limit: #5b3fb5;
      --color-limit-subtle: #f0ebfc;
    }
  }
}
```

Utilisation du scintillement : `motion-safe:animate-twinkle`, jamais sans le préfixe.

## 5. Scénarios à couvrir par les tests UI

1. Pas de couleur seule : chaque état (succès, avertissement, erreur, limitation, non analysé) garde son texte et sa forme (`aria-hidden` sur l'icône, texte dans le nom accessible).
2. Thèmes sombre (sans préférence) et clair (`prefers-color-scheme: light`) : mêmes composants, aucun texte sous 4,5:1.
3. Point d'entrée : contour de 3 px et grande étoile ; point d'entrée non analysé : tireté de 3 px et triangle.
4. Zoom 0,4 et 0,59 : étoile, contour et marque visibles.
5. `prefers-reduced-motion: reduce` : aucune animation ni transition ; sans la préférence, l'animation s'arrête après deux itérations.
6. 320 px, texte à 200 % : pas de défilement horizontal, cibles tactiles de 44 px.
7. Favicon et marque : présents, `alt` correct (vide si le mot est visible).
8. `forced-colors: active` : formes et textes d'état toujours distincts.

## Non vérifié

- **Aucun fichier Figma** n'a été créé : livraison en Markdown et SVG. Les SVG sont relus à la main, pas dans plusieurs navigateurs ni à 16 px réels.
- Contrastes calculés, non mesurés dans un navigateur ; aucun test avec des utilisateurs ni un lecteur d'écran.
- Texte provisoire du logo ; tailles réelles de la police non éprouvées.
- Le scintillement et le champ d'étoiles sont décrits, pas prototypés ; l'effet sur les performances du graphe (nombreux nœuds) est à mesurer en PR 4 et 7.
- `star-glow` et le champ d'étoiles ne sont pas contrôlés en contraste : ils sont décoratifs et ne portent aucune information.

## Décisions de l'utilisateur

Le 2026-12-21, l'utilisateur a accepté toutes les propositions par défaut de ce document. Il n'a rien décidé d'autre.

1. **Logo** : la proposition est retenue (crête, étoile à quatre branches, piste pointillée, deux points de constellation). Le Bouvier et la silhouette de chien ne sont pas retenus.
2. **Mascotte** : aucune.
3. **Police** : pile système ; Inter n'est pas retenue (aucune dépendance, aucune veille à faire).
4. **Thème** : sombre par défaut, clair selon `prefers-color-scheme`, sans interrupteur manuel.
5. **Action principale** : jaune étoile en sombre, bleu nuit en clair.
6. **Teinte « limitation »** : violet clair, distinct de l'avertissement (orange).
7. **Proximité jaune étoile / orange d'avertissement** : acceptée, la forme et le texte portent l'information.
8. **Figma** : aucun fichier ; ce document et les SVG font foi.
9. **Nom** : « chara », repris dans la section « Nom et identité » de [docs/product/cadrage.md](../product/cadrage.md).

Reste non décidé : le logo final vectorisé (le mot du logo SVG est provisoire) et le contrôle à l'œil sur écran de la proximité jaune/orange (voir « Non vérifié »).
