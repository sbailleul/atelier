# 0004 — Récupération des workflows : API GitHub et sécurité

## Contexte
Il faut lire des fichiers de dépôts publics à partir d'une URL saisie par un inconnu, avec un quota partagé par tout le service. Chiffres vérifiés le 2026-12-05 (voir `docs/veille/2026-12.md`) : 60 requêtes/h par IP sans authentification, 5 000/h avec un jeton personnel ; 100 requêtes simultanées et 900 points/min par point d'accès REST en limites secondaires. Le comportement des réponses `401`, `403` et `404` a été relu le 2026-12-09 pour l'issue #49, qui demande de signaler la cause de chaque lecture impossible.

## Décision

### API
API REST, en-tête `X-GitHub-Api-Version: 2026-03-10` (sans en-tête, GitHub applique `2022-11-28`), `User-Agent` générique du service, sans donnée personnelle.

| Besoin | Requête | Coût |
|---|---|---|
| Dépôt public ? branche par défaut | `GET /repos/{o}/{r}` | 1 par dépôt |
| Version vers SHA | `GET /repos/{o}/{r}/commits/refs/tags/{ref}` puis, si absent, `commits/refs/heads/{ref}` (`application/vnd.github.sha`) | 1 pour un tag, 2 pour une branche ; 1 pour un SHA de 40 hexadécimaux, une forme longue `refs/heads/…` ou `refs/tags/…` et la branche par défaut |
| Liste des workflows | `GET /repos/{o}/{r}/contents/.github/workflows?ref={sha}` | 1 |
| Contenu d'un fichier | `GET /repos/{o}/{r}/contents/{chemin}?ref={sha}` (`application/vnd.github.raw+json`) | 1 par fichier, 2 si `action.yml` est absent |

Seuls les fichiers `.yml` et `.yaml` directement dans `.github/workflows` sont des points d'entrée (liens symboliques listés compris).

