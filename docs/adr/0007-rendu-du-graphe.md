# 0007 — Rendu et mise en page du graphe

Statut : accepté. Option A le 2026-12-06 ; le 2026-12-08, après l'essai, l'utilisateur remplace `@dagrejs/dagre` par `elkjs` (option B) et valide les décisions de « Décisions après essai ».

## Contexte
L'issue #9 affiche le graphe (jusqu'à 300 nœuds et 1 000 liens, ADR 0005) comme vue par défaut, mobile compris, avec une liste équivalente. Le contrat ne porte aucune position : la mise en page se fait dans le navigateur. La maquette (`docs/design/8-analyse-depot.md`) demande :
- des nœuds qui sont de vrais `<button>` avec un `aria-label` complet, des liens décoratifs ;
- un seul arrêt de Tab dans le graphe (focus itinérant), puis flèches : enfant, parent, frère, Début, Fin ; Entrée ou Espace sélectionne, Échap désélectionne ;
- zoom +, zoom −, ajuster, et déplacement par boutons (WCAG 2.5.7) ;
- l'ordre du DOM identique à celui de la liste (ADR 0003 : parcours en largeur) ;
- le rendu serveur de TanStack Start ne doit pas casser ; les cycles sont des liens normaux.

**Exigence ajoutée.** La V1 reste en lecture seule, mais après elle l'utilisateur pourra modifier la disposition, annoter un nœud (nom, note, couleur, étiquette), ajouter ou retirer des nœuds et des liens, et corriger les données d'un nœud analysé, le tout conservé dans le lien partagé. La première version de cet ADR (rendu maison, graphe en lecture seule) est donc révisée : la bibliothèque choisie doit porter l'édition sans réécriture.

Versions et dates relevées le 2026-12-06 (voir `docs/veille/2026-12.md`).

## Options

| | A. `@xyflow/react` 13.0.3 + `@dagrejs/dagre` 3.1.4 | B. `@xyflow/react` + `elkjs` 0.12.2 | C. DOM et SVG maison + `@dagrejs/dagre` 3.1.4 |
|---|---|---|---|
| Licence directe | MIT | MIT et EPL-2.0 (GPL ≥ 3 en licence secondaire) | MIT |
| Licences transitives | MIT : `@xyflow/system`, `zustand`, `classcat`, `react-compiler-runtime`, `@dagrejs/graphlib` ; ISC : `d3-drag`, `d3-zoom`, `d3-selection`, `d3-interpolate` | idem, plus elkjs | `@dagrejs/graphlib` MIT |
| Taille (bundlephobia, minifié / gzip) | 262 ko / 88 ko + dagre 47 ko / 16 ko | 262 / 88 ko + elkjs 1 466 / 448 ko | 47 / 16 ko |
| Maintenance | `xyflow/xyflow` poussé le 2026-12-03, 13.0.3 le 2026-11-23 | `kieler/elkjs` poussé le 2026-12-04, 0.12.2 le 2026-11-25 ; 94 tickets ouverts | `dagrejs/dagre` poussé le 2026-11-24, 3.1.4 le 2026-11-24 |
| React 19 | pair `react >=18` ; non testé ici | idem A | sans objet |
| Rendu serveur | pris en charge depuis la v12 si l'on fournit la taille de chaque nœud | idem A | du JSX, mise en page = calcul pur |
| Attribution | affichée ; son retrait est demandé contre un abonnement Pro (à partir de 169 $ par mois) | idem A | aucune |
| **Édition à venir** | | | |
| Glisser des nœuds, connecter, sélection multiple (touche, rectangle) | fournis : glisser, créer un lien à la souris entre poignées, Ctrl/Méta + clic, Maj + glisser | idem A | à écrire : détection de cible, aimantation, rectangle, gestes tactiles |
| État contrôlé, positions stockables | oui : le front garde `nodes` et `edges` (positions comprises) et la bibliothèque les affiche | idem A | oui, par construction |
| Annuler / rétablir | **non fourni** ; l'exemple officiel est sous licence Pro, à adapter | idem A | à écrire, comme pour A |
| Redimensionner un nœud, retirer un lien | composants ou exemples fournis (non relus en détail) | idem A | à écrire |
| Clavier en édition | Tab par nœud, flèches qui déplacent le nœud sélectionné, Échap ; création de lien non documentée au clavier ; la maquette demande autre chose (focus itinérant) | idem A | à écrire entièrement, mais à notre mesure |
| Lecteur d'écran en édition | région `aria-live` pour les déplacements, textes par défaut en anglais, remplaçables (`ariaLabelConfig`) ; le reste à écrire | idem A | à écrire |
| Disposition manuelle et automatique mêlées | positions stockées par nœud : neutre. Dagre ne sait pas figer un nœud : il place tout ou rien | `elkjs` offre davantage d'options, dont d'éventuelles options interactives (non vérifiées) | idem A |
| Cycles | dagre : parcours en profondeur, `acyclicer: "greedy"` possible | `elkjs` : étape « Greedy cycle removal » vue dans un exemple | idem A |
| Déterminisme | dagre : pas de `Math.random` dans `lib/layout.ts` ; dépend de l'ordre d'insertion, garanti par le contrat | `randomSeed` à fixer | idem A |
| Performance à 300 nœuds | `onlyRenderVisibleElements` (faux par défaut, avec surcoût) ; aucun seuil documenté | idem A | non mesurée |

