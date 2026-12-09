# Passation : signaler les limitations de chaque nœud (#49)

Complète la [passation de l'analyse](8-analyse-depot.md) et la remplace pour les causes, les statuts, la légende, les contours des nœuds, l'avertissement « Résultat partiel » et l'écran du dépôt introuvable. Le reste est inchangé. Fichier Figma : <https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO>

atelier **signale** seulement : aucune saisie d'identifiant, aucun bouton de résolution, aucun compte, aucun dépôt privé, aucun filtre par cause.

Les situations sont désignées par leur sens. Les noms des valeurs d'API sont fixés par le contrat (`docs/api/openapi.yaml`).

## Écrans

| Écran | Lien |
|---|---|
| 04 Dépôt inaccessible (racine), textes mis à jour | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=2-107) |
| 37 Accès refusé par GitHub (racine) | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=26-1078) |
| 33 Graphe avec limitations | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=26-602) |
| 34 Graphe, nœud à dépendances omises sélectionné | [desktop](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=26-687) |
| 35 Graphe à zoom réduit (extrait) | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=26-784) |
| 36 Liste avec limitations | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=26-970) |
| 38 Liste avec limitations, en anglais | [mobile](https://www.figma.com/design/Fyurxg3otmkvaC2VC6aehO?node-id=26-1088) |

Les écrans 33 à 38 montrent un extrait aux données fictives : les compteurs supposent des éléments non dessinés. Les statuts et la légende des écrans antérieurs (09, 13, 22, 25, 27, 29) sont périmés ; ce document fait foi.

## Parcours et états

Le parcours ne change pas. Ce qui change dans chaque état :

| État | Signalement |
|---|---|
| Chargement (analyse, disposition) | inchangé : aucune limitation n'est connue avant la réponse |
| Vide (aucun workflow) | inchangé |
| Erreur | racine : « dépôt inaccessible » (04) ou « accès refusé » (37), distincts de « réponse inattendue » |
| Succès partiel | avertissement détaillé, nœuds marqués dans le graphe, la liste et le détail |
| Succès complet | aucune marque ; les images de conteneur restent neutres |

## Erreurs à la racine

Même gabarit que les autres erreurs : titre (`h1`), `Alert` de ton erreur, champ avec l'URL conservée, bouton d'envoi. Focus sur le titre, aucune relance automatique.

| Situation | | Titre | Intertitre | Message | Action |
|---|---|---|---|---|---|
| Dépôt inaccessible (remplace « Dépôt introuvable ») | FR | Dépôt inaccessible | Impossible de lire {repo} | Ce dépôt est inexistant ou privé. Vérifiez l'orthographe ; seuls les dépôts publics sont pris en charge. | Analyser |
| | EN | Repository not accessible | Could not read {repo} | This repository does not exist or is private. Check the spelling; only public repositories are supported. | Analyze |
| Accès refusé par GitHub (refus hors quota) | FR | Accès refusé | GitHub a refusé l'accès à {repo} | Le dépôt n'a pas pu être lu. Vérifiez l'adresse ou analysez un autre dépôt. | Analyser |
| | EN | Access denied | GitHub denied access to {repo} | The repository could not be read. Check the address or analyze another repository. | Analyze |

atelier n'affirme jamais qu'un dépôt existe ou qu'il est privé, et n'avance aucune raison à un refus.

## Statuts d'un nœud

Le **statut court** s'écrit dans le nœud du graphe et dans la liste. La **cause** sert au détail (« Non analysé : {cause}. »), au nom accessible (« non analysé : {cause} »), à l'annonce de sélection et à l'avertissement (avec une majuscule). Le statut court est contenu dans la cause, sauf pour les trois situations « Illisible » et la référence non reconnue, inchangées.

| Situation | Statut court FR | Statut court EN | Cause FR | Cause EN |
|---|---|---|---|---|
| Dépôt inaccessible | Dépôt inaccessible | Repository not accessible | dépôt inaccessible (inexistant ou privé) | repository not accessible (it does not exist or is private) |
| Version absente d'un dépôt public | Version introuvable | Version not found | version introuvable dans le dépôt | version not found in the repository |
| Fichier absent d'un dépôt public | Fichier introuvable | File not found | fichier introuvable dans le dépôt | file not found in the repository |
| Accès refusé par GitHub | Accès refusé par GitHub | Access denied by GitHub | accès refusé par GitHub | access denied by GitHub |
| Fichier illisible | Illisible | Unreadable | fichier illisible | the file could not be read |
| YAML invalide | Illisible | Unreadable | YAML invalide | invalid YAML |
| Fichier trop volumineux | Illisible | Unreadable | fichier trop volumineux | the file is too large |
| Référence non reconnue | Référence non reconnue | Unrecognized reference | référence non reconnue | unrecognized reference |
| Arrêt par le quota GitHub | Non analysé : quota GitHub | Not analyzed: GitHub quota | quota GitHub atteint | GitHub quota reached |
| Arrêt à la profondeur maximale | Non analysé : profondeur maximale | Not analyzed: maximum depth | profondeur maximale atteinte | maximum depth reached |
| Arrêt au nombre maximal de requêtes | Non analysé : nombre maximal de requêtes | Not analyzed: maximum number of requests | nombre maximal de requêtes atteint | maximum number of requests reached |
| Arrêt à la durée maximale | Non analysé : durée maximale | Not analyzed: time limit | durée maximale dépassée | time limit exceeded |
| Valeur inconnue du front | Non analysé | Not analyzed | cause inconnue | unknown reason |
| Image de conteneur non suivie (neutre) | Contenu non analysé : image de conteneur | Content not analyzed: container image | (inchangé) | (inchangé) |

Les libellés « Introuvable » et « Non analysé : limite atteinte » disparaissent. « inexistant ou privé » n'apparaît que pour le dépôt inaccessible. « Version » désigne le `@ref` (tag, branche ou commit), comme « Version demandée » dans le détail.

## Dépendances omises

Concerne un nœud **analysé** dont au moins une dépendance n'est pas affichée à cause d'une borne. Un nœud non analysé ne porte pas cette marque (ses dépendances sont inconnues). Aucun nombre n'est annoncé.

| Emplacement | Français | English |
|---|---|---|
| Nœud du graphe et liste | Dépendances omises | Dependencies omitted |
| Détail, sous « Appelle » | Certaines dépendances de ce nœud sont omises : une limite d'analyse a été atteinte. | Some dependencies of this node are omitted: an analysis limit was reached. |
| « Appelle », toutes omises (au lieu de « aucun ») | aucun affiché | none shown |
| « Appelle » d'un nœud non analysé, hors image (au lieu de « aucun ») | inconnu | unknown |
| Nom accessible et annonce de sélection | analysé, dépendances omises | analyzed, dependencies omitted |
| Groupe de workflow dans la liste, singulier | {n} dépendance directe affichée | {n} direct dependency shown |
| Groupe de workflow dans la liste, pluriel | {n} dépendances directes affichées | {n} direct dependencies shown |

Singulier : 0 et 1 en français, 1 seul en anglais. Un point d'entrée **non analysé** n'affiche plus de compte de dépendances (« 0 dépendance directe » serait faux). La phrase « D'autres liens peuvent manquer. » reste, inchangée, quand des liens sont omis dans le résultat.

## Graphe

### Contour et marque

| Nœud | Contour | Couleur | Marque en haut à droite |
|---|---|---|---|
| Analysé | plein, 1 px | `--color-input` | aucune |
| Point d'entrée analysé | plein, 3 px | `--color-primary` | aucune |
| Non analysé | tireté, 2 px | `--color-warning` | triangle « ! » |
| **Point d'entrée non analysé** | **tireté, 3 px** | `--color-warning` | triangle « ! » |
| Dépendances omises | celui du nœud analysé (1 ou 3 px) | idem | rond « … » |
| Image de conteneur | pointillé, 2 px | `--color-input` | aucune |

L'épaisseur dit « point d'entrée », le style du trait dit « analysé ou non » : les deux se cumulent. Aujourd'hui le contour du point d'entrée l'emporte (`outline()` dans `frontend/src/graph/node-card.tsx`) : à corriger.

### Marque (`NodeBadge`)
- 20 × 20 px, centrée sur le coin supérieur droit, remplie en `--color-warning`, signe en `--color-background`. Triangle et rond se distinguent par la forme, sans la couleur.
- Dessinée dans le bouton du nœud (le survol et le toucher restent ceux du nœud), `aria-hidden`, sans effet sur la hauteur mesurée par la disposition. Rien ne doit la rogner.
- Ne remplace jamais le texte du statut.

### Zoom réduit (sous 0,6)
Écran 35. Le nom, le contour et la marque restent ; les autres lignes sont masquées comme aujourd'hui. La marque est **agrandie 1,6 fois** (32 px, soit environ 13 px à l'écran au zoom 0,4), par une règle CSS sur l'état compact, sans calcul à chaque mouvement. Elle dépasse alors de 16 px, l'espacement vertical entre nœuds.

