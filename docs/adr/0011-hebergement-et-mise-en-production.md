# 0011 — Hébergement et mise en production

Statut : proposé le 2026-12-13 (issue #38). Rien n'est décidé tant que l'utilisateur n'a pas tranché les points de « Ce que seul l'utilisateur décide ou fait ». Prix et limites relevés le 2026-12-13 sur les pages des fournisseurs (sources en fin de document) ; ils changent, à revérifier avant de commander.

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
Tarifs hors taxes, relevés le 2026-12-13.

| | A. VPS + Docker Compose + Caddy | B. Fly.io | C. Railway | D. Render |
|---|---|---|---|---|
| Coût mensuel estimé (front + back + 1 Gio de disque) | environ 5 à 7 € (Hetzner CX23 5,99 € ; OVHcloud VPS-1 environ 4,5 à 6,2 $) | environ 6 $ : 256 Mo 2,19 $ + 512 Mo 3,69 $ + volume 0,15 $/Gio, plus sortie 0,02 $/Gio | 5 $ d'abonnement Hobby, usage compris dedans puis RAM 10 $/Gio, CPU 20 $/vCPU ; probablement 8 à 12 $ | environ 14 $ : 2 services payants à 7 $ + disque 0,25 $/Gio |
| C1 deux processus | oui (Compose) | oui (deux applications) | oui (deux services) | oui (service web + service privé) |
| C2 back privé | réseau Compose interne, aucun port publié | réseau privé `.internal`, aucun service public déclaré pour le back | `.railway.internal`, sans domaine public | service privé |
| C3 disque durable, une instance | volume Docker sur le disque du VPS | un volume par machine, une machine | volume (5 Gio max en Hobby) | disque persistant ; interdit plusieurs instances, désactive les déploiements sans coupure |
| C5 adresse du visiteur | en-tête posé par Caddy, que nous contrôlons | `Fly-Client-IP` | `X-Real-IP` (le bord l'écrase ; confirmé seulement par des échanges de forum, pas par la documentation) | non vérifié |
| C6 `/s/<id>` hors des journaux | nous maîtrisons tout : Caddy ne journalise pas ces adresses | journaux de l'application seulement ; le journal du mandataire est à vérifier à l'essai | **non tenue** : le bord journalise chaque requête d'un domaine public, aucun moyen de l'éteindre trouvé | non vérifié |
| C7 arrêt de 35 s | `stop_grace_period` | `kill_timeout`, 300 s au plus | `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` (bornes non documentées) | `maxShutdownDelaySeconds` 300 s au plus, mais un message de forum dit qu'un service avec disque ne peut pas le régler (non vérifié) |
| C10 accès pour retirer un lien | SSH puis `docker compose exec` | `fly ssh console` | shell distant de la plateforme | shell du tableau de bord |
| C11 domaine non acquis | **non tenue** : le certificat public exige un nom de domaine | tenue : `*.fly.dev` avec TLS | tenue : `*.up.railway.app` | tenue : `*.onrender.com` |
| Sauvegardes | à faire par nous (voir plus bas) | instantanés quotidiens du volume, durée de conservation à confirmer | non vérifié | instantanés du disque, non vérifié |
| Dépendance au fournisseur | faible : même Compose qu'en développement | moyenne (`fly.toml`, `flyctl`) | forte | moyenne |

### A. VPS + Docker Compose + Caddy
Un serveur Linux, le même Compose qu'en développement, Caddy devant le front (TLS automatique, `log` maîtrisé).
- Pour : seul à tenir C6, C7 et C10 sans réserve, parce que nous maîtrisons chaque couche ; coût le plus bas ; peu de dépendance.
- Contre : nous administrons le système (mises à jour, pare-feu, sauvegardes) ; C11 : un domaine est nécessaire pour le certificat ; une seule machine, donc une panne coupe le service (acceptable pour un projet personnel).
- Disponibilité : au 2026-12-13, la page Hetzner marque **toutes** les offres économiques « actuellement indisponibles » et une source signale une hausse de prix le 15 juin 2026. OVHcloud propose une offre équivalente (2 vCores, 4 Go). Le choix du fournisseur est donc ouvert ; l'architecture ne dépend pas de lui.

### B. Fly.io
Deux applications, un volume, TLS sur `*.fly.dev`.
- Pour : fonctionne sans domaine ; coût proche d'un VPS ; réseau privé natif ; arrêt gracieux réglable.
- Contre : le volume est lié à un seul serveur physique (un incident sur cet hôte immobilise l'application) ; la prise en compte de C6 (journal du mandataire) n'est pas documentée et demande un essai ; deux `fly.toml` et un outil propriétaire ; 256 Mo risque d'être insuffisant pour le front Node (à mesurer).
- C'est le **repli** si l'utilisateur ne veut pas acquérir de domaine tout de suite.

### C. Railway
Écartée : C6 n'est pas tenue (journaux HTTP du bord pour tout domaine public, sans moyen trouvé de les couper pour un chemin), et le coût réel dépend de l'usage.

### D. Render
Écartée : au moins deux fois plus chère que A ou B ; un disque désactive les déploiements sans coupure et rend incertain le délai d'arrêt de 35 s (C7) ; journaux de requêtes non vérifiés (C6).

## Décision proposée
**Option A : un VPS Linux, Docker Compose, Caddy devant le front**, avec l'option B en repli temporaire tant que le domaine n'est pas acquis.

Raisons :
1. C6 est l'exigence qui élimine le plus d'options (Railway) et qui n'est vérifiable de bout en bout que si nous maîtrisons le mandataire.
2. C3 est triviale sur une machine : un volume, un processus, aucune orchestration.
3. Le Compose de production est proche de celui du développement : peu de choses nouvelles à apprendre ou à maintenir.
4. C'est l'option la moins chère, et la moins liée à un fournisseur (on déplace le Compose et le volume).
5. La contrepartie, administrer le système, est bornée : une machine, quatre ports, aucune base de données.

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
- Pare-feu du fournisseur (et non `ufw`, que les ports publiés de Docker contournent) : entrées 80, 443 et 22 seulement ; 22 restreint à l'adresse de l'utilisateur si elle est stable. SSH par clé uniquement, sans mot de passe ; mises à jour de sécurité automatiques du système.
- Caddy : proxy inverse vers `frontend:3000`, TLS automatique ; il **écrase** l'en-tête d'adresse (`header_up X-Real-IP {remote_host}`) pour que le visiteur ne puisse pas le choisir, et fixe `read_header` à environ 10 s. Le front doit lire cet en-tête (voir « Conséquences ») ; le front n'étant joignable que par Caddy, il peut s'y fier, et le back ne lit `X-Client-IP` que de lui.
- `backend` : variable `BIND_ADDR=0.0.0.0:8081` (à l'intérieur du conteneur seulement), `healthcheck` sur `/api/health`, `init: true`. `frontend` : `BACKEND_URL=http://backend:8081`, `depends_on` avec `service_healthy`.

### Arrêt gracieux (C7)
`backend` : `stop_grace_period: 40s` (35 s plus une marge). `frontend` : `45s`, car Compose l'arrête avant le back et il attend le back jusqu'à 40 s (ADR 0005). Pire cas d'un déploiement : environ 85 s d'arrêt. À essayer : envoyer `SIGTERM` pendant une analyse longue et vérifier qu'elle se termine ; vérifier que le serveur Node du front gère `SIGTERM` (son délai propre est à régler s'il est plus court).

### Secrets et configuration
Un fichier `.env` sur le serveur, hors du dépôt et des images, droits `600`, lu par `env_file` : `GITHUB_TOKEN`, `SNAPSHOT_CONTACT_EMAIL`, `TRUST_CLIENT_IP_HEADER=true`, nom de domaine pour Caddy. Le modèle `.env.example` reste sans valeur.

Jeton GitHub (C4) : un jeton à granularité fine, accès « dépôts publics » en lecture seule, sans aucune autre permission. Une date d'expiration est obligatoire : **elle est à noter et à renouveler** ; le back signale un `401` (`invalid GITHUB_TOKEN`). De préférence, créer le jeton depuis un compte GitHub qui ne possède aucun dépôt privé : cela ajoute une barrière à l'exigence de #38 (« privé ou inexistant donnent la même réponse »), dont l'essai reste à faire avec ce jeton.

### Journaux (C6)
- Journal d'accès de Caddy : **désactivé** (le comportement par défaut ; ne pas ajouter de directive `log` d'accès). Le service n'en a pas besoin : le débit est borné dans l'application. Si l'utilisateur en veut un plus tard, il exclut `/s/*` avec la directive `log_skip` ou un filtre sur `request>uri`.
- Journal d'erreurs de Caddy : il peut citer l'URI d'une requête (par exemple quand le front est arrêté). Il est filtré (suppression de `request>uri`) ou à défaut limité au niveau `WARN`.
- Essai obligatoire avant la mise en production : front arrêté puis requête sur `/s/<identifiant inventé>`, recherche de l'identifiant dans les journaux de tous les conteneurs et de Caddy, avec résultat consigné dans `docs/veille/`.
- Journaux des conteneurs : pilote `json-file` avec `max-size: 10m` et `max-file: 3`, pour qu'ils ne remplissent pas le disque. Le back écrit sur la sortie standard et la sortie d'erreur, sans journal d'accès ; l'ADR 0009 interdit déjà d'y mettre un identifiant.
- Exploitation : l'avertissement de remplissage du stockage (à partir de 80 %) est relevé par `docker compose logs --since 24h backend`. Voir la décision n° 6 de l'utilisateur pour une alerte automatique.

### Sauvegardes
Un instantané se perd sans gravité (le lien disparaît ; il expire de toute façon à 90 jours). Le besoin est donc modeste et la règle simple : **sauvegarde du volume `snapshots` seul, courte durée de conservation**.
- Méthode : l'option de sauvegarde automatique du fournisseur (disque entier, quotidienne), à défaut un `tar` du volume par `cron` une fois par jour vers un second emplacement (autre machine ou stockage objet), 7 copies.
- Les écritures de l'ADR 0009 sont des fichiers entiers ; l'atomicité (écriture dans un fichier temporaire puis renommage) est à confirmer par `dev-back` pour qu'une sauvegarde ne contienne pas de fichier tronqué.
- Un retrait ne doit pas être annulé par une restauration : la conservation des sauvegardes reste de 7 jours, et la procédure de restauration passe par la liste des retraits faits depuis (tenue à la main par l'exploitant).
- Ni le jeton ni `.env` ne sont dans la sauvegarde du volume ; ils sont gardés par l'utilisateur à part (gestionnaire de mots de passe).

### Exploitation courante
Retrait d'un lien : `ssh` puis `docker compose exec backend backend snapshots remove <id>` (ADR 0009). Sonde externe gratuite sur la page d'accueil pour être prévenu d'une panne. Mises à jour de l'application : `pull` puis `up -d`.

## Ce que seul l'utilisateur décide ou fait
1. **Valider ou changer l'hébergement** (option A recommandée, option B en repli).
2. **Créer le compte chez le fournisseur** (carte bancaire) et **choisir l'offre** : au moins 2 Go de mémoire, un disque de 40 Go, le datacentre (Union européenne conseillée). Hetzner est indisponible à l'achat au 2026-12-13 : OVHcloud ou un autre fournisseur est à envisager.
3. **Acquérir un nom de domaine** (ordre de 10 € par an chez un bureau d'enregistrement) et créer l'enregistrement DNS vers le serveur. Sans lui, pas de certificat public avec l'option A : le repli est l'option B, ou un essai par tunnel SSH.
4. **Fournir l'adresse de contact de retrait** (cadrage, question ouverte) : une adresse dédiée, ni personnelle ni liée à une issue publique ; elle peut être un alias sur le domaine. Elle devient `SNAPSHOT_CONTACT_EMAIL`.
5. **Créer le jeton GitHub** (granularité fine, dépôts publics en lecture seule, expiration), idéalement depuis un compte sans dépôt privé, **le placer lui-même dans `.env` sur le serveur** et **noter sa date de renouvellement**. Aucun agent ne doit le voir.
6. **Choisir le niveau d'alerte** : relève manuelle hebdomadaire (par défaut proposé) ou alerte automatique de remplissage du stockage (demande un moyen d'envoi, donc un petit travail en plus).
7. **Accepter la durée de conservation des sauvegardes** (7 jours) et le coût de l'option de sauvegarde du fournisseur.
8. **Faire les essais à la main** de #38 : lecteur d'écran et appareils réels sur la page d'un instantané.
9. **Déployer** la première fois et à chaque version (aucun agent n'a d'accès au serveur).
10. Décider du **nom du produit** (il fixe le nom du domaine ; question ouverte du cadrage).

## Conséquences
- À créer ensuite, une PR chacune, sous #38 :
  1. `dev-front` : lire l'adresse du visiteur dans l'en-tête posé par Caddy quand un réglage l'active (nouvelle variable, désactivée par défaut), au lieu de la seule adresse de connexion ; greffon `nitro` et script `start` ; tests.
  2. `dev-back` : délai de lecture des en-têtes et plafond de connexions (critères de #38, hors de cet ADR).
  3. `dev-back` et `dev-front` : les deux Dockerfiles, `.dockerignore`, essai de construction et de démarrage, certificats compris.
  4. Intégration continue : construction des images et publication dans `ghcr.io`.
  5. `compose.prod.yaml`, Caddyfile et documentation d'exploitation (déploiement, retrait, sauvegarde, restauration, renouvellement du jeton).
- Un seul serveur : une panne ou un redémarrage coupe le service. L'indisponibilité est acceptée pour un projet personnel.
- Compteurs de débit et analyses en cours sont perdus à chaque redémarrage ; un déploiement vide aussi les caches (ADR 0005).
- Plus de contrôle, plus de travail : mises à jour du système, de Docker et de Caddy à notre charge (périodicité à décider : par exemple au moment des déploiements).
- Changer de fournisseur plus tard se fait en déplaçant le Compose et le volume. Passer à plusieurs instances du back demanderait un autre ADR (ADR 0005).
- L'ADR 0005 laisse écrit que `compose.yaml` ne transmet ni `GITHUB_TOKEN` ni `TRUST_CLIENT_IP_HEADER` : `compose.prod.yaml` le fera, `compose.yaml` reste celui du développement.

## Sources (consultées le 2026-12-13)
- Hébergement TanStack Start : https://tanstack.com/start/latest/docs/framework/react/guide/hosting
- Hetzner Cloud, offres économiques et performances régulières : https://www.hetzner.com/cloud/cost-optimized et https://www.hetzner.com/cloud/regular-performance
- OVHcloud VPS : https://us.ovhcloud.com/vps/
- Fly.io, prix : https://docs.fly.io/about/pricing ; arrêt (`kill_timeout`) : https://fly.io/docs/reference/configuration/ ; en-têtes : https://fly.io/docs/networking/request-headers/
- Railway, offres : https://docs.railway.com/pricing/plans ; arrêt : https://docs.railway.com/deployments/deployment-teardown
- Render, prix : https://render.com/pricing.md ; arrêt et disques : https://render.com/articles/how-render-handles-zero-downtime-deploys