Cytoscape.js et Sigma dessinent en canvas (pas de focus ni de texte dans le DOM) : écartés comme dans la maquette.

## Décision
**`@xyflow/react` pour le rendu et l'interaction, `elkjs` 0.12.2 pour la mise en page automatique** (option B). Validée par l'utilisateur le 2026-12-08, en remplacement de `@dagrejs/dagre` (option A, 2026-12-06) : voir « Moteur de mise en page ». La suite de cette section date du 2026-12-06 et reste valable pour le rendu.

**Ce qui a changé par rapport à la première version.** Elle recommandait C parce que le graphe était en lecture seule : React Flow n'apportait alors que des fonctions inutiles et se heurtait au clavier demandé. Avec l'édition, le rapport s'inverse. Glisser, créer des liens, la sélection multiple, l'état contrôlé et le redimensionnement existent dans A ; en C, il faut les écrire avec leurs gestes tactiles et leur accessibilité, ou migrer plus tard. L'annulation, elle, manque dans les deux cas, et le clavier d'édition est à écrire dans les deux cas. **Ce qui n'a pas changé** : le clavier itinérant de la maquette contredit les comportements par défaut de React Flow et doit être écrit à la main (en V1 : nœuds non déplaçables ni connectables, focus propre) ; le poids (environ 104 ko gzip contre 16 ko) et l'attribution restent des coûts réels ; `elkjs` pèse trente fois plus et sa double licence demande une lecture juridique, sans que le besoin l'exige encore (jugement du 2026-12-06, renversé le 2026-12-08 après mesure).

**Coût d'un choix inverse (C puis édition).** Soit on écrit un éditeur de graphe : déplacement, connexion, sélection multiple, tactile, accessibilité des gestes, annulation. C'est la partie la plus risquée, à refaire dans un second temps sur un code déjà livré. Soit on migre vers A : le module de mise en page, les composants de contenu des nœuds et le modèle restent ; les gestes, la fenêtre de zoom et le clavier se réécrivent. L'ordre de grandeur est « plusieurs semaines » dans les deux cas, non estimé finement.

**Coût d'une migration future hors de React Flow** (risque de verrouillage). Les points d'attache sont : le type des nœuds et des liens de la bibliothèque, ses crochets d'état, ses composants de nœud et de lien, le CSS de base. Si l'on isole ces points, la sortie se limite à réécrire l'interaction, comme en C. Sinon elle touche tout le composant graphe. Verrouillage commercial : le code reste MIT, mais l'annulation officielle, le retrait de l'attribution et le support passent par l'offre Pro.

