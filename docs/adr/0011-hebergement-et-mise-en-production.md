# 0011 — Hébergement et mise en production

Statut : accepté le 2026-12-13 sur décision de l'utilisateur : option A (un serveur virtuel, Docker Compose, Caddy) chez **Scaleway**, à Paris, sans solution de repli. Le gabarit exact de l'instance reste à fixer après les essais sous charge de #38 (voir « Gabarit de l'instance »). Prix et limites relevés le 2026-12-13 (sources en fin de document) ; ils changent, à revérifier avant de commander.

## Contexte
L'issue #38 demande de choisir l'hébergement (question ouverte du [cadrage](../product/cadrage.md)) et de décrire la mise en production. Projet personnel, coût faible, sans domaine acquis. Les ADR [0005](0005-bornes-et-debit.md) et [0009](0009-instantanes-partageables.md) posent déjà des exigences d'exploitation, reprises ici.

### Contraintes à tenir
| # | Contrainte | Origine |
|---|---|---|
| C1 | Front TanStack Start (serveur Node) et back Rust, deux processus | ADR 0001 |
| C2 | Le back n'est joignable que par le front | ADR 0005 (`TRUST_CLIENT_IP_HEADER=true` suppose un back hors d'Internet) |
| C3 | Disque durable, une seule instance du back | ADR 0009 (fichiers JSON dans `SNAPSHOT_DIR`), ADR 0005 (compteurs en mémoire) |
| C4 | Jeton GitHub limité à la lecture des dépôts publics, fourni hors du dépôt et de l'image | #38 |
| C5 | Le front connaît l'adresse réelle du visiteur et la transmet (`X-Client-IP`) | ADR 0005, 0009 |
| C6 | Adresses `/s/<id>` absentes de tous les journaux d'accès | ADR 0009 |
| C7 | Arrêt gracieux jusqu'à 35 s (Docker coupe à 10 s par défaut) | ADR 0005 |
| C8 | Le front exécute `frontend/src/server.ts` au démarrage et lit `SNAPSHOT_CONTACT_EMAIL` à l'exécution | ADR 0009 |
| C9 | Certificats système présents dans l'image du back (appels HTTPS vers GitHub) | #38 |
| C10 | Accès au serveur pour retirer un lien (`backend snapshots remove`) | ADR 0009 |
| C11 | Coût faible ; domaine non acquis | utilisateur |

Constat sur le code : le front lit aujourd'hui l'adresse de la **connexion TCP** (`getRequestIP()` sans `xForwardedFor`, `frontend/src/server/analyze.ts` et `snapshot.ts`). Derrière un mandataire, il verrait l'adresse du mandataire pour tous les visiteurs, et le back appliquerait un seul seau de débit à tout le service. C5 n'est donc pas tenue par le code : voir « Conséquences ».

## Options comparées
Tarifs hors taxes. Les options B à D sont gardées comme trace de la décision ; aucune n'est un repli.

| | A. Serveur virtuel + Docker Compose + Caddy (retenue) | B. Fly.io | C. Railway | D. Render |
|---|---|---|---|---|
| Coût mensuel estimé | voir « Gabarit de l'instance » : environ 12 à 25 € | environ 6 $ | 5 $ d'abonnement puis usage ; probablement 8 à 12 $ | environ 14 $ |
| C3 disque durable, une instance | volume de bloc séparé, monté sur le serveur | un volume lié à une machine | volume (5 Gio au plus en Hobby) | disque persistant ; désactive les déploiements sans coupure |
| C6 `/s/<id>` hors des journaux | nous maîtrisons tout : Caddy ne journalise pas ces adresses | journal du mandataire non documenté | **non tenue** : le bord journalise chaque requête d'un domaine public, aucun moyen de l'éteindre trouvé | non vérifié |
| C7 arrêt de 35 s | `stop_grace_period` | réglable | bornes non documentées | réglable, mais un message de forum dit qu'un service avec disque ne peut pas le régler (non vérifié) |
| C10 retirer un lien | SSH puis `docker compose exec` | outil du fournisseur | shell distant | shell du tableau de bord |
| C11 domaine non acquis | **non tenue** : le certificat public exige un nom de domaine | tenue | tenue | tenue |
| Dépendance au fournisseur | faible : même Compose qu'en développement | moyenne | forte | moyenne |