La reconnaissance d'un nœud non analysé repose sur le triangle ; le tireté, trop fin au zoom 0,4, ne suffit pas.

### Légende

| Français | English |
|---|---|
| Légende : trait plein = appelle (workflow réutilisable) · trait pointillé = utilise (action) · contour épais = point d'entrée · contour tireté et triangle « ! » = non analysé · rond « … » = dépendances omises · contour pointillé = image de conteneur. | Legend: solid line = calls (reusable workflow) · dashed line = uses (action) · thick outline = entry point · dashed outline and “!” triangle = not analyzed · “…” circle = dependencies omitted · dotted outline = container image. |

## Liste

- Statut écrit sous la référence, en `--color-warning` et en gras, précédé de la même forme que dans le graphe (14 px, `aria-hidden`). L'image reste en texte neutre, sans forme.
- « Dépendances omises » suit le même rendu, avec le rond.
- Le bouton de chaque dépendance reçoit `aria-describedby` vers sa ligne de faits (type, origine, statut), pour que la tabulation annonce le statut comme dans le graphe. Pour un workflow, le statut est déjà dans le `summary`.
- Une dépendance présente plusieurs fois porte son statut à chaque occurrence.

## Détail

Même contenu dans le graphe et la liste : la phrase d'état (« Analysé. », « Non analysé : {cause}. » ou celle de l'image), puis « Appelé par » et « Appelle » avec les règles de « Dépendances omises ». La phrase de dépendances omises est en `--color-warning`. Aucun bouton ajouté.

