# 0003 — Modèle de graphe indépendant du fournisseur

## Contexte
La V1 (issue #8) ne lit que les workflows GitHub, mais le cadrage prévoit d'autres sources (appels entre API, dépendances fonctionnelles). Le contrat ne doit pas obliger à tout refaire à la deuxième source.

## Décision
Le graphe est un document autonome : `schemaVersion`, `source`, `generatedAt`, `nodes`, `edges`, `issues`, `truncated`, `truncationCauses`, `summary` et, après une coupure par quota, `quotaResetAt`. `source` donne la branche analysée et son commit. Le schéma exact est dans `docs/api/openapi.yaml`.

### Nœuds
- `id` : chaîne opaque, unique dans le document, dérivée de l'identité du nœud (voir plus bas ; en pratique une empreinte SHA-256 tronquée à 128 bits, préfixée `n` pour un nœud et `e` pour un lien, dont le client ne dépend pas) : identique d'une analyse à l'autre tant que le nœud existe, même si le commit a changé. Le client ne l'analyse pas.
- `kind` : chaîne ouverte. Valeurs V1 : `workflow`, `action`, `container-image`, `unknown`.
- `name`, `namespace` (ici `owner/repo`), `path`, `url` (page à ouvrir).
- `version` : `requested` (le `@ref` tel qu'écrit), `resolved` (SHA du commit lu).
- `entrypoint` : vrai pour les workflows du dépôt analysé.
- `status` : `analyzed`, `not_analyzed` (jamais lu) ou `failed` (lecture ou interprétation impossible).
- `reason` : cause, obligatoire dès que `status` n'est pas `analyzed`.
- `omittedEdges` : nombre de liens sortants du nœud absents du document ; absent s'il n'y en a pas (voir plus bas).

| `status` | `reason` |
|---|---|
| `failed` | `invalid_reference`, `repository_not_found`, `ref_not_found`, `file_not_found`, `access_denied`, `unreadable`, `parse_error`, `file_too_large` |
| `not_analyzed` | `depth_limit`, `request_limit`, `timeout`, `quota_exhausted`, `not_followed` (image) |

Les valeurs décrivent une situation, sans rien de propre à GitHub. Leur attribution est dans l'[ADR 0004](0004-recuperation-github.md). `repository_not_found` reprend le code d'erreur de la racine : même situation, même nom. Avec `ref_not_found` et `file_not_found`, elle remplace `not_found`, qui couvrait ces trois cas (contrat 0.7.0, issue #49). `access_denied` n'est pas une borne : elle n'entre pas dans `truncationCauses`.

La cause est portée par le nœud plutôt que déduite de `issues` : cette liste est plafonnée et son `nodeId` facultatif. Garantir un problème par nœud obligerait à lever le plafond.

`truncationCauses` liste de la même façon les bornes atteintes : `quota_exhausted`, `timeout`, `depth_limit`, `node_limit`, `edge_limit`, `entrypoint_limit`, `request_limit`. Vide si et seulement si `truncated` est faux, cumulable. Le front n'a rien à déduire de `issues`. `issue_limit` n'en fait pas partie : le plafond des problèmes ne retire rien du graphe, `summary` reste exact. `quotaResetAt` est toujours présent avec `quota_exhausted`.

### Compteurs
`summary` est calculé par le serveur.
- `workflows` : nœuds `entrypoint`.
- `dependencies` : nœuds non `entrypoint`, donc uniques au sens de l'identité ci-dessous, images et nœuds `unknown` compris. `workflows + dependencies` égale le nombre de nœuds.
- `missing` : nœuds `failed` ou `not_analyzed` (hors `not_followed`), plus les points d'entrée et dépendances omis. C'est le `{n}` des références non analysées de l'interface.
- `omitted` : points d'entrée, dépendances et liens détectés mais absents du document à cause d'une borne. Les identités omises sont dédupliquées et leur compte plafonné à 1 000, pour borner la mémoire.

Un nœud compte une fois, quel que soit le nombre d'appels. Les liens omis n'entrent pas dans `missing`.

### Omissions par nœud
`summary.omitted` ne dit pas quel nœud est incomplet. Un nœud porte donc `omittedEdges` : ses liens sortants uniques (cible, type) absents de `edges`, que la cible n'ait pas de nœud (borne de nœuds) ou que la borne de liens soit atteinte. C'est le seul cas où un nœud `analyzed` a un résultat incomplet à cause d'une borne.

- Il se compte pendant la lecture du nœud, indépendamment du plafond de 1 000 des identités omises globales : un nœud incomplet est toujours marqué. Sa valeur est elle aussi plafonnée à 1 000.
- Ne marquent aucun nœud : les points d'entrée omis (aucun nœud d'origine), les occurrences tronquées (le lien est là) et la profondeur (le nœud non lu a déjà son `status`).

Un entier plutôt qu'un booléen : le nombre ne coûte rien à compter et reste disponible, même si la V1 marque le nœud sans l'afficher.

Écarté : la liste des cibles omises, qui contournerait les bornes.

### Ordre des nœuds
`nodes` suit le parcours en largeur depuis les points d'entrée : points d'entrée d'abord, par `path` croissant ; puis chaque niveau dans l'ordre de première découverte, les cibles d'un nœud étant visitées par `namespace`, `path` puis `version.requested` croissants. Le résultat ne dépend que du contenu lu : deux analyses des mêmes fichiers donnent le même ordre. Le front s'en sert pour l'ordre de la liste, du DOM et du clavier sans le recalculer.

### Liens
- `from`, `to`, `kind` (chaîne ouverte ; V1 : `calls` pour un workflow réutilisable, `uses` pour une action ou une image).
- `from` et `to` désignent toujours un nœud présent dans `nodes`. Un lien dont l'extrémité n'a pas de nœud est omis et compté dans `summary.omitted.edges`.
- Ordre : trié par position de `from` puis de `to` dans `nodes`.
- `occurrences` : emplacements de la déclaration (`jobs.build.steps[2]`). Un seul lien par triplet (`from`, `to`, `kind`).
- `assumed` : vrai si la cible repose sur une hypothèse (voir plus bas).

### Identité et cycles
Un nœud est identifié par (fournisseur, type `kind`, espace de noms, chemin, version demandée) ; pour une image de conteneur et un nœud `unknown`, par le type et le texte déclaré. Le type en fait partie, pour qu'un workflow et une action au même chemin ne se confondent jamais. La casse de `owner/repo` n'est pas normalisée : on montre ce qui est déclaré, donc `Actions/Checkout` et `actions/checkout` font deux nœuds. Une référence relative de job ou `$/` hérite, pour cette identité, de la version demandée du fichier qui la déclare : un workflow du dépôt analysé appelé localement est donc le même nœud que le point d'entrée, et deux fichiers lus à `@v4` et `@v5` donnent deux nœuds. `version.requested` porte cette version héritée, absente seulement pour le dépôt analysé. Un `./` d'étape vise toujours le dépôt analysé, sans héritage. Un nœud `unknown` est identifié par le texte déclaré, qui est aussi son `name`. `@v4` et `@v5` font deux nœuds ; deux noms qui pointent le même commit aussi, car on montre ce qui est déclaré. Un workflow du dépôt analysé appelé aussi par `owner/repo/...@main` apparaît donc deux fois : les deux contenus peuvent différer.

Le parcours est en largeur, chaque identité est lue une seule fois. Un cycle produit des liens normaux et ne relance aucune lecture. Il n'est pas signalé comme erreur.

### Résolution des références GitHub
| Déclaration | Cible |
|---|---|
| `owner/repo[/chemin]@ref` | dépôt et version indiqués |
| `$/chemin` (sans `@ref`) | même dépôt et même commit que le fichier qui déclare |
| `./chemin` au niveau d'un job | même dépôt et même commit que le fichier qui déclare |
| `./chemin` au niveau d'une étape | dépôt analysé, `assumed: true` |
| `docker://image` (dans une étape) | nœud `container-image`, jamais téléchargé |
| `docker://image` au niveau d'un job | nœud `unknown` en `failed`, problème `invalid_reference` (forme inconnue à cet endroit) |
| expression `${{ }}` ou forme inconnue | nœud `unknown` en `failed`, problème `invalid_reference` |

`./` dans une étape se résout par rapport à l'espace de travail du job, dont le contenu dépend de ce qui a été extrait : sans exécuter le workflow, on suppose le dépôt analysé.

Une action est lue dans `action.yml` puis `action.yaml`. Seules les actions `composite` (leurs `steps[*].uses`) et `docker` (image `docker://`) ont des dépendances. Les images de `container:` et `services:` sont hors périmètre.

### Dans le code
Les types du graphe et le parcours forment le domaine ; ils ne connaissent ni Axum ni GitHub. La lecture GitHub et l'interprétation du YAML sont dans un module à part qui dépend du domaine. Pas de système de plugins ni de trait « fournisseur » générique tant qu'il n'y a qu'une source ; seul l'accès réseau est derrière un trait, pour les tests.

## Conséquences
- Ajouter une source ajoute des valeurs de `kind` sans casser le contrat. Les clients doivent afficher un `kind` inconnu avec un style par défaut.
- Retirer ou changer le sens d'un champ incrémente `schemaVersion`. Les valeurs d'une liste ouverte n'en font pas partie tant qu'aucun document n'est conservé : le remplacement de `not_found` laisse `schemaVersion` à 1. À partir des instantanés (issue #10), une valeur retirée devra rester lisible.
- La liste et le graphe de l'issue #9 se construisent à partir des mêmes `nodes` et `edges`.
