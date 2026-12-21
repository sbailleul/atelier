# Essais réels sous charge (21 décembre 2026)

Issue [#38](https://github.com/sbailleul/chara/issues/38). Essais menés par `dev-back`, avec l'accord explicite du propriétaire, sur le site de production `https://chara.sbailleul.fr` (une instance sur Scaleway PLAY2-PICO, jeton GitHub en lecture seule). Bornes attendues : [ADR 0005](https://github.com/sbailleul/chara/blob/main/docs/adr/0005-bornes-et-debit.md), [ADR 0009](https://github.com/sbailleul/chara/blob/main/docs/adr/0009-instantanes-partageables.md), [ADR 0011](https://github.com/sbailleul/chara/blob/main/docs/adr/0011-hebergement-et-mise-en-production.md), [exploitation](exploitation.md).

## Résumé
- **Aucun 5xx, aucun crash, aucun délai d'attente dépassé** sur environ 1 900 requêtes. Toutes les réponses applicatives (fonction serveur du front) étaient des `200` ; les seules exceptions sont attendues : `/api/health` répond `404` sur le domaine public et la connexion lente est fermée sans réponse ; les refus de la limite de débit arrivent dans le corps de la fonction serveur du front (voir « Anomalies et constats »).
- Les bornes testées tiennent : rafale de 3 analyses, `429 rate_limited` avec `Retry-After` cohérent, `404 repository_not_found`, cache de 5 minutes, délai de réception des en-têtes de Caddy (10 s).
- Un résultat en cache répond en 30 ms (p50) seul, 150 ms à 50 requêtes concurrentes ; la page d'accueil reste à 20 à 130 ms pendant la charge.
- Une analyse à froid prend **6,7 à 11,6 s** pour de petits dépôts, même seule : c'est le seul point d'attention (marge de 2,5 fois sur les 29 s).
- **PLAY2-PICO : gabarit provisoire, à confirmer par le relevé `docker stats`** que seul le propriétaire peut faire ; rien dans ces mesures ne le contredit, mais la mémoire n'a pas été observée (voir « Gabarit »).

## Méthode
- Outils : `curl`, `xargs -P` et `bash` depuis un poste unique, une seule adresse source, sans en-tête d'adresse forgé ni rotation (le mandataire écrase `X-Real-IP` de toute façon). `python3` pour les percentiles. Pas de Docker, pas d'accès SSH au serveur.
- Surface atteinte : uniquement le domaine de production, uniquement par les routes que le navigateur utilise. Le back n'est pas joignable de l'extérieur (`/api/health` répond `404` côté front, c'est voulu) ; les analyses passent par la fonction serveur `POST /_serverFn/<id>` du front, avec ses en-têtes de protection CSRF (`x-tsr-serverFn`, `Origin`, `Sec-Fetch-Site: same-origin`), comme le fait le navigateur.
- Dépôts : publics, sauf deux dépôts privés du propriétaire, essayés dans la section « Dépôt privé, interne ou inexistant » (noms jamais consignés) : `actions/checkout` (charge en cache et lien), `actions/setup-node`, `actions/upload-artifact`, et un nom inexistant (`actions/chara-essai-inexistant`) pour le `404`.
- Garde-fous respectés : paliers progressifs de 1, 5, 20 puis 50 requêtes concurrentes ; total d'environ 1 900 requêtes (plafond fixé : 2 000) ; arrêt prévu dès un 5xx répété ou une latence soutenue supérieure à 10 s (non déclenché) ; **un seul lien de partage** créé (plafond fixé : 3) ; aucun scan de ports, aucun secret lu, une seule connexion lente.
- Mesure : `curl -w "%{http_code} %{time_total}"` par requête. Les latences incluent la poignée de main TLS (une connexion par requête, donc plus pénalisant qu'un navigateur qui réutilise la sienne). Les paliers étant courts, les percentiles ci-dessous sont à lire comme des ordres de grandeur.

## Résultats

### Analyse servie par le cache (`actions/checkout`, réponse de 20 Kio)
La réponse est servie par le cache de résultats : aucun appel à GitHub, aucun jeton consommé (ADR 0005).

| Palier (concurrence) | Requêtes | Codes | p50 | p95 | max | Débit approximatif |
|---|---|---|---|---|---|---|
| 1 | 30 | 200 : 30 | 29 ms | 32 ms | 53 ms | 23 req/s |
| 5 | 200 | 200 : 200 | 31 ms | 47 ms | 56 ms | 106 req/s |
| 20 | 300 | 200 : 300 | 73 ms | 122 ms | 227 ms | 212 req/s |
| 50 | 400 | 200 : 400 | 147 ms | 289 ms | 1 078 ms | 211 req/s |

Le débit mesuré plafonne autour de 210 req/s dès 20 de concurrence. Ce plafond n'est pas attribuable au serveur sans preuve : il peut venir du poste de test (un seul poste, `xargs` et `curl` avec une poignée de main TLS par requête). Au-delà de 20, la latence croît à peu près linéairement, sans erreur. Charge soutenue de 20 s à 5 requêtes par seconde (95 requêtes) : p50 35 ms, p95 61 ms, max 72 ms.

### Analyses à froid et rafale
| Essai | Résultat | Durée |
|---|---|---|
| `actions/checkout`, seule | `200`, graphe complet | 6,7 s |
| `actions/upload-artifact`, après recharge d'un jeton, seule | `200`, graphe complet | 11,6 s |
| Trois simultanées : `actions/setup-node`, un dépôt inexistant, `actions/upload-artifact` | `200` (11,3 s), `404 repository_not_found` (0,25 s), `429 rate_limited` (0,03 s) | 11,3 s au plus |

La rafale de 3 est exacte : une analyse avait déjà pris un jeton, deux autres ont été admises, la troisième concurrente a reçu `429`. Le `404` a consommé un jeton, comme l'ADR 0005 le prévoit. `Retry-After` : 324 s au premier refus, puis 293 s environ 21 s plus tard (cinq essais espacés d'une seconde : 293, 291, 290, 288, 287 s), 277 à 275 s une vingtaine de secondes après : décompte de 1 s par seconde écoulée, cohérent avec un jeton toutes les 6 minutes. Après environ 5,5 minutes, un jeton était revenu : l'analyse suivante a été admise, la deuxième immédiate (cache) servie.

### Refus de la limite de débit sous charge (`429`)
Dépôt non analysé, jeton épuisé : le refus intervient avant tout appel à GitHub.

| Palier (concurrence) | Requêtes | Codes | p50 | p95 | max |
|---|---|---|---|---|---|
| 1 (séquentiel) | 5 | `429` : 5 | 124 ms | 758 ms | 758 ms |
| 5 | 50 | `429` : 50 | 25 ms | 39 ms | 42 ms |
| 20 | 100 | `429` : 100 | 52 ms | 78 ms | 99 ms |
| 50 | 200 | `429` : 200 | 107 ms | 405 ms | 548 ms |

Aucune de ces 355 requêtes n'a débloqué d'analyse ni consommé de quota GitHub. Le refus est aussi peu coûteux qu'une réponse en cache.

### Le front reste réactif
Page d'accueil (`GET /`) interrogée toutes les 0,5 s pendant les paliers, plus deux charges dédiées de rendu serveur sans appel au back :

| Mesure | Requêtes | Codes | p50 | p95 | max |
|---|---|---|---|---|---|
| `GET /` pendant les paliers en cache (1 à 50) | 13 | 200 : 13 | 26 à 133 ms | 41 à 151 ms | 151 ms |
| `GET /` pendant la charge soutenue | 38 | 200 : 38 | 23 ms | 36 ms | 50 ms |
| `GET /` à 20 concurrents | 150 | 200 : 150 | 56 ms | 75 ms | 81 ms |
| `GET /analyze?repo=actions/checkout` à 20 concurrents (rendu seul, aucune analyse : ADR 0005) | 150 | 200 : 150 | 66 ms | 96 ms | 101 ms |

### Liens de partage (ADR 0009)
Un seul lien créé, sur l'analyse de `actions/checkout`.

| Essai | Résultat | Latence |
|---|---|---|
| Création | `200`, lien valable 90 jours | 30 ms |
| Seconde création de la même analyse | même lien rendu | 19 ms |
| Lecture, 4 fois | `200`, document complet | 24 à 35 ms |
| Lecture d'un identifiant inconnu bien formé | `snapshot_not_found` | 23 ms |
| Lecture, 100 requêtes à 10 de concurrence | `200` : 100 | p50 40 ms, p95 67 ms, max 79 ms |
| Entrées mal formées (analyse ou lien), validées par le front | erreur de validation, sans appel au back | 18 à 25 ms |

### Connexions lentes
Une connexion TLS a envoyé la moitié d'une requête (en-têtes non terminés) puis est restée silencieuse : Caddy l'a fermée sans réponse à **10,0 s**, comme prévu (`read_header 10s`). Le même délai côté back n'est pas atteignable de l'extérieur.

## Anomalies et constats
1. **Les échecs ne sont pas visibles dans le statut HTTP.** La fonction serveur du front répond `200` même pour `429` ou `404` : le statut et le code sont dans le corps (ADR 0005, « Fonction serveur du front »). Une sonde externe ou des journaux de proxy ne verront donc jamais les `429` ; ce n'est pas un défaut, mais il faut le savoir pour la surveillance. La sonde de disponibilité doit viser `/` (pas `/api/health`, qui répond `404` sur le domaine public).
2. **Analyse à froid lente, y compris seule** : 11,6 s pour `actions/upload-artifact` sans aucune autre charge, contre 6,7 s pour `actions/checkout`. Les appels GitHub sont en série (ADR 0005) ; la durée est donc celle des allers-retours vers GitHub, pas du processeur. La marge sur l'échéance interne de 29 s est d'environ 2,5 fois pour ces petits dépôts. Un dépôt à beaucoup de workflows ou de dépendances risque de produire des graphes partiels (`timeout`) ; c'est le comportement prévu, mais le taux réel sera visible avec l'usage. À suivre, pas de correction proposée sans mesure sur les dépôts réels de visiteurs.
3. **Un échantillon isolé à 0,76 s** parmi cinq refus `429` séquentiels (les autres : 21 à 129 ms) ; non reproduit. Probablement un effet de réseau ou de connexion TLS à froid.
4. **À 50 de concurrence**, un maximum à 1,08 s pour des réponses en cache : file d'attente sur le processeur partagé, sans erreur. Rien à corriger.
5. Aucun 5xx, aucun `503`, aucune réponse non conforme, aucune connexion refusée.

## Ce qui n'a pas pu être testé
- **Consommation de mémoire et de processeur du serveur** : seul le propriétaire peut la relever (`docker stats`, `free -m` sur le serveur). Voir le protocole ci-dessous.
- **`503 busy` (4 analyses simultanées)** : impossible depuis une seule adresse, la rafale de 3 limite à 3 les analyses admises ; il faudrait cinq clients distincts, ce que ces essais s'interdisent (pas de contournement). Même remarque pour la saturation du plafond de 10 000 clients du cache de débit.
- **`503 provider_quota_exhausted`** et le budget de 1 000 appels GitHub par heure de la vérification des liens : atteindre ces plafonds épuiserait le quota réel du jeton.
- **`429` des lectures de lien (30 par heure, rafale de 10)** : les lectures ont été servies par le cache de vérification de 15 minutes, qui ne compte pas ; en provoquer demandait 11 dépôts distincts ou d'attendre l'expiration du cache. **Limite de 20 liens par 24 h** : non testée volontairement (un seul lien créé).
- **`504` et graphes partiels par échéance (29 s, 30 s)** : aucun dépôt public connu et petit ne les provoque.
- **Plafond de 1 024 connexions et délai d'en-têtes du back** : non atteignables de l'extérieur sans abus ; seul le délai de Caddy a été vérifié.
- **Dépôt interne** (#49) : aucun dépôt interne n'existe sur le compte du propriétaire (`gh repo list --visibility internal` ne rend rien) ; il n'a pas pu être essayé en production. Il est couvert par les tests automatisés (voir « Dépôt privé, interne ou inexistant »). **Racine d'un dépôt privé en production : vérifiée ; nœud référencé (un workflow public qui référence un dépôt privé) : non essayé en production**, il aurait fallu créer un dépôt public de test ; couvert par les tests seulement.
- **Arrêt propre sous `SIGTERM`** (35 s) : exige de redémarrer le serveur.
- **IPv6** (regroupement par préfixe /64) : essais menés en IPv4 seulement.
- **Clients multiples** : une seule adresse source ; l'équité entre clients et la saturation du cache de débit ne sont pas observées.
- **Dépôts de grande taille** (beaucoup de workflows, limites de nœuds, de liens ou de requêtes) : seuls trois petits dépôts ont été analysés.
- **Stabilité dans la durée** (fuite lente, fragmentation, comportement après des heures) : les essais ont duré une dizaine de minutes.
- **Impact sur le quota GitHub réellement consommé** : le propriétaire peut le lire dans l'API GitHub (`GET /rate_limit` avec son jeton). Sept analyses ont été admises en tout : quatre pendant les essais de charge (dont un `404`), puis trois pour la section « Dépôt privé, interne ou inexistant » (trois `404`) : au plus quelques dizaines d'appels en tout.

## Dépôt privé, interne ou inexistant (#49, #38)
Critère : un dépôt privé, un dépôt interne et un dépôt inexistant reçoivent exactement la même réponse, à la racine comme pour un nœud ; chara n'affirme jamais qu'un dépôt existe ou qu'il est privé.

**Code et tests.** Le client GitHub range en `NotFound` un `404`, un dépôt avec `private: true`, une visibilité autre que `public` (`internal`, `private`) ou absente (`parse_repository`). GitHub répond `404` à un jeton sans accès : un dépôt privé ou interne est déjà indiscernable chez lui d'un dépôt inexistant ; les autres cas ne sont qu'un filet. Tests automatisés avec le faux serveur GitHub :
- `private_internal_and_absent_repositories_get_the_same_answer` (existant) : statut, en-têtes et corps de la réponse de `POST /api/analyses` (racine), puis nœud `repository_not_found` d'un workflow référencé (corps hors `generatedAt`, en-têtes, requêtes émises), sans rien retenir en cache.
- `private_internal_and_absent_repositories_are_the_same_reply_for_analyses_and_checks` (ajouté) : même résultat `NotFound`, sans redirection comptée et sans cache, pour l'analyse et pour la vérification de visibilité d'un lien, avec `404`, privé, interne, privé et interne, visibilité absente.
- La lecture d'un lien dont un dépôt n'est plus public est déjà couverte dans `backend/tests/visibility.rs` : `404 snapshot_not_found`, identique à celui d'un lien inconnu.
- **Aucune différence trouvée, aucun changement de code.** Un `403` sans indice de quota donne `provider_access_denied` : c'est un refus du jeton, pas un état du dépôt ; à notre connaissance, GitHub n'y recourt pas pour un dépôt sans accès (il répond `404`).

**Essai réel en production.** Sans jeton ni accès au serveur, par la seule fonction serveur du front (comme le navigateur), le 21 décembre 2026. Trois analyses admises (chacune a atteint GitHub) et un refus `429` (refusé avant tout appel à GitHub, comme mesuré plus haut dans « Refus de la limite de débit »), espacées de quelques secondes à une minute, `Retry-After` honoré (60 s) avant la dernière :

| Cas | Statut | Code | `retryAfter` (valeur de la fonction serveur) |
|---|---|---|---|
| Dépôt inexistant au nom aléatoire (`actions/chara-<hex>`) | `200` (échec dans le corps) | `404 repository_not_found` | absent |
| Un dépôt privé de l'utilisateur | `200` | `404 repository_not_found` | absent |
| Un autre dépôt privé de l'utilisateur | `200` | `404 repository_not_found` | absent |

La colonne `retryAfter` est le champ de la réponse de la fonction serveur : il est **absent** (`undefined`, constante de sérialisation) dans les trois cas `404`, puisqu'aucun `Retry-After` n'est envoyé ; seul le `429` observé séparément porte un nombre (60). Les trois réponses complètes (en-têtes et corps) sont identiques octet pour octet, hors l'en-tête `date`. Seuls le statut, le code et `retryAfter` traversent la fonction serveur du front : le texte du back n'y figure jamais. Pour un cas, une première tentative est tombée sur `429 rate_limited` (jeton déjà dépensé par les essais précédents) ; elle a été refaite après le délai indiqué.

**Reste non vérifié.** **Le jeton de production a-t-il accès aux dépôts privés de l'utilisateur ?** Inconnu (il faudrait lire sa configuration sur le serveur, sans accès SSH). Si non, l'essai réel ne prouve que la branche « GitHub répond `404` » ; la branche « le jeton voit un dépôt privé ou interne » (`private: true` ou visibilité autre que `public`) n'est couverte que par le faux serveur. Dépôt interne (aucun disponible) ; nœud référencé en production (voir plus haut) ; réponse directe du back (inaccessible de l'extérieur : seul le front est visible) ; égalité des durées de réponse (la latence dépend de GitHub, elle n'a pas été comparée).

## Gabarit de l'instance
**Recommandation : PLAY2-PICO (1 vCPU partagé, 2 Go) comme gabarit provisoire, à confirmer par le relevé `docker stats`**, avec les raisons et la réserve suivantes.
- Le chemin coûteux est borné par construction : 4 analyses simultanées au plus, 3 par client en rafale, appels GitHub en série. Un client ne peut pas dépasser 3 analyses admises à froid puis une toutes les 6 minutes ; leur durée est dominée par l'attente de GitHub, pas par le processeur.
- Le chemin fréquent (cache, refus `429`, pages) a tenu au moins 210 req/s mesurés depuis un seul poste, avec des latences de l'ordre de 100 ms ; la capacité réelle du serveur n'est pas établie (le poste de test a pu être le facteur limitant), mais ce niveau dépasse largement le trafic attendu pour la V1.
- Le cache de résultats (32 Mio) et la réserve de partage (64 Mio) bornent les structures du back ; en ajoutant le front Node et Caddy, l'hypothèse (non mesurée) est que 2 Go laissent de la marge.
- **Réserve : la mémoire réelle n'est pas mesurée.** Protocole proposé pour le propriétaire, sur le serveur : relever `docker stats --no-stream` au repos, puis pendant une rafale de 3 analyses à froid de dépôts différents, puis pendant 400 lectures en cache à 50 de concurrence (`xargs -P 50 curl`, comme ci-dessus). **Passer à PLAY2-NANO** si le total des conteneurs dépasse environ 1,2 Go (60 %), si le processeur reste saturé plus de quelques secondes sous la charge soutenue, ou si `free -m` montre du swap. Sinon, rester sur PLAY2-PICO.
- Ne pas gonfler le gabarit pour la latence des analyses à froid : elle vient de GitHub, un gabarit plus gros ne la réduira pas.

## Recommandations
1. Le propriétaire relève la mémoire selon le protocole ci-dessus et note les chiffres sous ce document avant de figer le gabarit.
2. Surveiller le taux de graphes partiels par échéance après l'ouverture (anomalie 2) ; si la part de `timeout` est notable, étudier le parallélisme des lectures GitHub dans un ADR, sans changer les bornes avant mesure.
3. Une sonde externe sur `/` ; ne pas compter sur le statut HTTP pour voir les refus (anomalie 1).
4. Le lien de partage créé pendant ces essais expire de lui-même au bout de 90 jours ; le propriétaire peut le retirer avec `backend snapshots remove <id>` (l'identifiant lui est communiqué à part).