## Avertissement « Résultat partiel »

Mêmes conditions d'affichage, même place (au-dessus des onglets, donc commun au graphe et à la liste). Contenu, dans cet ordre :

1. La phrase de compte, inchangée (« {n} éléments n'ont pas… », ou « D'autres références peuvent manquer. »).
2. Une liste `<ul>` : une ligne par limitation présente, toujours visible (pas de repli).
3. « Nouvelle analyse possible après {time}. » si le quota est en cause.

Les phrases « Le quota GitHub a été atteint pendant l'analyse. » et « Une limite d'analyse a été atteinte. » disparaissent.

### Lignes, dans cet ordre
Forme : « {libellé} : {n} nœud(s) » / « {label}: {n} node(s) », avec les pluriels existants. Sans nœud concerné, le libellé seul.

| Ligne | Présente si | Français | English | Compte |
|---|---|---|---|---|
| 1 | quota (borne ou nœud) | Quota GitHub atteint | GitHub quota reached | si nœuds |
| 2 | profondeur | Profondeur maximale atteinte | Maximum depth reached | si nœuds |
| 3 | requêtes | Nombre maximal de requêtes atteint | Maximum number of requests reached | si nœuds |
| 4 | durée | Durée maximale dépassée | Time limit exceeded | si nœuds |
| 5 | borne de nœuds | Nombre maximal de nœuds atteint | Maximum number of nodes reached | non |
| 6 | borne de liens | Nombre maximal de liens atteint | Maximum number of links reached | non |
| 7 | borne de workflows | Nombre maximal de workflows atteint | Maximum number of workflows reached | non |
| 8 | borne inconnue du front | Autre limite d'analyse atteinte | Another analysis limit reached | non |
| 9 à 16 | causes de nœuds, dans l'ordre du tableau des statuts, du dépôt inaccessible à la référence non reconnue | la cause, avec une majuscule | idem | toujours |
| 17 | cause de nœud inconnue | Cause inconnue | Unknown reason | toujours |
| 18 | au moins un nœud marqué | Dépendances omises | Dependencies omitted | toujours |
| 19 | workflows ou dépendances omis sans nœud | Omis, sans nœud : {n} élément(s) | Left out, with no node: {n} item(s) | total des deux |

- Plusieurs valeurs inconnues d'une même famille ne font qu'une ligne.
- Les images de conteneur ne figurent jamais.
- Ligne 19 : {n} = `summary.omitted.entrypoints` + `summary.omitted.dependencies`. Quand `summary.omitted.dependencies` vaut 1000, qui signifie « 1000 ou plus » (le seuil porte sur ce champ, pas sur le total), écrire « au moins {n} éléments » / « at least {n} items ».
- Le front compte les nœuds par cause à partir de `nodes`, complet, jamais à partir de `issues`. Ces comptes peuvent être inférieurs à `{n}`, qui inclut les éléments sans nœud (ligne 19).

## Annonces et noms accessibles

| Emplacement | Contenu |
|---|---|
| Nom d'un nœud | inchangé, avec la nouvelle cause ou « analysé, dépendances omises » à la place de l'état |
| Annonce de sélection (graphe et liste) | « {name} sélectionné, {état}. » avec le même état |
| Annonce de fin d'analyse | inchangée (workflows, non analysés, « Résultat partiel. ») : le détail des causes se lit dans l'avertissement |
| Avertissement | titre `h2`, liste réelle ; pas de région vivante |