### A. Serveur virtuel + Docker Compose + Caddy : retenue
Un serveur Linux, le même Compose qu'en développement, Caddy devant le front (TLS automatique, journaux maîtrisés).
- Pour : seule à tenir C6, C7 et C10 sans réserve, parce que nous maîtrisons chaque couche ; peu de dépendance au fournisseur.
- Contre : nous administrons le système (mises à jour, pare-feu, sauvegardes) ; C11 : un domaine est nécessaire pour le certificat ; une seule machine, donc une panne coupe le service (acceptable pour un projet personnel).
- Fournisseur : **Scaleway**, région de Paris. Hetzner, envisagé d'abord, marque toutes ses offres économiques « indisponibles » à la commande au 2026-12-13.

### B. Fly.io, C. Railway, D. Render : écartées
- B : volume lié à une seule machine, journal du mandataire non documenté pour C6, outil propriétaire. L'utilisateur ne la garde pas comme repli.
- C : C6 non tenue, et le coût réel dépend de l'usage.
- D : au moins deux fois plus chère ; un disque désactive les déploiements sans coupure et rend incertain le délai d'arrêt de 35 s ; journaux de requêtes non vérifiés.

## Décision
**Option A chez Scaleway (Paris), sans repli.** Tant que le domaine n'est pas acquis, le service n'est pas mis en ligne : les essais passent par un tunnel SSH.

Raisons :
1. C6 est l'exigence qui élimine le plus d'options et qui n'est vérifiable de bout en bout que si nous maîtrisons le mandataire.
2. C3 est simple sur une machine : un volume, un processus, aucune orchestration.
3. Le Compose de production est proche de celui du développement.
4. Le fournisseur est interchangeable (on déplace le Compose et le volume) ; Scaleway est européen et facture à l'heure.
5. La contrepartie, administrer le système, est bornée : une machine, trois ports, aucune base de données.

### Gabarit de l'instance
Les pages tarifaires de Scaleway refusent la lecture automatique : les chiffres viennent de la presse spécialisée et de comparateurs, et le fournisseur ne les a pas confirmés. **À relire dans la console de Scaleway avant de commander.**

| Gamme | Gabarit | Prix annoncé par mois | Remarques |
|---|---|---|---|
| Développement (DEV1) | DEV1-S : 2 vCPU, 2 Go | environ 6 à 6,5 € | gamme annoncée pour le développement et les tests, aussi pour de petits services ; aucun engagement de production trouvé |
| Play (PLAY2) | PLAY2-PICO : 1 vCPU, 2 Go | environ 10,4 € | à processeur partagé ; absent de la zone PAR3 |
| Play (PLAY2) | PLAY2-NANO : 2 vCPU, 4 Go | environ 19,7 à 20,1 € | idem |
| Production (PRO2) | PRO2-XXS : 2 vCPU, 8 Go | environ 41 € | gamme de production, hors de notre budget |

À ces prix s'ajoutent le stockage (les gabarits PLAY2 s'accompagnent de volumes de bloc, environ 0,095 €/Go/mois depuis le 1er juin 2026), l'adresse IPv4 publique (tarif non relevé) et les instantanés (environ 0,036 €/Go/mois). Scaleway annonce une hausse ciblée au 1er janvier 2027 (lignes non confirmées ; une source la chiffre à 10 % sur le stockage) : les prix de la commande font foi.

