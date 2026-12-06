# 0007 — Rendu et mise en page du graphe

## Contexte
L'issue #9 affiche le graphe (jusqu'à 300 nœuds et 1 000 liens, ADR 0005) comme vue par défaut, mobile compris, avec une liste équivalente. Le contrat ne porte aucune position : la mise en page se fait dans le navigateur. La maquette (`docs/design/8-analyse-depot.md`) demande :
- des nœuds qui sont de vrais `<button>` avec un `aria-label` complet, des liens décoratifs ;
- un seul arrêt de Tab dans le graphe (focus itinérant), puis flèches : enfant, parent, frère, Début, Fin ; Entrée ou Espace sélectionne, Échap désélectionne ;
- zoom +, zoom −, ajuster, et déplacement par boutons (WCAG 2.5.7) ;
- l'ordre du DOM identique à celui de la liste (ADR 0003 : parcours en largeur) ;
- le rendu serveur de TanStack Start ne doit pas casser ; les cycles sont des liens normaux.

Versions et dates relevées le 2026-12-06 (voir `docs/veille/2026-12.md`). Le graphe est en lecture seule : ni glisser de nœud, ni création de lien, ni minicarte.

## Options

| | A. `@xyflow/react` 13.0.3 + `@dagrejs/dagre` 3.1.4 | B. `@xyflow/react` + `elkjs` 0.12.2 | C. DOM et SVG maison + `@dagrejs/dagre` 3.1.4 |
|---|---|---|---|
| Rendu | composants React dans une fenêtre zoomable | idem A | nœuds `<button>` positionnés, liens en SVG, dans un conteneur à défilement natif |
| Licence directe | MIT | MIT et EPL-2.0 (double licence avec GPL ≥ 3 selon le registre) | MIT |
| Licences transitives | MIT : `@xyflow/system`, `zustand`, `classcat`, `react-compiler-runtime` ; ISC : `d3-drag`, `d3-zoom`, `d3-selection`, `d3-interpolate` ; `@dagrejs/graphlib` MIT | idem, plus elkjs | `@dagrejs/graphlib` MIT |
| Taille (bundlephobia, minifié / gzip) | 262 ko / 88 ko + 47 ko / 16 ko pour dagre | 262 / 88 ko + 1 466 / 448 ko pour elkjs | 47 / 16 ko |
| Maintenance | `xyflow/xyflow` poussé le 2026-12-03, 13.0.3 le 2026-11-23 | `kieler/elkjs` poussé le 2026-12-04, 0.12.2 le 2026-11-25 ; 94 tickets ouverts | `dagrejs/dagre` poussé le 2026-11-24, 3.1.4 le 2026-11-24 |
| React 19 | `peerDependencies` `react >=18` ; non testé ici | idem A | sans objet (React du projet) |
| Rendu serveur | pris en charge depuis la v12, à condition de fournir largeur et hauteur de chaque nœud ; le DOM, `ResizeObserver` et le zoom ne sont utiles qu'au navigateur | idem A | rien de spécial : du JSX, la mise en page est un calcul pur |
| Clavier | Tab sur chaque nœud (`tabIndex=0`, `role="group"`), flèches qui **déplacent** le nœud sélectionné et non le focus ; pas de navigation parent/enfant/frère fournie | idem A | tout est à écrire, mais c'est le comportement demandé et rien d'autre |
| Lecteur d'écran | région `aria-live` assertive pour les déplacements, descriptions par défaut en anglais (`ariaLabelConfig`) ; contenu des nœuds à étiqueter soi-même | idem A | contrôle total des rôles et étiquettes |
| Cycles | selon `dagre` | `elkjs` : le journal de l'exemple montre une étape « Greedy cycle removal » ; non confirmé en détail | `dagre` : cycles brisés par un parcours en profondeur (option `acyclicer: "greedy"` disponible), liens inversés restaurés après |
| Disposition déterministe | `dagre` : pas de `Math.random` dans `lib/layout.ts` ; dépend de l'ordre d'insertion des nœuds et liens, que le contrat garantit | `elkjs` : `randomSeed` à 0 = graine pseudo-aléatoire ; à fixer | idem A |
| Pan et zoom | fournis (`d3-zoom`), à désactiver pour la lecture seule si on veut le défilement natif | idem A | défilement natif du conteneur (clavier, toucher, molette) + `transform: scale()` et trois boutons |
| Performance à 300 nœuds | `onlyRenderVisibleElements` existe (faux par défaut, avec surcoût) ; aucun seuil documenté | idem A, mise en page asynchrone en Web Worker possible | DOM de 300 boutons et 1 000 chemins SVG : jugé raisonnable, non mesuré |