Règles pour que ce verrouillage reste borné :
- Mise en page : `elkjs`, réglages de « Moteur de mise en page ».
- La mise en page est un module pur et asynchrone (`nodes` et `edges` du contrat en entrée, positions en sortie), sans type de React Flow. Nœuds ajoutés dans l'ordre de `nodes`, liens dans l'ordre de `edges` (garantis par le contrat) : disposition reproductible, testée dans deux processus.
- Le modèle du graphe affiché (graphe analysé, modifications, positions) vit dans nos types ; un seul module convertit vers les types de React Flow.
- La mise en page veut la taille de chaque nœud avant de placer : largeur fixe, hauteur calculée d'après le nombre de lignes, vérifiée contre le rendu.
- Le composant graphe n'est monté que côté navigateur (`ClientOnly` de `@tanstack/react-router`, avec un repli) ; l'analyse n'est lancée que par le navigateur (ADR 0005).
- En V1 : `nodesDraggable`, `nodesConnectable` et `nodesFocusable` à faux ; focus itinérant et flèches écrits par nous.
- La mise en page se calcule dans un Web Worker (décision du 2026-12-08, voir « Décisions après essai »).
- La disposition manuelle mêlée à l'automatique n'est pas conçue ici. Les options d'`elkjs` pour figer des positions n'ont pas été vérifiées ; à défaut, il faudra soit tout replacer à la demande, soit ne placer automatiquement que les nœuds sans position enregistrée.
- La dépendance s'ajoute dans sa propre PR (skill `veille-techno`), après lecture du changelog et `pnpm audit`.

## Conditions de sortie, avant d'adopter la bibliothèque
Écrites le 2026-12-06 pour l'option A ; résultats plus bas. Ce qui doit être revérifié avec `elkjs` est listé dans « Moteur de mise en page ».

`dev-front` vérifie ceci dans une PR d'essai, sans toucher à `main`, et consigne le résultat dans `docs/veille/`. Si une condition échoue, l'ADR est rouvert.
1. **React 19** : `@xyflow/react` 13.0.3 (pair `react >=18`) fonctionne avec la version de React du projet, sans avertissement ni erreur en développement et au build.
2. **Rendu serveur dans TanStack Start** : le graphe monté seulement côté navigateur (`ClientOnly`) ne casse ni le rendu serveur ni l'hydratation ; le CSS de la bibliothèque se charge sans saut visible.
3. **Performance à 300 nœuds et 1 000 liens** (bornes de l'ADR 0005) : durée de la mise en page par dagre, fluidité du zoom et du défilement, sur un appareil mobile modeste. Seuils à fixer par `dev-front` avant la mesure. Au-delà, Web Worker pour la mise en page. `onlyRenderVisibleElements` (ou le rendu des seuls nœuds visibles au-delà d'environ 150 nœuds, prévu par la maquette) retire des nœuds du DOM : il contredit « Fin », le frère suivant et l'ordre de la liste tant que le nœud focalisé et les nœuds d'arrivée de la navigation ne sont pas montés (voir 4).
4. **Clavier et lecteur d'écran** : le nœud focalisé est toujours monté, même hors de la fenêtre visible, et « Fin » et le frère suivant restent atteignables ; la navigation au clavier par défaut de la bibliothèque (Tab par nœud, flèches qui déplacent) est désactivée en V1 et ne reprend pas par une autre voie ; l'ordre du DOM suit celui du tableau `nodes` (ADR 0003), à vérifier dans la bibliothèque ; le focus itinérant de la maquette (flèches enfant, parent, frère) s'écrit par-dessus les comportements par défaut ; la faisabilité du clavier d'édition (déplacer, créer un lien, retirer) est établie, ou à défaut son manque est consigné comme un risque. Relire aussi la documentation sur le redimensionnement et la suppression au clavier.
5. **Maquette** : zoom minimal 0,4 (`minZoom`) tenu, y compris avec « Ajuster » ; sur petit écran, un doigt fait défiler la page et deux doigts déplacent et zooment le graphe (`panOnDrag`, `panOnScroll`, `touch-action` à régler), avec les boutons de zoom et de déplacement sans geste.
6. **Identifiants** : les `id` du contrat (qui peuvent contenir `/`, `@`, `:`) passent tels quels dans la bibliothèque et dans les sélecteurs CSS ou `querySelector` (échappement ou attribut `data-*`), sans collision.
7. **Dépendances** : versions, licences et `pnpm audit` revérifiés à l'ajout (skill `veille-techno`), dans une PR dédiée.

