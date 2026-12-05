# 0005 — Exécution de l'analyse, bornes et débit

## Contexte
Service public, sans compte, qui dépense un quota partagé. L'analyse doit être bornée et le débit limité (issue #8).

## Décision

### Exécution synchrone
`POST /api/analyses` répond avec le graphe complet ou partiel. Pas de file de tâches ni de base de données. `POST` car l'appel consomme du quota et ne doit pas être préchargé.

### Bornes
Valeurs initiales, constantes dans le code, à ajuster à l'usage.

| Borne | Valeur | Dépassement |
|---|---|---|
| Profondeur depuis un point d'entrée | 10 | `depth_limit` |
| Nœuds / liens | 300 / 1 000 | `node_limit` / `edge_limit` |
| Requêtes GitHub par analyse | 200 | `request_limit` |
| Workflows du dépôt racine | 100 | `entrypoint_limit` |
| Taille d'un fichier | 512 Kio | `file_too_large` |
| YAML | profondeur 64, 20 000 nœuds, 1 000 alias | `parse_error` |
| Occurrences par lien | 20 | tronquées sans signalement |
| Problèmes dans la réponse | 100 | le dernier est `issue_limit` |
| Délai par requête GitHub | 10 s | référence `failed` |
| Durée d'une analyse | 30 s | `timeout` |
| Corps de la requête entrante | 2 Kio | `400` |

La profondeur 10 reprend la limite GitHub d'imbrication des workflows réutilisables. Une borne atteinte donne un graphe partiel (`200`, `truncated: true`), pas une erreur. Les nœuds non lus sont `not_analyzed`. Seule exception : si rien n'est lisible avant 30 s, `504`.

### Débit
- Par client : 10 analyses par heure, rafale de 3. Au-delà : `429` avec `Retry-After`. Compteurs en mémoire, nombre de clés borné ; crate `governor` 0.10.
- Global : 4 analyses simultanées ; la cinquième reçoit `503 busy`, sans file d'attente.
- Appels GitHub en série dans une analyse, donc 4 simultanés au plus. GitHub conseille la série stricte ; 4 reste loin de la limite de 100.

### Identité du client
Le front appelle le back depuis le serveur (ADR 0001) : le back ne voit que l'adresse du front.
- Le front transmet l'adresse du visiteur dans `X-Client-IP`, en écrasant toute valeur reçue du navigateur.
- Le back ne lit cet en-tête que si `TRUST_CLIENT_IP_HEADER=true` ; sinon il utilise l'adresse de la connexion.
- Activer ce réglage suppose que **le back n'est pas joignable depuis Internet**.
- La façon dont le front obtient l'adresse réelle (mandataire, plateforme) dépend de l'hébergement, non choisi.
- IPv6 est regroupé par préfixe /64. L'adresse n'est ni conservée sur disque ni journalisée.

Le délai d'appel du front vers `POST /api/analyses` doit dépasser 30 s (35 s conseillées).

## Conséquences
- Compteurs et cache perdus au redémarrage et non partagés : une seule instance du back. En avoir plusieurs demandera un autre ADR.
- Plusieurs visiteurs derrière la même adresse partagent leur limite.
- Une limite par adresse ne protège pas le quota contre un abus réparti ; les bornes globales ne font que le contenir.
