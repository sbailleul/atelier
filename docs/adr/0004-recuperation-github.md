# 0004 — Récupération des workflows : API GitHub et sécurité

## Contexte
Il faut lire des fichiers de dépôts publics à partir d'une URL saisie par un inconnu, avec un quota partagé par tout le service. Chiffres vérifiés le 2026-12-05 (voir `docs/veille/2026-12.md`) : 60 requêtes/h par IP sans authentification, 5 000/h avec un jeton personnel ; 100 requêtes simultanées et 900 points/min par point d'accès REST en limites secondaires.

## Décision

### API
API REST, en-tête `X-GitHub-Api-Version: 2026-03-10` (sans en-tête, GitHub applique `2022-11-28`), `User-Agent` générique du service, sans donnée personnelle.

| Besoin | Requête | Coût |
|---|---|---|
| Dépôt public ? branche par défaut | `GET /repos/{o}/{r}` | 1 par dépôt |
| Version vers SHA | `GET /repos/{o}/{r}/commits/{ref}` (`application/vnd.github.sha`) | 1 par couple dépôt, ref |
| Liste des workflows | `GET /repos/{o}/{r}/contents/.github/workflows?ref={sha}` | 1 |
| Contenu d'un fichier | `GET /repos/{o}/{r}/contents/{chemin}?ref={sha}` (`application/vnd.github.raw+json`) | 1 par fichier, 2 si `action.yml` est absent |

Seuls les fichiers `.yml` et `.yaml` directement dans `.github/workflows` sont des points d'entrée.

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
- Les `owner`, `repo`, `path` et `ref` lus dans un YAML sont tout aussi hostiles : mêmes règles, segments `.`, `..` ou vides refusés, caractères de contrôle refusés, encodage segment par segment. Une ref ne peut pas ajouter de paramètre de requête.
- Hôte constant `api.github.com`, HTTPS seulement. Aucune URL renvoyée par l'API n'est suivie (`download_url`, `git_url`, sous-modules).
- Redirections automatiques désactivées. Un dépôt renommé répond `301` : on la suit à la main, 3 fois au plus, uniquement vers `https://api.github.com`. La visibilité est revérifiée à l'arrivée.
- Corps des réponses lu en flux avec une taille maximale ; délai par requête.
- YAML analysé avec un budget (alias, ancres, profondeur, nœuds) contre les bombes. Aucun contenu n'est exécuté ni interpolé.
- Les noms issus des YAML sont du texte non fiable pour le front : pas de HTML brut ; les `url` des nœuds sont construites par le back, toujours en `https://github.com/`.

### Quota
- `403` ou `429` avec `x-ratelimit-remaining: 0`, ou `retry-after`, ou message de limite secondaire : arrêt immédiat des appels jusqu'à l'échéance (`x-ratelimit-reset` ou `retry-after`, sinon 60 s au moins). Pas de nouvelle tentative dans la requête en cours. Les autres `403` rendent la référence `failed`.
- Tant qu'aucun contenu de workflow racine n'a été reçu : erreur `provider_quota_exhausted` avec `Retry-After`.
- Dès qu'un workflow racine a été reçu, même un seul : graphe partiel, `truncated: true`, problème `quota_exhausted`, cause `quota_exhausted`, `quotaResetAt` toujours renseigné (échéance GitHub, ou 60 s à défaut). Les workflows racine et références restant à lire sont des nœuds `not_analyzed` avec `reason: quota_exhausted`.

### Cache
En mémoire, borné en octets, partagé entre analyses :
- contenu d'un fichier par (dépôt, SHA, chemin) : immuable ;
- visibilité d'un dépôt et résolution d'une ref : 5 minutes ;
- graphe d'une analyse, par dépôt : 5 minutes ([ADR 0005](0005-bornes-et-debit.md)).

Les requêtes conditionnelles (`ETag`) attendront une mesure : un `304` authentifié ne compte pas dans le quota primaire.

### Dépendances proposées
`reqwest` 0.13 (HTTP), `serde-saphyr` 2 (YAML), `moka` 0.12 (cache). `serde_yaml` est abandonné. `octocrab` est écarté : quatre requêtes ne justifient pas un client complet, et on veut maîtriser les redirections.

## Conséquences
- Un secret à fournir et à renouveler en production.
- Le quota est commun à tous les visiteurs : environ 25 analyses/h dans le pire cas (200 requêtes chacune) sans cache.
- Un dépôt qui devient privé peut rester servi jusqu'à 10 minutes : un graphe gardé 5 minutes peut s'appuyer sur une visibilité vérifiée jusqu'à 5 minutes plus tôt.
- À vérifier par des tests à l'implémentation : encodage d'une ref contenant `/`, et priorité tag/branche de `commits/{ref}` (GitHub Actions donne la priorité au tag).
