# 0004 — Récupération des workflows : API GitHub et sécurité

## Contexte
Il faut lire des fichiers de dépôts publics à partir d'une URL saisie par un inconnu, avec un quota partagé par tout le service. Chiffres vérifiés le 2026-12-05 (voir `docs/veille/2026-12.md`) : 60 requêtes/h par IP sans authentification, 5 000/h avec un jeton personnel ; 100 requêtes simultanées et 900 points/min par point d'accès REST en limites secondaires.

## Décision

> Les points marqués **(#35)** et **(#36)** décrivent la tranche 3 du back, dans des PR **non mergées** au 2026-12-07 : `main` ne les applique pas encore.

### API
API REST, en-tête `X-GitHub-Api-Version: 2026-03-10` (sans en-tête, GitHub applique `2022-11-28`), `User-Agent` générique du service, sans donnée personnelle.

| Besoin | Requête | Coût |
|---|---|---|
| Dépôt public ? branche par défaut | `GET /repos/{o}/{r}` | 1 par dépôt |
| Version vers SHA | `GET /repos/{o}/{r}/commits/refs/tags/{ref}` puis, si absent, `commits/refs/heads/{ref}` (`application/vnd.github.sha`) (#35) | 1 pour un tag, 2 pour une branche ; 1 pour un SHA de 40 hexadécimaux, une forme longue `refs/…` et la branche par défaut |
| Liste des workflows | `GET /repos/{o}/{r}/contents/.github/workflows?ref={sha}` | 1 |
| Contenu d'un fichier | `GET /repos/{o}/{r}/contents/{chemin}?ref={sha}` (`application/vnd.github.raw+json`) | 1 par fichier, 2 si `action.yml` est absent |

Seuls les fichiers `.yml` et `.yaml` directement dans `.github/workflows` sont des points d'entrée (liens symboliques listés compris).

**Tag avant branche.** GitHub Actions donne la priorité au tag, et la priorité de `commits/{ref}` sans préfixe n'est pas documentée : les deux espaces sont donc interrogés explicitement, sous leur forme longue (#35). La forme courte `commits/tags/{ref}` répond `422` à un tag annoté (constaté par `dev-back` sur l'API réelle) : sur `main`, une référence comme `github/codeql-action@v4` est rendue `not_found`. Une ref écrite en forme longue (`@refs/heads/…`, `@refs/tags/…`) est résolue telle quelle (#35).

**Dépôt public sans aucun commit** : la branche par défaut ne se résout pas, la réponse est `no_workflows`.

Vérifications faites par le client HTTP :
- le dépôt est public : `private: false` **et** `visibility: public`, les deux champs étant exigés, sinon `repository_not_found` ou nœud `failed` `not_found` ;
- le SHA rendu par `commits/{ref}` est de 40 caractères hexadécimaux (format actuel de GitHub, à relire s'il change), faute de quoi la lecture échoue (`provider_error` pour le dépôt analysé, nœud `unreadable` pour une référence) : il entre dans `source.revision` et dans les `url` ;
- `default_branch` est du texte non fiable : borné en longueur, sans caractère de contrôle, encodé segment par segment dans les requêtes ;
- l'espace de noms du dépôt analysé est le `full_name` rendu par `GET /repos`, pour que `source.name` soit la forme canonique ; pour un dépôt référencé, ce nom sert aux requêtes, l'identité du nœud gardant le nom déclaré (ADR 0003) ;
- la taille d'un fichier est revérifiée par le domaine (`file_too_large` au-delà de 512 Kio), même si le client réseau oublie sa propre borne.

Alternatives écartées :
- **GraphQL** : lirait plusieurs fichiers par requête, mais impose l'authentification et complique le code. À reconsidérer si le quota devient la limite réelle.
- **Archive ou `git clone`** : volume non maîtrisé pour quelques fichiers.
- **`raw.githubusercontent.com`** : second hôte, aux limites absentes de la documentation REST consultée.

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
- `403` ou `429` avec `x-ratelimit-remaining: 0`, ou `retry-after`, ou message de limite secondaire : arrêt immédiat des appels jusqu'à l'échéance (`x-ratelimit-reset` ou `retry-after`, sinon 60 s). Pas de nouvelle tentative dans la requête en cours. **Tout `429`** est traité comme un quota ; un `403` l'est avec ces en-têtes ou un corps mentionnant une limite de débit. Les autres `403` rendent la référence `failed`. L'attente est **plafonnée à 1 h**, pour qu'une échéance aberrante ne bloque pas le service ; une échéance absente ou passée vaut 60 s. Le blocage est partagé par toutes les analyses ; ce qui est en cache reste lisible. Quand GitHub annonce moins de 60 s, le client suit cette échéance ; le contrat exigeant un `Retry-After` de 60 au moins pour `provider_quota_exhausted`, la route relève la valeur de l'en-tête (#36).
- « Reçu » signifie lu, ou lu mais en `parse_error` (le contenu est arrivé). Un workflow racine `not_found`, `unreadable` ou `file_too_large` ne compte pas.
- Tant qu'aucun contenu de workflow racine n'a été reçu : erreur `provider_quota_exhausted` avec `Retry-After`.
- Dès qu'un workflow racine a été reçu, même un seul : graphe partiel, `truncated: true`, problème `quota_exhausted`, cause `quota_exhausted`, `quotaResetAt` toujours renseigné (échéance GitHub, ou 60 s à défaut). Les workflows racine et références restant à lire sont des nœuds `not_analyzed` avec `reason: quota_exhausted`.

### Délai par requête
Chaque requête est bornée par `min(10 s, temps restant avant l'échéance de l'analyse)`. Les deux dépassements ne se valent pas ([ADR 0005](0005-bornes-et-debit.md)) : les 10 s seules rendent la référence `failed` (`unreadable`) ; une requête coupée par l'échéance de l'analyse arrête le parcours (`timeout`, nœuds `not_analyzed`).

### Cache
En mémoire, borné en octets, partagé entre analyses, clés insensibles à la casse de `owner/repo` :

| Contenu | Taille | Durée |
|---|---|---|
| Fichier par (dépôt, SHA, chemin), immuable | 64 Mio | jusqu'à éviction |
| Absence d'un fichier à un commit | 2 Mio (#35) | 5 minutes (#35) |
| Visibilité et nom canonique d'un dépôt | 2 Mio | 5 minutes |
| Résolution d'une ref, réussie ou non | 2 Mio | 5 minutes (ref inexistante : #35) |
| Graphe d'une analyse, par dépôt ([ADR 0005](0005-bornes-et-debit.md)) | 32 Mio (#36) | 5 minutes |

Parmi les échecs, seules l'absence d'un fichier et une ref inexistante sont gardées, 5 minutes (#35). Le coût fixe d'une entrée est estimé, non mesuré.

Les requêtes conditionnelles (`ETag`) attendront une mesure : un `304` authentifié ne compte pas dans le quota primaire.

### Dépendances
`reqwest` 0.13 (HTTP), `serde-saphyr` 2 (YAML), `moka` 0.12 (cache). `serde_yaml` est abandonné. `octocrab` est écarté : quatre requêtes ne justifient pas un client complet, et on veut maîtriser les redirections.

## Conséquences
- Un secret à fournir et à renouveler en production.
- Le quota est commun à tous les visiteurs : environ 25 analyses/h dans le pire cas (200 requêtes chacune) sans cache.
- Un dépôt qui devient privé peut rester servi jusqu'à 10 minutes : un graphe gardé 5 minutes peut s'appuyer sur une visibilité vérifiée jusqu'à 5 minutes plus tôt.
- Les tests utilisent un faux serveur local. Un essai réel sans jeton a été fait par `dev-back` (#36) ; restent à vérifier contre GitHub : un jeton, le quota, un dépôt renommé, une ref contenant `/`, et une analyse complète après le correctif des tags.
- Un `401` (jeton expiré) est journalisé par un texte constant, sans le jeton (#35) ; la réponse reste `provider_error`.