## Contraste (WCAG 2.2 AA)

Calculé sur les jetons, non mesuré dans le navigateur. Aucun nouveau jeton.

| Usage | Clair | Sombre | Seuil |
|---|---|---|---|
| Statut et marque `--color-warning` sur `--color-background` | 7,1:1 | 13,1:1 | 4,5:1 (texte), 3:1 (forme) |
| `--color-warning` sur `--color-warning-subtle` (titre de l'avertissement) | 6,8:1 | 10,2:1 | 4,5:1 |
| `--color-foreground` sur `--color-warning-subtle` (liste) | 17:1 | 13,4:1 | 4,5:1 |
| Signe `--color-background` dans la marque | 7,1:1 | 13,1:1 | 3:1 |

Aucune information ne repose sur la couleur seule : texte, forme de la marque, style et épaisseur du contour.

## Correspondance avec le contrat 0.7.0 (PR #53)

| Situation de ce document | Valeur d'API |
|---|---|
| Dépôt inaccessible | nœud : `reason` = `repository_not_found` ; racine : `404 repository_not_found` |
| Version absente | `ref_not_found` |
| Fichier absent | `file_not_found` |
| Accès refusé par GitHub | nœud : `access_denied` ; racine : `502 provider_access_denied` |
| Fichier illisible, YAML invalide, fichier trop volumineux, référence non reconnue | `unreadable`, `parse_error`, `file_too_large`, `invalid_reference` |
| Arrêts (quota, profondeur, requêtes, durée) | `quota_exhausted`, `depth_limit`, `request_limit`, `timeout` |
| Image de conteneur non suivie | `not_followed` |
| Bornes de nœuds, de liens, de workflows | `truncationCauses` : `node_limit`, `edge_limit`, `entrypoint_limit` |
| Dépendances omises sur un nœud | `Node.omittedEdges` (présent sur un nœud `analyzed` concerné) |
| Omis, sans nœud | `summary.omitted.entrypoints` et `summary.omitted.dependencies` |

`not_found` disparaît du contrat.

## Besoins de données (pour le contrat)

1. Sur un nœud, quatre causes distinctes : dépôt inaccessible, version absente, fichier absent, accès refusé.
2. À la racine, une erreur « accès refusé » distincte de la réponse inattendue, et le dépôt inaccessible.
3. Sur un nœud analysé, l'indication que certaines de ses dépendances sont omises. Le front ne peut pas la déduire : `summary.omitted` est global.
4. Les bornes atteintes, déjà fournies.

## Scénarios de tests UI

1. Un nœud par situation du tableau des statuts : statut court (graphe, liste), phrase du détail, nom accessible, annonce, dans les deux langues.
2. « inexistant ou privé » absent de tout écran qui ne contient pas de dépôt inaccessible.
3. Racine : dépôt inaccessible et accès refusé, textes distincts, URL conservée, focus sur le titre.
4. Cause de nœud et borne inconnues : textes génériques, aucun code affiché.
5. Avertissement : une ligne par limitation, ordre et comptes ; borne sans nœud ; plusieurs bornes ; omis sans nœud ; singulier et pluriel.
6. Dépendances omises : marque dans le graphe et la liste, phrase du détail, « aucun affiché », compte « affichées ».
7. Nœud non analysé : « Appelle : inconnu » ; point d'entrée sans compte de dépendances.
8. Point d'entrée non analysé : contour tireté de 3 px et triangle, différent du point d'entrée analysé.
9. Zoom 0,4 et 0,59 : triangle et rond visibles et agrandis, texte du statut masqué ; en thèmes clair et sombre.
10. Image de conteneur : aucune marque, absente de l'avertissement, résultat non partiel si elle est seule.
11. Liste : le bouton d'une dépendance a la ligne de faits pour description.
12. 320 px, deux langues : libellés longs à la ligne, sans troncature ni défilement horizontal ; nœuds sans chevauchement.

## Non vérifié

- Aucun test avec des utilisateurs ni un lecteur d'écran ; textes anglais non relus par un anglophone.
- Lisibilité de la marque au zoom 0,4 sur appareil réel ; chevauchement possible avec un lien ou un nœud voisin, la disposition de Figma étant dessinée à la main.
- Longueur de l'avertissement quand beaucoup de lignes se cumulent sur petit écran (il repousse le graphe).
- Écrans 36 et 38 : le point d'entrée non analysé affiche encore « 0 dépendance directe », à retirer (limite d'appels Figma atteinte). Le texte ci-dessus fait foi.
- Écrans relus par capture seulement ; pas de version sombre ; l'écran 35 est un extrait sans les commandes ; liens atténués approchés par une opacité.