Rien n'est installé par cet ADR.

## Résultats de l'essai (2026-12-07)
Essai de `dev-front` ([PR #40](https://github.com/sbailleul/atelier/pull/40), [méthode et mesures](https://github.com/sbailleul/atelier/blob/08079bf/docs/veille/2026-12.md)), en Chromium sans affichage : aucun appareil réel, ni Safari, ni Firefox, ni lecteur d'écran.

| Condition | Résultat |
|---|---|
| 1. React 19 | réussie à l'exécution ; un avertissement au build (`"use no memo"`, dépendance de la bibliothèque) |
| 2. Rendu serveur | réussie |
| 3. Performance | **échouée** : mise en page dagre en 2,5 à 2,7 s au profil téléphone (processeur ×4), 26 à 31 s au pire cas, pour un seuil de 1 s. Déplacement et zoom tiennent 30 images/s |
| 4. Clavier et ordre du DOM | réussie avec tous les nœuds rendus ; **échouée avec `onlyRenderVisibleElements`**. Au profil téléphone, la latence du clavier est instable (95e centile de 38 à 122 ms, seuil 100 ms) |
| 5. Zoom minimal | réussie |
| 5. Un doigt, deux doigts | **échouée avec les seuls réglages** ; un filtre de quelques lignes la fait passer en émulation |
| 6. Identifiants | réussie |
| 7. Dépendances | réussie : MIT, ISC et BSD-3-Clause (`d3-ease`), `pnpm audit` sans faille connue, 103 ko gzip chargés à la demande |

## Décisions après essai
Validées par l'utilisateur le 2026-12-08.
1. **Le graphe reste la vue par défaut, toujours.** La mise en page se calcule dans un Web Worker, avec un indicateur d'attente et un lien « Voir la liste ». Aucune bascule automatique vers la liste. Techniquement : le worker exécute le module pur de mise en page ; la liste n'attend pas ce calcul ; un calcul devenu inutile (nouvelle analyse, départ de la page) s'arrête en terminant le worker.
2. **Filtre tactile « un doigt fait défiler, deux déplacent » adopté, sous réserve d'un essai par l'utilisateur sur un iPhone et un Android réels.** Il arrête en phase de capture les `touchstart` à un seul doigt, dépend d'un détail interne de la bibliothèque et reste gardé par un test. S'il échoue sur appareil, cette condition est rouverte.
3. **`onlyRenderVisibleElements` est abandonné** : tous les nœuds (300 au plus) restent dans le DOM. La maquette, qui prévoyait le rendu des seuls visibles au-delà d'environ 150 nœuds, est à mettre à jour par `ux-designer`, avec l'indicateur et le lien de la décision 1.

Réserves constatées, à traiter à l'implémentation : le lien d'attribution est un second arrêt de Tab, avec un `aria-label` anglais non traduisible (ADR 0008) ; la bibliothèque impose `role="application"` à son conteneur (effet sur un lecteur d'écran non testé) ; le cadrage « Ajuster » d'un grand graphe est à calculer par nous ; l'ordre des couches CSS est à déclarer ; le clavier d'édition reste à écrire (risque ouvert).

## Moteur de mise en page : mesure d'elkjs
Mesure de `architecte` le 2026-12-08, `elkjs` 0.12.2 contre `@dagrejs/dagre` 3.1.4 : mêmes graphes que l'essai (300 nœuds, 1 000 liens ; « en couches », la forme attendue, et « dense », le pire cas), même Chromium, calcul sur le fil principal, processeur ×4 pour le profil téléphone, machine au repos. Détail et limites : [veille](../veille/2026-12-elkjs.md). Les durées de dagre sont du même ordre que celles de l'essai, un peu plus basses.

| Mise en page, médianes de deux séries | Dagre | `elkjs`, réglages par défaut | `elkjs`, réglages rapides | Idem, placement `SIMPLE` |
|---|---|---|---|---|
| En couches, bureau | 0,55 à 0,68 s | 0,52 à 0,57 s | 0,25 à 0,28 s | 0,22 à 0,23 s |
| En couches, téléphone ×4 | 2,4 s | 2,1 à 2,2 s | **1,0 s** | 0,9 à 1,0 s |
| Dense, bureau | 5,4 à 5,7 s | 1,1 s | 0,6 s | 0,5 s |
| Dense, téléphone ×4 | **23 à 24 s** | 4,7 à 5,1 s | **2,5 à 2,8 s** | 2,1 à 2,3 s |
| Chargement et évaluation du moteur, téléphone ×4 (hors lignes ci-dessus) | 7 ms | 0,5 s | 0,5 s | 0,5 s |

- **Réglages.** Avec ses réglages par défaut, `elkjs` ne gagne presque rien sur la forme attendue. Les « réglages rapides », nécessaires au gain, sont `elk.edgeRouting: POLYLINE` (la bibliothèque trace elle-même les liens) et `elk.layered.thoroughness: 1`. Le placement `SIMPLE` gagne encore un peu et resserre le dessin, au prix de plus de croisements au pire cas.
- **Seuil d'1 s.** Avec `elkjs`, le profil téléphone arrive à la limite sur la forme attendue (1,5 s avec le chargement du moteur) et reste à plusieurs secondes au pire cas : l'indicateur d'attente reste nécessaire.
- **Dessin** (indicateurs calculés, aucun rendu regardé) : aucun chevauchement avec l'un ou l'autre ; croisements proches sur la forme attendue ; au pire cas, 176 liens à contresens au lieu de 324.
- **Cycles** : cycle et boucle sur soi acceptés, graphe dense à nombreux cycles calculé sans erreur.
- **Déterminisme** : à graine fixée (`elk.randomSeed: 1`), positions identiques d'une exécution à l'autre, entre Node, la page et un worker. La graine 0 demande à ELK une graine tirée au hasard : à ne pas utiliser.
- **Web Worker** : fonctionne avec le fichier worker livré (`elk-worker.min.js`) comme dans un worker à nous qui importe `elk.bundled.js` ; le fil principal reste libre. Interface asynchrone. Le ralentissement ×4 de Chromium ne s'applique pas aux workers : les durées en worker ne simulent pas un téléphone. Terminer le worker pour annuler oblige à recharger le moteur au calcul suivant.
- **Poids** (minifié / gzip) : `elk.bundled.js` 1 497 / 452 ko, contre 48 / 17 ko pour dagre.

### Décision (validée par l'utilisateur le 2026-12-08)
`elkjs` **0.12.2** remplace `@dagrejs/dagre`, avec les réglages mesurés :

| Option | Valeur |
|---|---|
| `elk.algorithm` | `layered` |
| `elk.direction` | `RIGHT` |
| `elk.spacing.nodeNode` | `16` |
| `elk.layered.spacing.nodeNodeBetweenLayers` | `64` |
| `elk.edgeRouting` | `POLYLINE` |
| `elk.layered.thoroughness` | `1` |
| `elk.randomSeed` | `1` (jamais `0`) |

- Le placement des nœuds reste celui par défaut : `SIMPLE` n'est pas retenu, son aspect n'ayant pas été regardé.
- Le moteur s'exécute **dans un Web Worker** et n'est **chargé qu'à l'affichage du graphe** : ni dans le rendu serveur, ni dans le paquet commun de l'application.
- Les nœuds et les liens sont passés dans l'ordre du contrat.
- Utiliser les deux moteurs selon la taille est écarté : deux dispositions à tester pour un même produit.

Coûts acceptés avec ce choix : environ 435 ko gzip de plus à télécharger une fois (environ 2 s sur un réseau à 1,6 Mbit/s, ce qui annule le gain sur la forme attendue à la première visite sur un tel réseau), 0,5 s de chargement du moteur au profil téléphone, du code généré depuis Java, difficile à déboguer, et les obligations de l'EPL-2.0.

### Licence : conditions à satisfaire par `dev-front`
`elkjs` est publié sous `EPL-2.0 OR GPL-3.0-or-later`. C'est un copyleft limité au composant : notre code, qui l'appelle sans en reprendre le contenu, reste sous MIT. Servir son JavaScript aux navigateurs est traité comme une distribution (section 3). C'est, à notre connaissance, la première dépendance servie aux navigateurs sous un copyleft imposé (arbre du front non audité sur ce point). Lecture de `architecte`, pas un avis juridique.

La mise en ligne du graphe avec `elkjs` exige :
1. **Choix de l'EPL-2.0, et non de la GPL**, écrit dans les notices tierces.
2. **Mentions conservées malgré la minification** (celle essayée les a toutes retirées) : un fichier de notices tierces, livré par le build et servi par l'application, donne le nom, la version, la licence choisie, le texte complet de l'EPL-2.0 et les mentions de droits d'auteur et de non-garantie du composant. Un test sur le build vérifie sa présence et la version.
3. **Accès au code source** : les mêmes notices disent que le code source d'`elkjs` est disponible sous EPL-2.0 et pointent la version servie : [elkjs 0.12.2](https://github.com/kieler/elkjs/tree/0.12.2) et [ELK 0.12.2](https://github.com/eclipse-elk/elk/tree/v0.12.2), dont il est compilé.
4. Les notices sont accessibles depuis l'interface par un lien (libellé traduit, ADR 0008 ; texte de la licence en anglais).
5. `elkjs` est utilisé **non modifié**, dans son propre fichier. Toute modification devrait être publiée sous EPL-2.0 et rouvrirait cette section.

À relire si le service devient une offre commerciale : la section 4 ajoute alors des obligations d'indemnisation.

### À retirer et à revérifier
À retirer (essai de la PR #40 ou implémentation qui le reprend) : la dépendance `@dagrejs/dagre` (et avec elle `@dagrejs/graphlib`). Ce qui l'utilise est à réécrire pour `elkjs` : `src/graph/layout.ts` et son test, `scripts/bench-layout.mjs`, `scripts/weigh.mjs`, les mentions dans `e2e/graph.e2e.ts`. Le tout dans la PR qui ajoute `elkjs`, après `pnpm audit` et lecture du changelog.

À revérifier avec `elkjs`, dans l'application :
- **Disposition identique** d'un chargement à l'autre et entre deux processus, par un test ; cycle et boucle sur soi, aucun chevauchement.
- **Build Vite** : le worker et `elkjs` se construisent et fonctionnent en développement et en production, sans entrer dans le rendu serveur ni dans le paquet commun (seul un empaquetage par esbuild a été essayé).
- **Poids réel** au build, en gzip, worker compris.
- **Durée** de la mise en page sur les deux graphes de l'essai ; le ralentissement de Chromium ne touchant pas les workers, la comparaison avec les chiffres ci-dessus se fait sur le fil principal.
- Les conditions 2, 4 et 6 (rendu serveur, clavier et ordre du DOM, identifiants), les tests existants restant au vert, et le cadrage « Ajuster », la disposition étant différente.

Non vérifié à ce jour : appareils réels, Safari et Firefox (dont la taille de pile des workers pour ce code), aspect visuel des dispositions, mémoire consommée, nœuds de hauteurs différentes.

## Ce que l'édition impose, pour que la V1 ne ferme aucune porte
Sans concevoir l'édition ; ADR 0003 et 0006 ne sont pas modifiés.

**Modèle de graphe.**
- Le graphe analysé reste **immuable** ; les modifications forment une **couche séparée** qui le référence : positions, annotations (nom, note, couleur, étiquette), éléments ajoutés, éléments retirés, valeurs de données corrigées. Un graphe analysé corrigé en place perdrait ce que le dépôt disait vraiment et empêcherait de réanalyser.
- Les `id` des éléments analysés sont dérivés de l'identité (ADR 0003, contrat 0.5.0) : la couche peut donc s'y accrocher d'une analyse à l'autre. Cette stabilité est une condition de l'édition : à ne pas retirer.
- Les éléments créés à la main ont des `id` d'un espace distinct, qui ne peut pas entrer en collision avec un `id` dérivé (préfixe réservé, ou identifiant aléatoire d'au moins 128 bits). Le serveur n'accepte pas du client un `id` du premier espace dans un élément ajouté.
- Réanalyse d'un dépôt qui a changé : la couche est réappliquée par `id`. Une modification dont l'élément a disparu est **signalée**, jamais abandonnée en silence ; une donnée corrigée à la main garde la valeur analysée à côté, pour montrer l'écart. Que faire des conflits reste à décider.
- Les compteurs de `summary` décrivent le graphe analysé ; la vue modifiée recalcule les siens.
- `schemaVersion` versionne le graphe analysé ; la couche porte la sienne.

**Instantanés.**
- La règle de l'ADR 0006 « le client n'envoie jamais le graphe » reste vraie pour le **graphe analysé** (le serveur le garde ou le retrouve par `analysisId`). Elle ne peut pas l'être pour la couche : c'est du contenu du client. À l'issue #10 (ou son successeur) : la couche est envoyée seule, validée contre un schéma, bornée en taille et en nombre d'éléments, et ne remplace jamais le graphe analysé.
- Un instantané devient « graphe analysé + couche ». Le stockage doit garder les deux séparés et versionnés.
- Les notes, noms et étiquettes sont du texte hostile (pas de HTML), comme les noms issus des YAML. Le service héberge du contenu libre : abus, signalement et retrait sont à prévoir.
- Sans compte, il n'y a pas de droit d'écriture implicite : lien en lecture seule et lien de modification distincts, ou un instantané non modifiable qu'on copie pour l'éditer. À trancher dans l'ADR de l'édition.
- Conservation et suppression (déjà ouvertes dans l'ADR 0006) valent pour la couche.

## Conséquences
- Deux dépendances à suivre (`@xyflow/react`, majeure récente ; `elkjs`, sous EPL-2.0) et une attribution affichée tant qu'on n'est pas abonné.
- Le clavier et le lecteur d'écran restent du code à écrire et à tester, avant comme après l'édition.
- Le front ne dépend de la bibliothèque que par un module de conversion et le composant graphe.
- Le front pilote `elk-worker.min.js` par ses messages (`register`, puis `layout`), sans `elk-api.js` (`frontend/src/graph/layout-worker.ts`) : à chaque montée de version d'`elkjs`, relire ce protocole dans `elk-api.js`. Un worker qui ne répond pas laisserait l'attente sans fin.
- L'attente de la mise en page est un état normal de l'écran sur un grand graphe, à concevoir et à tester.
- Reste à vérifier : le filtre tactile sur appareils réels (par l'utilisateur), un lecteur d'écran, Safari et Firefox, la durée de la mise en page sur un vrai téléphone.
