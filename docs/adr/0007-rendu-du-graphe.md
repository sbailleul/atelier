# 0007 — Rendu et mise en page du graphe

Statut : accepté le 2026-12-06. Décision validée par l'utilisateur : option A. Elle reste soumise aux conditions de sortie ci-dessous.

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
**Option A : `@xyflow/react` pour le rendu et l'interaction, `@dagrejs/dagre` pour la mise en page automatique.** Validée par l'utilisateur le 2026-12-06.

**Ce qui a changé par rapport à la première version.** Elle recommandait C parce que le graphe était en lecture seule : React Flow n'apportait alors que des fonctions inutiles et se heurtait au clavier demandé. Avec l'édition, le rapport s'inverse. Glisser, créer des liens, la sélection multiple, l'état contrôlé et le redimensionnement existent dans A ; en C, il faut les écrire avec leurs gestes tactiles et leur accessibilité, ou migrer plus tard. L'annulation, elle, manque dans les deux cas, et le clavier d'édition est à écrire dans les deux cas. **Ce qui n'a pas changé** : le clavier itinérant de la maquette contredit les comportements par défaut de React Flow et doit être écrit à la main (en V1 : nœuds non déplaçables ni connectables, focus propre) ; le poids (environ 104 ko gzip contre 16 ko) et l'attribution restent des coûts réels ; `elkjs` pèse trente fois plus et sa double licence demande une lecture juridique, sans que le besoin l'exige encore.

**Coût d'un choix inverse (C puis édition).** Soit on écrit un éditeur de graphe : déplacement, connexion, sélection multiple, tactile, accessibilité des gestes, annulation. C'est la partie la plus risquée, à refaire dans un second temps sur un code déjà livré. Soit on migre vers A : le module de mise en page, les composants de contenu des nœuds et le modèle restent ; les gestes, la fenêtre de zoom et le clavier se réécrivent. L'ordre de grandeur est « plusieurs semaines » dans les deux cas, non estimé finement.

**Coût d'une migration future hors de React Flow** (risque de verrouillage). Les points d'attache sont : le type des nœuds et des liens de la bibliothèque, ses crochets d'état, ses composants de nœud et de lien, le CSS de base. Si l'on isole ces points, la sortie se limite à réécrire l'interaction, comme en C. Sinon elle touche tout le composant graphe. Verrouillage commercial : le code reste MIT, mais l'annulation officielle, le retrait de l'attribution et le support passent par l'offre Pro.

Règles pour que ce verrouillage reste borné :
- Utiliser `@dagrejs/dagre`, pas `dagre` : seul le premier reçoit des mises à jour.
- La mise en page est un module pur (`nodes` et `edges` du contrat en entrée, positions en sortie), sans type de React Flow. Nœuds ajoutés dans l'ordre de `nodes`, liens dans l'ordre de `edges` (garantis par le contrat) : disposition reproductible, testée dans deux processus.
- Le modèle du graphe affiché (graphe analysé, modifications, positions) vit dans nos types ; un seul module convertit vers les types de React Flow.
- Dagre veut la taille de chaque nœud avant de placer : largeur fixe, hauteur calculée d'après le nombre de lignes, vérifiée contre le rendu.
- Le composant graphe n'est monté que côté navigateur (`ClientOnly` de `@tanstack/react-router`, avec un repli) ; l'analyse n'est lancée que par le navigateur (ADR 0005).
- En V1 : `nodesDraggable`, `nodesConnectable` et `nodesFocusable` à faux ; focus itinérant et flèches écrits par nous.
- Si la mise en page bloque l'interface à 300 nœuds, la passer dans un Web Worker (seuil à mesurer).
- La disposition manuelle mêlée à l'automatique n'est pas conçue ici. Dagre ne figeant pas de nœud, il faudra soit tout replacer à la demande, soit ne placer automatiquement que les nœuds sans position enregistrée ; ou s'orienter vers `elkjs`, à instruire alors.
- La dépendance s'ajoute dans sa propre PR (skill `veille-techno`), après lecture du changelog et `pnpm audit`.

## Conditions de sortie, avant d'adopter la bibliothèque
`dev-front` vérifie ceci dans une PR d'essai, sans toucher à `main`, et consigne le résultat dans `docs/veille/`. Si une condition échoue, l'ADR est rouvert.
1. **React 19** : `@xyflow/react` 13.0.3 (pair `react >=18`) fonctionne avec la version de React du projet, sans avertissement ni erreur en développement et au build.
2. **Rendu serveur dans TanStack Start** : le graphe monté seulement côté navigateur (`ClientOnly`) ne casse ni le rendu serveur ni l'hydratation ; le CSS de la bibliothèque se charge sans saut visible.
3. **Performance à 300 nœuds et 1 000 liens** (bornes de l'ADR 0005) : durée de la mise en page par dagre, fluidité du zoom et du défilement, sur un appareil mobile modeste. Seuils à fixer par `dev-front` avant la mesure. Au-delà, Web Worker pour la mise en page. `onlyRenderVisibleElements` (ou le rendu des seuls nœuds visibles au-delà d'environ 150 nœuds, prévu par la maquette) retire des nœuds du DOM : il contredit « Fin », le frère suivant et l'ordre de la liste tant que le nœud focalisé et les nœuds d'arrivée de la navigation ne sont pas montés (voir 4).
4. **Clavier et lecteur d'écran** : le nœud focalisé est toujours monté, même hors de la fenêtre visible, et « Fin » et le frère suivant restent atteignables ; la navigation au clavier par défaut de la bibliothèque (Tab par nœud, flèches qui déplacent) est désactivée en V1 et ne reprend pas par une autre voie ; l'ordre du DOM suit celui du tableau `nodes` (ADR 0003), à vérifier dans la bibliothèque ; le focus itinérant de la maquette (flèches enfant, parent, frère) s'écrit par-dessus les comportements par défaut ; la faisabilité du clavier d'édition (déplacer, créer un lien, retirer) est établie, ou à défaut son manque est consigné comme un risque. Relire aussi la documentation sur le redimensionnement et la suppression au clavier.
5. **Maquette** : zoom minimal 0,4 (`minZoom`) tenu, y compris avec « Ajuster » ; sur petit écran, un doigt fait défiler la page et deux doigts déplacent et zooment le graphe (`panOnDrag`, `panOnScroll`, `touch-action` à régler), avec les boutons de zoom et de déplacement sans geste.
6. **Identifiants** : les `id` du contrat (qui peuvent contenir `/`, `@`, `:`) passent tels quels dans la bibliothèque et dans les sélecteurs CSS ou `querySelector` (échappement ou attribut `data-*`), sans collision.
7. **Dépendances** : versions, licences et `pnpm audit` revérifiés à l'ajout (skill `veille-techno`), dans une PR dédiée.

Rien n'est installé par cet ADR.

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
- Une dépendance de plus à suivre (`@xyflow/react`, majeure récente) et une attribution affichée tant qu'on n'est pas abonné.
- Le clavier et le lecteur d'écran restent du code à écrire et à tester, avant comme après l'édition.
- Le front ne dépend de la bibliothèque que par un module de conversion et le composant graphe.
- Non mesuré, à mesurer à l'implémentation : durée de la mise en page à 300 nœuds et 1 000 liens, poids réel au build, fluidité du zoom et du défilement, comportement du rendu serveur avec React 19.
