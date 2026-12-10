# Passation : recherche et filtres du graphe (#9)

Complète la [passation de l'analyse](8-analyse-depot.md), qui laissait la recherche et les filtres hors de son périmètre. Les statuts et « limitation » suivent la [passation des limitations](49-limitations.md). Fichier Figma : <https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO>

La PR #58 a livré une première version sans maquette. Ce document décrit la cible ; les écarts avec ce code sont listés à la fin.

**Périmètre** : un champ de recherche, un filtre par type, un filtre « avec une limitation », la liste des résultats et le choix d'un résultat. Les filtres **ne masquent rien** dans le graphe ni dans la liste : ils réduisent seulement les résultats. Pas de recherche dans l'adresse ni conservée d'une visite à l'autre, pas de filtre par cause, pas de changement du contrat.

## Écrans

| Écran | Lien |
|---|---|
| 39 Recherche repliée, état par défaut sur petit écran | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=30-699) |
| 40 Recherche dépliée avec résultats | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=30-770) |
| 41 Aucun résultat | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=30-888) |
| 42 Après un choix : repliée, nœud sélectionné dans le graphe | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=30-977) |
| 43 Résultats et résultat courant | [desktop](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=30-1072) |
| 44 Graphe non dessiné, résultat choisi : le détail est montré | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=30-1218) |

Données fictives. Les graphes, compteurs et avertissements de ces écrans sont repris d'écrans antérieurs et ne s'accordent pas tous avec les résultats affichés.

## Emplacement

Au-dessus des onglets « Graphe » et « Liste », après l'avertissement « Résultat partiel », dans la colonne de 720 px. Un seul bloc, commun aux deux vues (élément `<search>`). Le changement d'onglet ou de langue conserve le texte, les filtres et l'état replié.

| Largeur | Comportement |
|---|---|
| Moins de 64rem | **replié par défaut** derrière le bouton « Rechercher et filtrer » (48 px de haut au moins, pleine largeur) |
| 64rem et plus | toujours déplié, sans bouton |

64rem est le seuil déjà utilisé pour placer le détail à côté du graphe. Le repli se fait en CSS : pas de lecture de la largeur en JavaScript.

### Repli

- `<button aria-expanded aria-controls>` avec un chevron décoratif. Le panneau reste dans le DOM, masqué.
- Ouvrir ne déplace pas le focus et n'ouvre pas le clavier virtuel : le champ est l'arrêt de Tab suivant.
- Replier ne vide rien. Replié avec un texte ou un filtre actif, le bouton ajoute en seconde ligne « {n} nœuds trouvés » ou « Aucun nœud ne correspond. ».
- **Choisir un résultat replie le panneau** (sans effet visible à partir de 64rem).

### Contenu du panneau, dans cet ordre

