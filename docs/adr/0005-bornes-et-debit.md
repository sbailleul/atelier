# 0005 — Exécution de l'analyse, bornes et débit

## Contexte
Service public, sans compte, qui dépense un quota partagé. L'analyse doit être bornée et le débit limité (issue #8).

## Décision

### Exécution synchrone
`POST /api/analyses` répond avec le graphe complet ou partiel. Pas de file de tâches ni de base de données. `POST` car l'appel consomme du quota et ne doit pas être préchargé.

### Page de résultat
Son adresse est `/analyze?repo=<owner>/<repo>` (`%2F` équivaut à `/`). L'ouvrir directement, la recharger ou y revenir demande l'analyse ; le cache du serveur répond s'il le peut.
- Le front construit `https://github.com/<owner>/<repo>` à partir de `repo`, avec les règles de l'[ADR 0004](0004-recuperation-github.md).
- `repo` absent, répété ou invalide : écran « Adresse invalide », sans appel, champ vide (maquette #16). Ce n'est pas l'erreur de format de l'écran de saisie.
- Retour puis avant dans la même visite : un résultat déjà reçu est réaffiché sans nouvel appel. Une erreur n'est pas relancée automatiquement, quelle qu'elle soit. Les graphes coupés par quota ou délai n'étant pas en cache, les redemander consommerait.
- L'analyse est demandée par le navigateur une fois la page chargée, via une fonction serveur en `POST`. Jamais pendant le rendu serveur ni dans un `loader` de route : un préchargement de lien ou un robot sans JavaScript ne doit rien consommer.

### Fonction serveur du front
Le navigateur n'appelle pas le back. La fonction serveur rend au navigateur soit le graphe, soit un échec `{ status, code, retryAfter? }` : le statut HTTP du back et `Problem.code`, plus `retryAfter` en secondes. `retryAfter` n'est présent que si le back a envoyé `Retry-After`, soit `429` et les deux `503` (qui le portent toujours) ; il est absent des autres échecs. Si le back ne répond pas (délai d'appel dépassé, connexion refusée), l'échec n'a ni statut ni code. Elle ne relance jamais d'elle-même.

### Cache des résultats
- En mémoire, borné à 32 Mio de graphes sérialisés, clé `owner/repo` en minuscules (sans `.git`), durée de 5 minutes à partir de la fin de l'analyse.
- Seules les réponses `200` sont gardées, sauf les graphes coupés par `quota_exhausted` ou `timeout`, pour qu'une nouvelle tentative relance l'analyse. Les erreurs ne sont pas gardées.
- **Une réponse en cache ne compte ni dans la limite de débit ni dans le quota GitHub**, et n'occupe pas de place d'analyse : elle ne fait aucun appel à GitHub. Un client limité peut donc encore la lire.
- Ordre de traitement : validation de la requête, cache, place d'analyse, limite de débit, analyse. Une requête invalide, servie par le cache ou refusée (`busy`, `rate_limited`) ne consomme pas de jeton.
- **Une analyse admise consomme un jeton**, même si elle finit en erreur (`404`, `422`, `502`, `503 provider_quota_exhausted`, `504`).
- Pas de rafraîchissement forcé en V1. `generatedAt` donne l'âge du résultat.

### Annulation
« Annuler » n'interrompt **pas** l'analyse : il abandonne l'attente côté client seulement. Aucune relance automatique n'a lieu. Le back exécute l'analyse dans une tâche détachée de la connexion : elle va à son terme (30 s au plus), garde sa place jusque-là, reste comptée dans le débit et alimente le cache. L'interrompre demanderait de propager l'annulation du navigateur au serveur du front puis au back, pour au plus 30 s gagnées.

### Bornes
Valeurs initiales, constantes dans le code, à ajuster à l'usage.

| Borne | Valeur | Dépassement |
|---|---|---|
| Profondeur depuis un point d'entrée | 10 | `depth_limit` |
| Nœuds / liens | 300 / 1 000 | `node_limit` / `edge_limit` |
| Requêtes GitHub par analyse | 200 opérations, cache compris | `request_limit` |
| Workflows du dépôt racine | 100, par ordre alphabétique | `entrypoint_limit` |
| Taille d'un fichier | 512 Kio | `file_too_large` |
| YAML | profondeur 64, 20 000 nœuds, 1 000 alias | `parse_error` |
| Occurrences par lien | 20 | tronquées sans signalement |
| Problèmes dans la réponse | 100 | le dernier est `issue_limit` |
| Délai par requête GitHub | `min(10 s, temps restant)` | 10 s : référence `failed` (`unreadable`). Échéance de l'analyse : `not_analyzed` (`timeout`) |
| Échéance interne d'une analyse | 29 s | `timeout` : graphe partiel, ou `analysis_timeout` si rien n'est reçu |
| Délai de secours | 30 s | `analysis_timeout`, sans graphe |
| Lecture du corps de la requête entrante | 5 s | `400 invalid_request` |
| Corps de la requête entrante | 2 Kio, `Content-Type: application/json` exigé, champs inconnus refusés | `400 invalid_request` |

La profondeur 10 reprend la limite GitHub d'imbrication des workflows réutilisables. Une borne atteinte donne un graphe partiel (`200`, `truncated: true`), pas une erreur. Les nœuds non lus sont `not_analyzed` avec leur `reason` ; ce qui n'a pas de nœud est compté dans `summary.omitted` ([ADR 0003](0003-modele-de-graphe.md)). Exceptions, qui donnent `504` : aucun workflow racine reçu avant l'échéance interne de 29 s, ou délai de secours de 30 s déclenché.

### Comportement de l'analyse
Ce que le back fait aujourd'hui et que le contrat laissait implicite.
- **Profondeur 10** : les points d'entrée sont à la profondeur 0 ; une cible a la profondeur de sa source plus un. Un nœud à la profondeur 10 est créé, mais **pas lu** : `not_analyzed`, `depth_limit`, cause de troncature `depth_limit`, et ses propres cibles ne sont pas découvertes (ni nœuds, ni liens, ni compte dans `summary.omitted`). `missing` le compte.
- **`docker://` au niveau d'un job** : nœud `unknown`, `failed`, `invalid_reference` (ADR 0003). Dans une étape : nœud `container-image`.
- **Jeu de caractères** des chemins et refs lus dans un YAML : `[A-Za-z0-9._+-]` et `/` (ADR 0004). Ailleurs : `invalid_reference`.
- **`assumed`** d'un lien est vrai seulement si **toutes** ses occurrences reposent sur l'hypothèse ; un lien est unique par (`from`, `to`, `kind`).
- **Erreur ou graphe partiel au quota ou au délai** : erreur (`provider_quota_exhausted`, `analysis_timeout`) tant qu'aucun workflow racine n'a été « reçu », c'est-à-dire lu ou en `parse_error` ; graphe partiel dès qu'un l'a été (ADR 0004). La limite de requêtes n'est jamais une erreur : elle donne un graphe partiel. L'échéance (29 s) est vérifiée avant chaque lecture et borne chaque requête. Une requête coupée par elle donne le même résultat qu'une échéance constatée entre deux lectures : nœuds `not_analyzed` (`timeout`), jamais `failed`.
- **Borne de 200 requêtes** : elle compte les opérations demandées pendant l'analyse, **même servies par le cache partagé**, pour que le graphe ne dépende pas de l'état du cache. Ce que l'analyse a déjà demandé (même dépôt, même ref) n'est pas recompté ; les redirections s'ajoutent, même quand `GET /repos` échoue. Le quota GitHub réellement consommé peut donc être inférieur.
- **Politique des problèmes (`issues`)** : un par borne atteinte (même code que la cause de troncature), puis un par nœud `failed`, dans l'ordre de `nodes`, avec son `nodeId`. **Aucun** pour un nœud `not_analyzed` : sa cause est dans `Node.reason`. Au-delà de 100, le dernier est `issue_limit` et `summary` reste exact.
- **Délai de secours** : la même échéance interne (29 s) vaut pour le parcours et le client GitHub, et sert à rendre un graphe partiel proprement. Un délai de secours à 30 s enveloppe l'analyse ; s'il se déclenche (anomalie), la réponse est `analysis_timeout` (`504`) sans graphe, même si des workflows avaient été reçus.

### Débit
- Par client (hors réponses en cache) : 10 analyses par heure, rafale de 3. Au-delà : `429` avec `Retry-After` (secondes avant le prochain jeton). Compteurs en mémoire (crate `governor` 0.10), dans un cache borné à 10 000 clients, le moins récemment vu étant évincé, et oubliés après 20 minutes d'inactivité. La rafale étant reconstituée après 18 minutes, l'oubli ne change rien ; un client évincé parce que le cache est plein repart en revanche avec sa rafale.
- Global : 4 analyses simultanées ; la cinquième reçoit `503 busy` avec `Retry-After: 10`, sans file d'attente.
- Appels GitHub en série dans une analyse, donc 4 simultanés au plus. GitHub conseille la série stricte ; 4 reste loin de la limite de 100.

### Identité du client
Le front appelle le back depuis le serveur (ADR 0001) : le back ne voit que l'adresse du front.
- Le front transmet l'adresse du visiteur dans `X-Client-IP`, en écrasant toute valeur reçue du navigateur.
- Le back ne lit cet en-tête que si `TRUST_CLIENT_IP_HEADER=true` ; sinon, ou si l'en-tête est absent, multiple ou illisible, il utilise l'adresse de la connexion.
- Activer ce réglage suppose que **le back n'est pas joignable depuis Internet**.
- Le front lit l'adresse du visiteur dans l'en-tête que nomme `CLIENT_IP_HEADER` (README) ; sans cette variable, il transmet l'adresse de la connexion. En production, c'est `X-Real-IP`, écrasé par le mandataire ([ADR 0011](https://github.com/sbailleul/atelier/blob/main/docs/adr/0011-hebergement-et-mise-en-production.md)).
- IPv6 est regroupé par préfixe /64. L'adresse n'est ni conservée sur disque ni journalisée.

Le back répond en 30 s au plus après avoir reçu la requête entière. Sa lecture peut prendre jusqu'à 5 s avant cela : le pire cas est de **35 s**. Le délai d'appel du front vers `POST /api/analyses` garde une marge au-delà (40 s conseillées).

### Connexions
Le service borne ce que `axum::serve` ne borne pas (issue #38). Valeurs par défaut, réglables par l'environnement (`HEADER_TIMEOUT_SECS`, `MAX_CONNECTIONS`, README) ; une valeur qui n'est pas un entier strictement positif fait échouer le démarrage.
- **Réception des en-têtes : 10 s**, depuis l'ouverture de la connexion ou la fin de la réponse précédente. Passé ce délai, la connexion est fermée sans réponse. Cela protège des clients qui envoient les en-têtes au compte-gouttes (« slowloris ») et ferme aussi les connexions persistantes restées inactives. Ce délai précède les 5 s de lecture du corps : il ne change pas le pire cas de 35 s.
- **Connexions simultanées : 1 024**, toutes adresses confondues. La place est prise avant d'accepter : au plafond, le service n'accepte plus et les suivantes attendent dans la file d'écoute du système jusqu'à une place libre (ni refus, ni descripteur consommé). Le front, seul client attendu (ADR 0001), reste très en deçà ; la valeur protège les descripteurs, pas le débit.
- HTTP/1.1 seulement, comme avant (`axum` n'active pas HTTP/2 ici). Le plafond ne remplace pas les limites de débit et d'analyses : il borne les ressources du processus.
- Pas de plafond par adresse : derrière le front, toutes les connexions viennent de la même. Un plafond par adresse relève du mandataire de l'hébergement.

### Arrêt
Sur `SIGTERM`, le back cesse d'accepter et laisse 35 s aux requêtes en cours. Docker coupe à 10 s par défaut : le déploiement devra porter ce délai (`stop_grace_period` avec Compose). Une analyse détachée dont le client est parti n'est pas attendue.

## Conséquences
- Restes connus : une route inconnue et un `405` ne sont pas au format `Problem` ; appels GitHub anonymes tant que `GITHUB_TOKEN` n'est pas défini dans l'environnement de `compose.yaml` ; un seul seau de débit tant que `CLIENT_IP_HEADER` n'est pas renseigné (c'est le cas en développement : tous les visiteurs du front partagent la même limite).
- Pendant 5 minutes, recharger montre le même graphe, même si le dépôt a changé.
- Les réponses en cache ne sont pas limitées en débit : leur coût est local (mémoire, sérialisation).
- Une analyse annulée ou en erreur a consommé son jeton.
- Annuler puis relancer avant la fin de la première analyse en démarre une seconde, comptée elle aussi.
- Un navigateur automatisé qui ouvre l'adresse de résultat consomme comme un visiteur.
- Compteurs et caches perdus au redémarrage et non partagés : une seule instance du back. En avoir plusieurs demandera un autre ADR.
- Plusieurs visiteurs derrière la même adresse partagent leur limite.
- Une limite par adresse ne protège pas le quota contre un abus réparti ; les bornes globales ne font que le contenir.