Proposition : **commencer par PLAY2-PICO** (2 Go suffisent s'ils tiennent la charge) **et passer à PLAY2-NANO** si les essais sous charge de #38 montrent un manque de mémoire. DEV1-S, moins cher et à deux cœurs, reste possible, mais sa gamme n'est pas annoncée pour la production : l'utilisateur peut le choisir en connaissance de cause. Le choix final suit les mesures, il ne les précède pas ; c'est le premier travail de la PR 6 ci-dessous. Zone : PAR1 ou PAR2 (PAR3 n'a pas ces gabarits).

## Forme de la mise en production

### Images (deux Dockerfiles, dans `docker/`)
Contexte de construction : la racine du dépôt, avec un `.dockerignore` (`.git`, `node_modules`, `target`, `.env*`, `docs`). Les versions des images de base suivent `docker/dev.Dockerfile` (Rust 1.100, Node 26, Debian bookworm) et sont épinglées ; `dev-back` et `dev-front` relèvent les dernières versions stables au moment de coder (skill de veille).

**`docker/backend.Dockerfile`** — deux étapes :
1. Construction : `rust:<version>-bookworm`, `cargo build --release --locked` avec un cache de montage pour le registre et `target`.
2. Exécution : `debian:bookworm-slim` avec `ca-certificates` (C9) et `curl` (sonde de santé), utilisateur non privilégié (UID fixe), dossier `/data/snapshots` créé et propriété de cet utilisateur (l'ADR 0009 demande de vérifier le propriétaire d'un volume vide à l'essai), `ENV BIND_ADDR=0.0.0.0:8081 SNAPSHOT_DIR=/data/snapshots`, `EXPOSE 8081`, `ENTRYPOINT ["backend"]`. Aucun jeton, aucune variable secrète dans l'image. À essayer : `ldd` sur le binaire, pour savoir si `reqwest` dépend de la bibliothèque OpenSSL du système ou de ses propres certificats, et un appel HTTPS réel depuis le conteneur.

**`docker/frontend.Dockerfile`** — deux étapes :
1. Construction : image Node, `corepack`/`pnpm` à la version de `packageManager`, `pnpm install --frozen-lockfile`, `pnpm build`.
2. Exécution : image Node `slim`, utilisateur `node`, seule la sortie de la construction est copiée, `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=3000`, `CMD ["node", ".output/server/index.mjs"]`.

Cette forme suppose d'ajouter le greffon `nitro` (`nitro/vite`) à `frontend/vite.config.ts`, comme le décrit la documentation de TanStack Start pour un serveur Node, et un script `start`. C'est un changement de code, donc de `dev-front`, avec ses essais : le serveur lance bien `frontend/src/server.ts` au démarrage (avertissement visible si le contact manque), `SNAPSHOT_CONTACT_EMAIL` est lu **à l'exécution** et non figé à la construction, et `BACKEND_URL` aussi. Si le greffon pose problème, l'alternative documentée est `srvx` avec la construction par défaut ; elle se décide à l'essai, sans nouvel ADR si elle reste dans le front.

Construction et diffusion : l'intégration continue construit les deux images et les publie dans le registre GitHub (`ghcr.io`), après les tests et sur `main` seulement ; le serveur fait `docker compose pull && docker compose up -d`. Les images ne contiennent aucun secret, elles peuvent donc être publiques. Pas de déploiement automatique au début : l'utilisateur déploie à la main par SSH, et aucune clé d'accès n'est confiée à l'intégration continue.

### Réseau (`compose.prod.yaml`, à écrire)
Trois services : `caddy`, `frontend`, `backend`.
- Réseau `edge` : `caddy` et `frontend`. Réseau `internal` (`internal: true`, sans accès à l'extérieur) : `frontend` et `backend`. Le back est aussi sur un réseau par défaut, **sans port publié**, pour sortir vers GitHub. Seul `caddy` publie des ports (80 et 443). C2 est ainsi tenue par construction, et `TRUST_CLIENT_IP_HEADER=true` est sûr.
- Pare-feu : les groupes de sécurité de Scaleway (et non `ufw`, que les ports publiés de Docker contournent) : entrées 80, 443 et 22 seulement ; 22 restreint à l'adresse de l'utilisateur si elle est stable. SSH par clé uniquement, sans mot de passe ; mises à jour de sécurité automatiques du système.
- Caddy : proxy inverse vers `frontend:3000`, TLS automatique ; il **écrase** l'en-tête d'adresse (`header_up X-Real-IP {remote_host}`) pour que le visiteur ne puisse pas le choisir, et fixe `read_header` à environ 10 s. Le front lit cet en-tête, dont **le nom est un réglage** (voir « Conséquences ») ; il n'est joignable que par Caddy, il peut donc s'y fier, et le back ne lit `X-Client-IP` que de lui.
- `backend` : variable `BIND_ADDR=0.0.0.0:8081` (à l'intérieur du conteneur seulement), `healthcheck` sur `/api/health`, `init: true`. `frontend` : `BACKEND_URL=http://backend:8081`, `depends_on` avec `service_healthy`.

### Arrêt gracieux (C7)
`backend` : `stop_grace_period: 40s` (35 s plus une marge). `frontend` : `45s`, car Compose l'arrête avant le back et il attend le back jusqu'à 40 s (ADR 0005). Pire cas d'un déploiement : environ 85 s d'arrêt. À essayer : envoyer `SIGTERM` pendant une analyse longue et vérifier qu'elle se termine ; vérifier que le serveur Node du front gère `SIGTERM` (son délai propre est à régler s'il est plus court).

### Secrets et configuration
Un fichier `.env` sur le serveur, hors du dépôt et des images, droits `600`, lu par `env_file` : `GITHUB_TOKEN`, `SNAPSHOT_CONTACT_EMAIL`, `TRUST_CLIENT_IP_HEADER=true`, le nom de l'en-tête d'adresse, nom de domaine pour Caddy. Le modèle `.env.example` reste sans valeur.

Jeton GitHub (C4) : un jeton à granularité fine, accès « dépôts publics » en lecture seule, sans aucune autre permission. Une date d'expiration est obligatoire : **elle est à noter et à renouveler** ; le back signale un `401` (`invalid GITHUB_TOKEN`). De préférence, créer le jeton depuis un compte GitHub qui ne possède aucun dépôt privé : cela ajoute une barrière à l'exigence de #38 (« privé ou inexistant donnent la même réponse »), dont l'essai reste à faire avec ce jeton.

### Stockage
Les instantanés vivent sur un **volume de bloc Scaleway séparé** du disque système, monté dans `/data` sur le serveur et donné au conteneur du back en montage direct (`/data/snapshots`). Ils survivent ainsi à la reconstruction du serveur, se sauvegardent par instantané de volume et peuvent être agrandis. Le plafond de l'application est de 1 Gio (ADR 0009) : un volume de 5 à 10 Gio suffit largement, pour moins de 1 € par mois.

### Journaux (C6)
- Journal d'accès de Caddy : **désactivé** (le comportement par défaut ; ne pas ajouter de directive `log` d'accès). Le service n'en a pas besoin : le débit est borné dans l'application. Si l'utilisateur en veut un plus tard, il exclut `/s/*` avec la directive `log_skip` ou un filtre sur `request>uri`.
- Journal d'erreurs de Caddy : il peut citer l'URI d'une requête (par exemple quand le front est arrêté). Il est filtré (suppression de `request>uri`) ou à défaut limité au niveau `WARN`.
- Essai obligatoire avant la mise en production : front arrêté puis requête sur `/s/<identifiant inventé>`, recherche de l'identifiant dans les journaux de tous les conteneurs et de Caddy, avec résultat consigné dans `docs/veille/`.
- Journaux des conteneurs : pilote `json-file` avec `max-size: 10m` et `max-file: 3`, pour qu'ils ne remplissent pas le disque. Le back écrit sur la sortie standard et la sortie d'erreur, sans journal d'accès ; l'ADR 0009 interdit déjà d'y mettre un identifiant.
- Exploitation : l'avertissement de remplissage du stockage (à partir de 80 %) est relevé par `docker compose logs --since 24h backend`. Voir la décision n° 6 de l'utilisateur pour une alerte automatique.

### Sauvegardes
Un instantané se perd sans gravité (le lien disparaît ; il expire de toute façon, voir ADR 0009). Le besoin est modeste : **sauvegarde du volume des instantanés seul, courte durée de conservation**.
- Méthode : un instantané du volume de bloc de Scaleway (environ 0,036 €/Go/mois), pris chaque jour. La planification automatique d'un instantané n'est pas confirmée par la documentation lue : à défaut, une tâche `cron` sur le serveur lance l'outil en ligne de commande de Scaleway, ou archive le dossier (`tar`) vers un stockage objet avec une règle d'expiration. 7 copies conservées.
- Les écritures de l'ADR 0009 sont des fichiers entiers ; l'atomicité (écriture dans un fichier temporaire puis renommage) est à confirmer par `dev-back` pour qu'une sauvegarde ne contienne pas de fichier tronqué.
- Un retrait ne doit pas être annulé par une restauration : la conservation des sauvegardes reste de 7 jours, et la procédure de restauration passe par la liste des retraits faits depuis (tenue à la main par l'exploitant).
- Ni le jeton ni `.env` ne sont dans la sauvegarde du volume ; ils sont gardés par l'utilisateur à part (gestionnaire de mots de passe).

### Exploitation courante
Retrait d'un lien : `ssh` puis `docker compose exec backend backend snapshots remove <id>` (ADR 0009). Sonde externe gratuite sur la page d'accueil pour être prévenu d'une panne. Mises à jour de l'application : `pull` puis `up -d`.

## Ce que seul l'utilisateur décide ou fait
1. **Créer le compte Scaleway** (carte bancaire), commander l'instance (PLAY2-PICO pour commencer, voir « Gabarit de l'instance ») à Paris (PAR1 ou PAR2), un volume de bloc de 5 à 10 Gio, une adresse IPv4 et le groupe de sécurité. Relire les prix dans la console : ceux de cet ADR sont secondaires.
2. **Acquérir un nom de domaine** (ordre de 10 € par an chez un bureau d'enregistrement, éventuellement Scaleway) et créer l'enregistrement DNS vers le serveur. Sans lui, pas de mise en ligne.
3. **Fournir l'adresse de contact de retrait** (cadrage, question ouverte) : une adresse dédiée, ni personnelle ni liée à une issue publique ; elle peut être un alias sur le domaine. Elle devient `SNAPSHOT_CONTACT_EMAIL`.
4. **Créer le jeton GitHub** (granularité fine, dépôts publics en lecture seule, expiration), idéalement depuis un compte sans dépôt privé, **le placer lui-même dans `.env` sur le serveur** et **noter sa date de renouvellement**. Aucun agent ne doit le voir.
5. **Créer les dépôts d'essai** qui lui appartiennent (un public, un privé, un interne si son compte le permet) pour la vérification « privé ou inexistant donnent la même réponse », et fournir le jeton de production pour cet essai sans le divulguer.
6. **Choisir le niveau d'alerte** : relève manuelle hebdomadaire (par défaut proposé) ou alerte automatique de remplissage du stockage (demande un moyen d'envoi, donc un petit travail en plus).
7. **Accepter la durée de conservation des sauvegardes** (7 jours) et leur coût.
8. **Faire les essais à la main** de #38 : lecteur d'écran et appareils réels sur la page d'un instantané.
9. **Déployer** la première fois et à chaque version (aucun agent n'a d'accès au serveur).
10. Décider du **nom du produit** (il fixe le nom du domaine ; question ouverte du cadrage).
11. **Confirmer le gabarit** après les mesures sous charge.

## Conséquences
- À créer ensuite, une PR chacune, sous #38 :
  1. `dev-front` : lire l'adresse du visiteur dans un en-tête **dont le nom est configurable** (nouvelle variable d'environnement, sans valeur par défaut : absente, le front garde l'adresse de la connexion ; en production, `X-Real-IP` posé par Caddy), validée comme adresse IP, au lieu de la seule adresse de connexion ; greffon `nitro` et script `start` ; tests.
  2. `dev-back` : délai de lecture des en-têtes et plafond de connexions (critères de #38, hors de cet ADR).
  3. `dev-back` et `dev-front` : les deux Dockerfiles, `.dockerignore`, essai de construction et de démarrage, certificats compris.
  4. Intégration continue : construction des images et publication dans `ghcr.io`.
  5. `compose.prod.yaml`, Caddyfile et documentation d'exploitation (déploiement, retrait, sauvegarde, restauration, renouvellement du jeton).
  6. `dev-back` : essais réels avec le jeton (analyse complète, quota) et sous charge (mémoire, limites), sur le serveur de Scaleway ou une copie ; résultats dans `docs/veille/`, qui fixent le gabarit de l'instance. Dépend des PR 3 à 5 et du jeton fourni par l'utilisateur.
  7. `dev-back` : vérification « un dépôt privé ou interne et un dépôt inexistant donnent la même réponse », pour le dépôt de départ comme pour un élément du graphe, avec le jeton de production et les dépôts d'essai de l'utilisateur ; correction avant la mise en production si les réponses diffèrent (#49, ADR 0004). Résultat dans `docs/veille/`.
- **Condition de mise en production** : la vérification de visibilité à la lecture (#72, cinquième PR back de l'ADR 0009) doit être mergée avant toute mise en ligne, avec l'avertissement de remplissage du stockage qu'elle ajoute. Sans elle, un lien se lit sans contrôle.
- La durée de conservation d'un lien est décidée : 90 jours à partir de la création, sans prolongation ([ADR 0009](0009-instantanes-partageables.md), décision de l'utilisateur du 2026-12-10). Cet ADR ne la change pas.
- **Le cadrage est à mettre à jour** (`chef-de-projet`) : la question ouverte « Où héberger le service ? » est tranchée par cet ADR. Le domaine, le nom du produit et l'adresse de contact restent ouverts.
- Un seul serveur : une panne ou un redémarrage coupe le service. L'indisponibilité est acceptée pour un projet personnel.
- Compteurs de débit et analyses en cours sont perdus à chaque redémarrage ; un déploiement vide aussi les caches (ADR 0005).
- Plus de contrôle, plus de travail : mises à jour du système, de Docker et de Caddy à notre charge (périodicité à décider : par exemple au moment des déploiements).
- Changer de fournisseur plus tard se fait en déplaçant le Compose et le volume. Passer à plusieurs instances du back demanderait un autre ADR (ADR 0005).
- `compose.yaml` transmet déjà `GITHUB_TOKEN`, `TRUST_CLIENT_IP_HEADER` et `CLIENT_IP_HEADER`, vides ou à `false` par défaut ; `compose.prod.yaml` leur donne les valeurs de production, `compose.yaml` reste celui du développement.

## Amendement du 2026-12-14 : écarts constatés à l'implémentation
Les décisions ci-dessus ne sont pas réécrites ; cette section consigne ce que #38 a montré (PR 84 mergée, PR 85 et 86 en revue). En cas de contradiction, elle prévaut.

1. **Dockerfiles et contextes de construction.** Le back se construit avec `docker/backend.Dockerfile`, contexte à la racine du dépôt. Le front se construit avec `frontend/Dockerfile`, contexte `frontend/` : le `.dockerignore` racine exclut `frontend`, un contexte racine ne l'y trouverait pas. Il n'y a donc pas de `docker/frontend.Dockerfile`, et le contexte unique à la racine, posé dans « Images », ne vaut que pour le back.
2. **Serveur du front : `srvx` au lieu du greffon `nitro`.** Aucune version stable de nitro 3 n'existe (pas de préversion sans ADR, skill de veille). Le front tourne via `frontend/server.mjs`, qui utilise l'API `serve` de `srvx`. Il n'utilise pas `loggerMiddleware` : le CLI de `srvx` journalise l'URL de chaque requête, donc celle de `/s/<id>`, ce qui contredit l'[ADR 0009](https://github.com/sbailleul/atelier/blob/main/docs/adr/0009-instantanes-partageables.md) (C6). La sortie de construction est `dist/server/server.js`, et non `.output/server/index.mjs`. L'image embarque les `node_modules` de production (environ 506 Mo). **À rouvrir quand nitro 3 sera stable** : le greffon retirerait `server.mjs` et allégerait l'image.
3. **L'image du back contient `curl`**, pour la sonde de santé du `healthcheck` (c'était déjà prévu dans « Images » ; cela confirme qu'il y reste).

**Ouverture possible.** Les issues #87 à #89 (comptes, base de données) pourront remettre en cause « aucune base de données » (raison 5 de la décision) et, avec elle, C3 (fichiers JSON sur un volume, une seule instance), la section « Stockage » et les sauvegardes. Le cas échéant, un nouvel ADR amendera celui-ci.

## Sources (consultées le 2026-12-13)
- Hébergement TanStack Start : https://tanstack.com/start/latest/docs/framework/react/guide/hosting
- Scaleway, annonce des prix (en vigueur le 1er juin 2026) : https://www.scaleway.com/en/blog/a-transparent-update-on-scaleway-pricing/ ; hausse ciblée du 1er janvier 2027 : https://www.scaleway.com/en/blog/navigating-the-hardware-supercycle-and-impact-on-scaleway-pricing/ ; instances : https://www.scaleway.com/en/pricing/virtual-instances/ ; gamme de développement : https://www.scaleway.com/en/docs/compute/instances/reference-content/cost-optimized/. Ces pages ont refusé la lecture automatique (403) : les prix viennent de résultats de recherche et de comparateurs (https://www.eucloudcost.com/providers/scaleway/), non confirmés.
- Hetzner Cloud, offres économiques : https://www.hetzner.com/cloud/cost-optimized
- Fly.io, prix : https://docs.fly.io/about/pricing
- Railway, offres : https://docs.railway.com/pricing/plans
- Render, prix : https://render.com/pricing.md ; arrêt et disques : https://render.com/articles/how-render-handles-zero-downtime-deploys