1. Libellé, aide, champ `type="search"` (`enterkeyhint="search"`, 48 px, texte de 16 px pour éviter le zoom d'iOS).
2. « Type de nœud » : `<select>` limité aux types présents dans le résultat.
3. Case « Seulement les nœuds avec une limitation » : non analysés et dépendances omises ; les images de conteneur sont exclues.
4. « Effacer la recherche », seulement si un critère est actif. Il vide le texte **et** les filtres, puis place le focus sur le champ.
5. Nombre de résultats.
6. Aide des flèches, à partir de 2 résultats, masquée sur écran tactile.
7. Résultats : liste de 16rem de haut au plus, qui défile.

La recherche ignore la casse et les accents ; chaque mot doit se trouver dans le nom, le dépôt, le chemin ou la version. L'ordre est celui de `nodes`.

Un résultat affiche la référence (non traduite), puis le type, le chemin pour un point d'entrée, et le statut court avec sa forme.

## États

| État | Rendu |
|---|---|
| Chargement de l'analyse, erreur d'analyse, aucun workflow | pas de bloc de recherche |
| Aucun critère (vide) | ni compte, ni liste, ni « Effacer » |
| Aucun résultat | « Aucun nœud ne correspond. », « Effacer la recherche » |
| Résultats | compte et liste ; résultat sélectionné marqué (fond, gras, soulignement) |
| Graphe en préparation | recherche utilisable ; un choix montre le détail (voir « Choisir un résultat ») |
| Échec du dessin du graphe | idem ; le message du cadre et « Voir la liste » restent |
| Résultat partiel | rien de plus : les éléments omis sans nœud sont introuvables, l'avertissement les compte déjà |

## Choisir un résultat

L'onglet ne change jamais. Le panneau se replie, le nœud est sélectionné et le focus quitte toujours le résultat vers quelque chose de visible.

| Vue à l'écran | Effet |
|---|---|
| Graphe dessiné | le nœud est centré, à un zoom de 0,6 au moins ; il reçoit le focus ; le cadre est amené dans la vue. Le détail est sous le graphe (petit écran) ou à côté |
| Graphe en préparation ou en échec | le **détail du nœud** est affiché à sa place habituelle, sans le dessin, reçoit le focus et est amené dans la vue. Il offre « Voir dans la liste ». Aucune bascule automatique |
| Liste | le groupe est déplié, la première occurrence ouverte et focalisée, puis **placée en haut de la fenêtre** pour que son détail soit visible dessous |

- Sur petit écran, dans le graphe, c'est le **nœud** qui est amené dans la vue, pas le détail : le visiteur a demandé où il est. Le repli du panneau remonte le graphe. Le toucher d'un nœud reste inchangé.
- Quand le graphe en préparation devient prêt, le focus et le défilement ne bougent pas ; le premier dessin cadre le nœud sélectionné (comportement existant).
- Sans graphe dessiné, Échap dans le détail est sans effet : la sélection reste et le focus n'est pas perdu.
- Défilements sans animation si `prefers-reduced-motion`.

## Clavier

La liste des résultats ne compte qu'**un seul arrêt de Tab** (focus itinérant), même avec 300 résultats.

Ordre : bouton de repli (petit écran), champ, type, case, « Effacer », un résultat, onglets.

L'arrêt de Tab est le résultat sélectionné s'il est dans la liste, sinon le premier ; après un déplacement aux flèches, le dernier focalisé. Il est recalculé quand les critères changent.

| Où | Touche | Effet |
|---|---|---|
| Champ | Entrée ou ↓ | focus sur le résultat qui porte l'arrêt de Tab, **sans le choisir** ; sans résultat, rien |
| Résultat | ↓ / ↑ | résultat suivant / précédent, sans boucle ; ↑ sur le premier revient au champ |
| Résultat | Début / Fin | premier / dernier |
| Résultat | Entrée ou Espace | choisit |
| Résultat | Échap | revient au champ, sans rien effacer |

- **Clavier virtuel** : la touche « Rechercher » (Entrée) amène le focus sur le premier résultat, ce qui ferme le clavier et montre la liste. Elle ne choisit jamais à la place du visiteur.
- Entrée pendant une composition (saisie assistée, `isComposing`) est ignorée.
- La liste reste une liste de boutons : ni `listbox` ni `combobox`. Un lecteur d'écran la parcourt librement en mode lecture.

## Annonces et noms accessibles

| Élément | Nom ou annonce |
|---|---|
| Bouton de repli | son texte visible, compte compris ; état par `aria-expanded` |
| Champ | « Rechercher un nœud », décrit par l'aide |
| Filtres | leurs libellés visibles |
| Nombre de résultats | région `role="status"`, présente avant la saisie ; annonce chaque changement, « Aucun nœud ne correspond. » compris |
| Liste | « Résultats de la recherche », décrite par l'aide des flèches quand elle est affichée |
| Résultat | référence, type, chemin éventuel, statut ; `aria-current="true"` pour le sélectionné |
| Choix | « {name} sélectionné, {état}. » (annonce existante) |
| Détail sans graphe | groupe « Détail du nœud : {name} », focalisable par le programme seulement (`tabindex="-1"`) |

## Mise en évidence des liens

Le nœud choisi est sélectionné : ses liens sont mis en évidence comme au clic. **Un nœud sans lien n'atténue aucun lien** : le graphe garde son aspect normal, seul l'anneau de sélection le désigne.

## Textes

| Emplacement | Français | English | Clé |
|---|---|---|---|
| Bouton de repli (**nouveau**) | Rechercher et filtrer | Search and filter | `searchToggle` |
| Aide des flèches (**nouveau**) | Flèches haut et bas pour parcourir les résultats. | Use the up and down arrow keys to move through the results. | `searchArrowsHelp` |
| Libellé | Rechercher un nœud | Search for a node | `searchLabel` |
| Aide | Nom, dépôt, chemin ou version. | Name, repository, path or version. | `searchHelp` |
| Filtre | Type de nœud | Node type | `typeFilter` |
| Option | Tous les types | All types | `allTypes` |
| Case | Seulement les nœuds avec une limitation | Only nodes with a limitation | `limitedOnly` |
| Effacer | Effacer la recherche | Clear the search | `clearSearch` |
| Nom de la liste | Résultats de la recherche | Search results | `searchResults` |
| Compte | {n} nœud trouvé / {n} nœuds trouvés | {n} node found / {n} nodes found | `searchCount` |
| Aucun | Aucun nœud ne correspond. | No matching node. | `noSearchResult` |

Les types proposés reprennent ceux du détail (« Point d'entrée », « Workflow réutilisable », « Action », etc.).

## Jetons et composants

Aucun nouveau jeton. Dans Figma, deux composants :

| Composant | Variantes | Rendu attendu |
|---|---|---|
| `SearchToggle` | replié, replié avec recherche, déplié, focus | `<button>`, bord `--color-input`, fond `--color-card`, `--radius-md`, 48 px au moins |
| `SearchResult` | défaut, survol, focus, courant | `<button>` dans un `<li>`, 48 px au moins ; survol et courant sur `--color-muted` ; anneau `--color-ring` **intérieur** |

Champ, liste déroulante et case sont des éléments natifs, dessinés hors composants. Aucun état désactivé ni d'erreur : rien ne peut échouer dans la saisie.

## Accessibilité (WCAG 2.2 AA)

- Cibles : 48 px pour le bouton, le champ, la liste déroulante, la ligne de la case et les résultats ; 24 px au moins pour « Effacer ».
- Focus toujours visible et jamais perdu (repli, effacement, choix).
- La saisie et les filtres ne changent pas de contexte (3.2.2) ; seul un choix explicite déplace le focus.
- Aucune information par la couleur seule.
- Reflux à 320 px sans défilement horizontal, dans les deux langues.

## Changements attendus par rapport à la PR #58

1. `node-search.tsx` : bouton de repli sous 64rem (`lg:hidden`), panneau masqué tant qu'il n'est pas ouvert (`hidden lg:block`), compte sur le bouton replié, repli au choix d'un résultat.
2. `node-search.tsx` : focus itinérant sur les résultats et touches du tableau « Clavier » ; `enterKeyHint="search"` ; aide des flèches (`pointer-coarse:hidden`) reliée à la liste par `aria-describedby`.
3. `result-page.tsx` (`pick`) et `graph-panel.tsx` : sans dessin (`canvas.current` absent), afficher le détail du nœud sélectionné (condition `drawn || node`), puis le focaliser et l'amener dans la vue. La sélection doit être rendue avant d'appeler `show` (`flushSync`). Échap sans nœud dessiné : ne rien faire.
4. `node-detail.tsx` : `tabIndex={-1}` sur le groupe.
5. `dependency-list.tsx` (`show`) : focaliser sans défiler, puis `scrollIntoView({ block: "start" })`. Cela vaut aussi pour « Voir dans la liste ».
6. `fr.ts` et `en.ts` : `searchToggle`, `searchArrowsHelp`.
7. Mineurs de la revue : `useDeferredValue` sans effet tant que les résultats ne sont pas mémoïsés (les mémoïser, ou le retirer) ; dans `search.e2e.ts`, remplacer `expect(limited).toHaveCount(0)` par `not.toBeChecked()` sur la case anglaise.

Inchangés : `search.ts`, le zoom et le centrage du nœud choisi, le contrat, l'adresse.

## Tests à écrire

Dans `frontend/e2e/search.e2e.ts`. Les tests existants à 320 px ouvrent d'abord le panneau.

1. À 360 px : panneau replié, bouton `aria-expanded="false"`, champ masqué ; ouvrir laisse le focus sur le bouton ; replier puis rouvrir conserve texte et filtres ; le bouton replié affiche le compte, et « Aucun nœud ne correspond. ».
2. À 1280 px : champ visible, pas de bouton de repli.
3. À 360 px, vue Graphe : choisir un résultat replie le panneau, le nœud est focalisé et entièrement dans la fenêtre.
4. À 360 px, vue Liste : choisir replie le panneau, l'occurrence est focalisée et son détail est dans la fenêtre.
5. Clavier : avec 180 résultats, un seul Tab du dernier filtre ou « Effacer » à un résultat, un seul de ce résultat aux onglets ; ↓, ↑, Début, Fin, Échap ; ↑ sur le premier revient au champ.
6. Entrée dans le champ : focus sur le premier résultat, aucune sélection ni annonce ; sans résultat, le focus reste.
7. Disposition retardée : choisir un résultat affiche et focalise le détail ; quand le graphe arrive, le focus reste et le nœud est sélectionné et visible.
8. Disposition en échec : détail affiché et focalisé, « Voir dans la liste » fonctionne, Échap ne retire rien.
9. À 320 px, panneau ouvert avec résultats, en français et en anglais : pas de défilement horizontal.

Déjà couverts, à garder : filtres et effacement, nœud sans lien, zoom ramené à 0,6.

## Point ouvert

Les filtres ne masquent rien : cela suffit-il pour la V1 ? Masquer ou atténuer des nœuds demanderait une autre conception (disposition, liens coupés, équivalence avec la liste).

## Non vérifié

- Aucun essai sur appareil réel : comportement de la touche « Rechercher » et fermeture du clavier virtuel sur iOS et Android, défilement après le repli.
- Aucun test avec des utilisateurs ni un lecteur d'écran ; textes anglais non relus par un anglophone.
- Écrans relus par capture seulement ; ni version sombre ni anglaise.
- La hauteur du bouton replié (48 px, contre environ 280 px pour le bloc actuel, chiffre de la PR) n'est pas mesurée dans l'application.