Autres pistes écartées : Cytoscape.js et Sigma dessinent en canvas, donc sans focus ni texte dans le DOM (la maquette les écartait déjà).

## Décision
**Option C : rendu DOM et SVG écrit dans le projet, mise en page par `@dagrejs/dagre`.** Elle reste à confirmer par l'utilisateur, car la maquette proposait l'option A.

Raisons :
- Le graphe est en lecture seule. Ce que React Flow apporte (glisser, connexions, minicarte, sélection multiple) est inutile ; ce qu'on lui demande (clavier itinérant, ordre du DOM, libellés, boutons de déplacement) est à écrire de toute façon, en contournant ses comportements par défaut (Tab sur chaque nœud, flèches qui déplacent).
- Un conteneur à défilement natif donne le déplacement au clavier et au toucher sans geste personnalisé, ce qui règle la critique WCAG 2.5.7 de la vue mobile. Seuls le zoom et l'ajustement sont à coder.
- 16 ko gzip au lieu de 104 ko, et une dépendance directe de moins à suivre à chaque version majeure (`@xyflow/react` vient de passer en 13). Aucune licence autre que MIT et ISC, et pas de mention React Flow à afficher ou à racheter.
- `elkjs` pèse environ trente fois plus, sa double licence EPL-2.0 ou GPL demande une lecture juridique, et le besoin (graphe en couches, 300 nœuds) n'exige pas ses options.

Règles pour la mise en œuvre :
- Utiliser `@dagrejs/dagre`, pas `dagre` : seul le premier reçoit des mises à jour (README de `dagrejs/dagre`).
- La mise en page est un module pur, `nodes` et `edges` en entrée, positions en sortie, sans DOM. Les nœuds sont ajoutés dans l'ordre de `nodes` et les liens dans l'ordre de `edges` (garantis par le contrat) : la disposition est donc reproductible. Un test l'établit, dans le même processus puis dans un second.
- Dagre veut la taille de chaque nœud avant de placer : largeur fixe, hauteur calculée d'après le nombre de lignes du nom après retour à la ligne, vérifiée contre le rendu.
- Le composant graphe n'est monté que côté navigateur (`ClientOnly` de `@tanstack/react-router`, avec un repli) ; l'analyse n'étant lancée que par le navigateur (ADR 0005), il n'y a de toute façon rien à rendre sur le serveur.
- Si la mise en page bloque l'interface à 300 nœuds, la passer dans un Web Worker. Seuil à fixer à la mesure.
- Réévaluer l'option A si le produit demande glisser, minicarte ou virtualisation (graphes plus grands que les bornes actuelles).

## Conséquences
- Le front écrit et teste son propre pan/zoom/ajustement, le tracé des liens (courbes, flèches, pointillés) et la navigation au clavier. C'est du code à maintenir, mais il est borné par la maquette.
- Dépendance directe nouvelle : `@dagrejs/dagre`. Elle s'ajoute dans sa propre PR (skill `veille-techno`), après relecture du changelog et `pnpm audit`.
- La disposition ne dépend que de l'ordre garanti par le contrat ; changer cet ordre change la disposition.
- Non mesuré, à mesurer à l'implémentation : durée de la mise en page à 300 nœuds et 1 000 liens, fluidité du défilement et du zoom, rendu du retour des liens inversés par un cycle.