**Tag avant branche.** GitHub Actions donne la priorité au tag, et la priorité de `commits/{ref}` sans préfixe n'est pas documentée : les deux espaces sont donc interrogés explicitement, sous leur forme longue. La forme courte `commits/tags/{ref}` n'est pas utilisée : elle répond `422` à un tag annoté (constaté par `dev-back` sur l'API réelle). Seules les formes longues `@refs/heads/…` et `@refs/tags/…` sont résolues telles quelles ; toute autre ref, même commençant par `refs/`, est cherchée comme un nom de tag puis de branche.

**Dépôt public sans aucun commit** : la branche par défaut ne se résout pas, la réponse est `no_workflows`.

Vérifications faites par le client HTTP :
- le dépôt est public : `private: false` **et** `visibility: public`, les deux champs étant exigés, sinon `repository_not_found` (erreur de la racine ou `reason` du nœud) ;
- le SHA rendu par `commits/{ref}` est de 40 caractères hexadécimaux (format actuel de GitHub, à relire s'il change), faute de quoi la lecture échoue (`provider_error` pour le dépôt analysé, nœud `unreadable` pour une référence) : il entre dans `source.revision` et dans les `url` ;
- `default_branch` est du texte non fiable : borné en longueur, sans caractère de contrôle, encodé segment par segment dans les requêtes ;
- l'espace de noms du dépôt analysé est le `full_name` rendu par `GET /repos`, pour que `source.name` soit la forme canonique ; pour un dépôt référencé, ce nom sert aux requêtes, l'identité du nœud gardant le nom déclaré (ADR 0003) ;
- la taille d'un fichier est revérifiée par le domaine (`file_too_large` au-delà de 512 Kio), même si le client réseau oublie sa propre borne.

Alternatives écartées :
- **GraphQL** : lirait plusieurs fichiers par requête, mais impose l'authentification et complique le code. À reconsidérer si le quota devient la limite réelle.
- **Archive ou `git clone`** : volume non maîtrisé pour quelques fichiers.
- **`raw.githubusercontent.com`** : second hôte, aux limites absentes de la documentation REST consultée.

### Causes d'une lecture impossible
Une référence se lit en trois étapes, toujours dans cet ordre : dépôt, ref vers SHA, fichier. La cause découle de l'étape qui échoue.

| Étape en échec | Réponse de GitHub | Nœud (`failed`) | Dépôt analysé |
|---|---|---|---|
| Dépôt | `404`, ou dépôt non public | `repository_not_found` | `404 repository_not_found` |
| Ref vers SHA (dépôt public) | `404`, `409` ou `422`, tag puis branche | `ref_not_found` | `422 no_workflows` (dépôt sans commit) |
| Fichier (commit trouvé) | `404`, `action.yml` puis `action.yaml` pour une action | `file_not_found` | liste des workflows absente : `422 no_workflows` |
| Toute étape | `403` hors quota | `access_denied` | `502 provider_access_denied` |
| Toute étape | `401` | analyse interrompue | `502 provider_error` |
| Toute étape | quota (voir « Quota ») | `not_analyzed`, `quota_exhausted` | `503 provider_quota_exhausted` ou graphe partiel |
| Toute étape | autre réponse, redirection non suivie, délai de 10 s | `unreadable` | `502 provider_error` |

La colonne « Dépôt analysé » vaut pour son ouverture (dépôt, branche par défaut, liste des workflows). Un workflow racine listé mais illisible ensuite est un nœud, avec les mêmes causes que les autres.

**Coût : aucune requête de plus.** Les trois étapes existaient et leurs échecs étaient confondus après coup. Par référence : dépôt inaccessible, 1 requête (plus les redirections) ; ref introuvable, le dépôt puis 2 (tag, branche), soit 3, ou 2 en tout pour un SHA ou une forme longue ; fichier introuvable, le dépôt et la ref, puis 1 (workflow) ou 2 (action). Les bornes de l'[ADR 0005](0005-bornes-et-debit.md) ne changent pas.

**Dépôt privé, interne ou inexistant : même réponse.**
- La première garantie est le jeton, sans accès à aucun dépôt privé : GitHub documente un `404` plutôt qu'un `403` pour ne pas confirmer l'existence d'un dépôt privé.
- La seconde est la vérification de visibilité : un dépôt rendu quand même par l'API, mais non public, est traité comme un `404`, avant tout autre contrôle sur le nom ou la branche.
- Même `code`, même statut HTTP, même `reason`, mêmes champs de nœud (jamais de `version.resolved`), une seule requête `GET /repos`, aucune ref ni fichier demandé, rien dans le cache partagé.
- `ref_not_found` et `file_not_found` ne sont donc émis que pour un dépôt dont la visibilité publique a été constatée (au plus 5 minutes avant, par le cache).
- `access_denied` relaie un refus de GitHub. Aucun texte n'en déduit que le dépôt existe ou qu'il est privé.

**`401` : le jeton du service, pas le dépôt.** L'analyse échoue en `502 provider_error`, même si des fichiers ont déjà été lus : aucun nœud ne porte ce refus et aucun graphe partiel n'est rendu. Le client ne fait alors plus d'appel pendant 60 s, toutes analyses confondues (ce qui est en cache reste lisible) : GitHub documente qu'après plusieurs identifiants invalides il répond temporairement `403` à toute authentification, ce qui passerait pour `access_denied`.

Une analyse qui a besoin d'un appel pendant cette pause reçoit elle aussi `502 provider_error`, jamais un quota : ni `provider_quota_exhausted`, ni nœud `quota_exhausted`, ni `quotaResetAt`. Le blocage partagé du code actuel rend toujours `QuotaExhausted` et ne peut pas servir tel quel. `dev-back` devra retenir la pause du `401` à part (ou avec sa cause), l'examiner avant celle du quota, et rendre une erreur distincte qui interrompt l'analyse en `provider_error`, qu'un workflow racine ait été reçu ou non.

Écarté : un graphe partiel avec une cause « service indisponible », qui ajoute des valeurs et des textes pour un cas attendu dès la première requête (jeton expiré ou révoqué).

### Authentification
- Côté serveur uniquement : jeton lu dans la variable `GITHUB_TOKEN` du back. Jamais transmis au front, jamais journalisé, jamais dans le dépôt.
- Jeton personnel à grain fin, accès « dépôts publics » seulement, **aucune permission ajoutée**, avec expiration.
- Sans jeton, le back démarre et avertit : utilisable en développement (60/h).
- Une GitHub App est écartée pour la V1 : plus de configuration pour le même quota de base.

### Dépôts privés
Défense en profondeur, même avec un jeton limité au public : chaque dépôt, racine ou référencé, est vérifié (`private: false` et `visibility: public`) avant toute lecture. Un dépôt privé reçoit la même réponse qu'un dépôt inexistant.

### SSRF et entrées hostiles
L'URL saisie n'est **jamais** appelée.
- Seule forme acceptée : `https://github.com/{owner}/{repo}`, avec `/` final ou `.git` facultatifs, 200 caractères au plus. Refus de tout autre schéma, hôte, port, identifiants, requête ou fragment.
- `owner` : `[A-Za-z0-9-]{1,39}` ; `repo` : `[A-Za-z0-9._-]{1,100}`, hors `.` et `..`.
- Les `owner`, `repo`, `path` et `ref` lus dans un YAML sont tout aussi hostiles : mêmes règles, segments `.`, `..` ou vides refusés, caractères de contrôle refusés. Une ref ne peut pas ajouter de paramètre de requête.
- **Retenu** : un chemin ou une `ref` lus dans un YAML ne contiennent que `[A-Za-z0-9._+-]` et `/` (`..` interdit dans une ref). Au-delà, la référence est refusée : nœud `unknown`, `invalid_reference`, sans aucune requête. Une vraie ref hors de ce jeu apparaît donc comme référence invalide, visible et jamais silencieuse.
- **Nom d'un fichier de workflow du dépôt analysé** : ces noms viennent de la liste de GitHub, pas d'un YAML. GitHub acceptant espaces et Unicode, ils ne sont pas soumis au jeu de caractères : le client les encode segment par segment (RFC 3986), le nœud garde le chemin brut (texte non fiable, libellé tronqué à 200 caractères) et une `url` encodée.
- Hôte constant `api.github.com`, HTTPS seulement. Aucune URL renvoyée par l'API n'est suivie (`download_url`, `git_url`, sous-modules).
- Redirections automatiques désactivées. Elles ne sont suivies, à la main, que pour `GET /repos` (un dépôt renommé répond `301`) : 3 au plus, vers la même origine et sans identifiants ; la visibilité est lue sur la réponse d'arrivée, et les lectures suivantes utilisent le nom canonique. Une redirection sur toute autre requête rend la lecture illisible (`unreadable`, ou `provider_error` pour le dépôt analysé).
- Corps des réponses lu en flux avec une taille maximale ; délai par requête.
- YAML analysé avec un budget (alias, ancres, profondeur, nœuds) contre les bombes. Aucun contenu n'est exécuté ni interpolé.
- Les noms issus des YAML sont du texte non fiable pour le front : pas de HTML brut ; les `url` des nœuds sont construites par le back, toujours en `https://github.com/`.

### Quota
- `403` ou `429` avec `x-ratelimit-remaining: 0`, ou `retry-after`, ou message de limite secondaire : arrêt immédiat des appels jusqu'à l'échéance (`x-ratelimit-reset` ou `retry-after`, sinon 60 s). Pas de nouvelle tentative dans la requête en cours. **Tout `429`** est traité comme un quota ; un `403` l'est avec ces en-têtes ou un corps mentionnant une limite de débit. Les autres `403` sont un refus d'accès (`access_denied`, voir plus haut) : ils ne bloquent pas les appels suivants. Le quota est examiné en premier, limites secondaires comprises, et l'emporte dès qu'un de ces indices est présent. L'attente est **plafonnée à 1 h**, pour qu'une échéance aberrante ne bloque pas le service ; une échéance absente ou passée vaut 60 s. Le blocage est partagé par toutes les analyses ; ce qui est en cache reste lisible. Quand GitHub annonce moins de 60 s, le client suit cette échéance ; le contrat exigeant un `Retry-After` de 60 au moins pour `provider_quota_exhausted`, la route relève la valeur de l'en-tête.
- « Reçu » signifie lu, ou lu mais en `parse_error` (le contenu est arrivé). Un workflow racine en échec pour une autre cause que `parse_error` ne compte pas.
- Tant qu'aucun contenu de workflow racine n'a été reçu : erreur `provider_quota_exhausted` avec `Retry-After`.
- Dès qu'un workflow racine a été reçu, même un seul : graphe partiel, `truncated: true`, problème `quota_exhausted`, cause `quota_exhausted`, `quotaResetAt` toujours renseigné (échéance GitHub, ou 60 s à défaut). Les workflows racine et références restant à lire sont des nœuds `not_analyzed` avec `reason: quota_exhausted`.

### Délai par requête
Chaque requête est bornée par `min(10 s, temps restant avant l'échéance de l'analyse)`. Les deux dépassements ne se valent pas ([ADR 0005](0005-bornes-et-debit.md)) : les 10 s seules rendent la référence `failed` (`unreadable`) ; une requête coupée par l'échéance de l'analyse arrête le parcours (`timeout`, nœuds `not_analyzed`).

### Cache
En mémoire, borné en octets, partagé entre analyses, clés insensibles à la casse de `owner/repo` :

| Contenu | Taille | Durée |
|---|---|---|
| Fichier par (dépôt, SHA, chemin), immuable | 64 Mio | jusqu'à éviction |
| Absence d'un fichier à un commit | 2 Mio | 5 minutes |
| Visibilité et nom canonique d'un dépôt | 2 Mio | 5 minutes |
| Résolution d'une ref, réussie ou non | 2 Mio | 5 minutes |
| Graphe d'une analyse, par dépôt ([ADR 0005](0005-bornes-et-debit.md)) | 32 Mio | 5 minutes |

Le coût fixe d'une entrée est estimé, non mesuré.

Par cause d'échec :

| Cause | Gardée d'une analyse à l'autre |
|---|---|
| `ref_not_found`, `file_not_found` | oui, 5 minutes |
| `repository_not_found`, `access_denied`, `unreadable` | non ; pendant l'analyse en cours, un échec sur le dépôt ou la ref n'est pas redemandé |
| `quota_exhausted` | blocage partagé jusqu'à l'échéance, 1 h au plus |
| `401` | blocage partagé de 60 s |

Le cache des graphes ([ADR 0005](0005-bornes-et-debit.md)) ne change pas : un graphe `200` contenant des nœuds `failed`, quelle que soit leur cause, est gardé 5 minutes (sauf coupure par quota ou délai) ; une erreur ne l'est jamais.

Les requêtes conditionnelles (`ETag`) attendront une mesure : un `304` authentifié ne compte pas dans le quota primaire.

### Dépendances
`reqwest` 0.13 (HTTP), `serde-saphyr` 2 (YAML), `moka` 0.12 (cache). `serde_yaml` est abandonné. `octocrab` est écarté : quatre requêtes ne justifient pas un client complet, et on veut maîtriser les redirections.

## Conséquences
- Un secret à fournir et à renouveler en production.
- Le quota est commun à tous les visiteurs : environ 25 analyses/h dans le pire cas (200 requêtes chacune) sans cache.
- Un dépôt qui devient privé peut rester servi jusqu'à 10 minutes : un graphe gardé 5 minutes peut s'appuyer sur une visibilité vérifiée jusqu'à 5 minutes plus tôt. Pendant ce délai, une ref ou un fichier pas encore lu peut y être dit introuvable.
- Une ref ou un fichier créé après un échec reste dit introuvable jusqu'à 5 minutes.
- GitHub documente aussi le `422` de `commits/{ref}` pour un point d'accès sollicité abusivement : ce cas serait pris pour `ref_not_found`.
- Un dépôt renommé coûte ses redirections même quand sa lecture finit en `repository_not_found` ([ADR 0005](0005-bornes-et-debit.md)) : la réponse reste la même.
- Non vérifié contre GitHub : qu'aucun `403` ne soit rendu pour un dépôt privé là où un dépôt inexistant reçoit `404` ; que toute limite secondaire porte l'un des indices cherchés ; le statut rendu pour un fichier de plus de 100 Mo.
- Les tests utilisent un faux serveur local. Un essai réel sans jeton a été fait par `dev-back` ; restent à vérifier contre GitHub : un jeton, le quota, un dépôt renommé, une ref contenant `/`, et une analyse complète après le correctif des tags.
- Un `401` (jeton expiré) est journalisé par un texte constant, sans le jeton.
