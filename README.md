# chara

Chara est une étoile de la constellation du Bouvier : le nom met en avant le parcours de dépendance, tel un chien qui piste. L'identité mêle l'espace (constellations pour les graphes de dépendance) et la montagne (pistes de randonnée pour les parcours) ; voir [Nom et identité](docs/product/cadrage.md#nom-et-identite).

Front TanStack Start, back Rust, développés par une équipe d'agents Claude Code (voir [CLAUDE.md](CLAUDE.md)).

## Utilisation
Ouvrir une session Claude Code dans ce dossier, puis par exemple :
« Chef de projet, cadrons le produit. »

## Développement
Seul Docker est requis.

```bash
docker compose up --build
```

Front : http://localhost:5173 — API : http://localhost:8081/api/health

### Variables du back
Facultatives, à placer dans un fichier `.env` à la racine (ignoré par Git), d'après [.env.example](.env.example).

| Variable | Rôle | Par défaut |
|---|---|---|
| `GITHUB_TOKEN` | Jeton GitHub limité à la lecture des dépôts publics. Sans lui, GitHub n'accorde que 60 requêtes par heure. Ne jamais le commiter. | absent |
| `TRUST_CLIENT_IP_HEADER` | `true` : la limite de débit suit l'en-tête `X-Client-IP`. À n'activer que si seul le front peut joindre le back. | `false` |
| `SNAPSHOT_DIR` | Dossier des instantanés partageables ([ADR 0009](docs/adr/0009-instantanes-partageables.md)). Absent : partage désactivé, avec un avertissement au démarrage. Un dossier inutilisable fait échouer le démarrage. Compose le fixe sur un volume nommé, sans rien à configurer. **Rien en production avant la vérification de visibilité (#38).** | absent |
| `HEADER_TIMEOUT_SECS` | Secondes accordées à la réception des en-têtes d'une requête ; passé ce délai, la connexion est fermée ([ADR 0005](docs/adr/0005-bornes-et-debit.md)). Un entier strictement positif, sinon le démarrage échoue. | `10` |
| `MAX_CONNECTIONS` | Connexions simultanées au plus ; au-delà, elles attendent une place libre. Un entier strictement positif, sinon le démarrage échoue. | `1024` |
| `SNAPSHOT_MAX_TOTAL_MIB` | Volume total des instantanés, en Mio. Un entier strictement positif, sinon le démarrage échoue. | `1024` |

### Variables du front
Dans le même fichier `.env`, lues par le serveur du front à chaque requête.

| Variable | Rôle | Par défaut |
|---|---|---|
| `SNAPSHOT_CONTACT_EMAIL` | Adresse de contact dédiée où demander le retrait d'un instantané ([ADR 0009](docs/adr/0009-instantanes-partageables.md)), affichée en fin de page d'un instantané. Absente ou invalide : rien n'est affiché et le front avertit au démarrage. **À renseigner avant toute mise en ligne (#38).** Ne jamais la commiter. | absente |
| `CLIENT_IP_HEADER` | Nom de l'en-tête d'où le front lit l'adresse du visiteur, pour la transmettre au back dans `X-Client-IP` ([ADR 0005](docs/adr/0005-bornes-et-debit.md)). Absent : adresse de la connexion, et aucun en-tête de la requête n'est lu. En production derrière Caddy : `X-Real-IP`, que Caddy écrase avec l'adresse de la connexion (`header_up X-Real-IP {remote_host}`, [ADR 0011](https://github.com/sbailleul/chara/blob/main/docs/adr/0011-hebergement-et-mise-en-production.md)). Si la valeur est une liste, le front lit la **dernière** entrée, celle que le mandataire a ajoutée : une tolérance, valable avec un seul mandataire (un CDN devant Caddy donnerait l'adresse du CDN). **À n'activer que si le mandataire écrase cet en-tête et que personne ne peut joindre le front sans lui** : sinon, le visiteur choisit son adresse et contourne la limite de débit. Un nom invalide est ignoré, avec un avertissement au démarrage. Valeur absente de la requête : adresse de la connexion. | absent |

### VS Code
Ouvrir `chara.code-workspace`, puis « Dev Containers: Reopen in Container ». Lancer la tâche `dev` (arrêter d'abord `docker compose up`, qui utilise les mêmes ports).

### Vérifications
```bash
docker compose run --rm dev sh -c "cd backend && cargo fmt --check && cargo clippy --all-targets --locked -- -D warnings && cargo nextest run --locked --profile ci && cargo test --doc --locked"
```
```bash
docker compose run --rm dev sh -c "cd frontend && pnpm install --frozen-lockfile && pnpm check && pnpm build && pnpm typecheck && pnpm test"
```

Tests de bout en bout (Playwright, Chromium inclus dans l'image : la reconstruire avec `docker compose build dev` après un changement de version) :

```bash
docker compose run --rm dev sh -c "cd frontend && pnpm install --frozen-lockfile && pnpm test:e2e"
```

### Icônes
`favicon.ico` et `apple-touch-icon.png` (carré plein, fond `#070b18`) sont générés depuis [`docs/design/chara-favicon.svg`](docs/design/chara-favicon.svg) avec le Chromium de l'image, sans outil sur l'hôte. Le même script recopie les SVG de marque de `docs/design/` dans `frontend/public/` (un test vérifie que les copies sont identiques). Après un changement de ces SVG :

```bash
docker compose run --rm dev sh -c "cd frontend && pnpm install --frozen-lockfile && pnpm icons"
```

### Contrat d'API
[`docs/api/openapi.yaml`](docs/api/openapi.yaml) est généré à partir du code du back : ne pas le modifier à la main. Après un changement de route, de type sérialisé ou de commentaire `///` publié, le régénérer et le commiter :

```bash
docker compose run --rm -e UPDATE_OPENAPI=1 dev sh -c "cd backend && cargo test --locked --test openapi"
```

Sans `UPDATE_OPENAPI`, le même test échoue si le fichier n'est pas à jour.

Le front tire ses types de ce fichier ([ADR 0010](docs/adr/0010-contrat-genere-depuis-le-code.md), outil proposé, `orval` avec schémas Zod et client côté serveur : [ADR 0012](docs/adr/0012-orval-client-et-schemas-du-front.md)) : les régénérer ensuite, et commiter `frontend/src/analysis/api.gen.ts` dans la même PR.

```bash
docker compose run --rm dev sh -c "cd frontend && pnpm install --frozen-lockfile && pnpm api:types"
```

Ce qui est conçu mais pas encore développé est dans `docs/api/a-venir/` ([ADR 0010](docs/adr/0010-contrat-genere-depuis-le-code.md)).

### Rapport de tests
Un seul rapport [Allure](https://allurereport.org/) réunit les tests Rust, Vitest et Playwright. Celui de `main` est publié sur https://sbailleul.github.io/chara/tests/, échecs compris. Une PR le produit aussi (artefact `allure-report` de son exécution CI) sans rien publier.

En local (reconstruire d'abord l'image avec `docker compose build dev`, qui apporte `cargo-nextest`) :

```bash
docker compose run --rm dev sh -c "cd frontend && pnpm install --frozen-lockfile && rm -rf allure-results && mkdir -p allure-results/rust; pnpm test; pnpm test:e2e; (cd ../backend && rm -f target/nextest/ci/junit.xml; cargo nextest run --locked --profile ci; cp target/nextest/ci/junit.xml ../frontend/allure-results/rust/); pnpm report"
```

Les `;` sont voulus : un test en échec n'empêche pas le rapport, et une suite sans résultat y apparaît « cassée ». Le rapport est écrit dans `frontend/allure-report/` et se consulte en HTTP, sur http://localhost:5175 :

```bash
docker compose run --rm -p 127.0.0.1:5175:5175 dev sh -c "cd frontend && pnpm exec allure open allure-report --host 0.0.0.0 --port 5175"
```

#### Ce qui est publié
Le rapport est public, **même quand tout réussit** :
- les noms des tests et des suites, leur statut et leur durée ;
- les noms des étapes : touches, clics, navigations et assertions Playwright ; assertions Vitest avec les valeurs comparées ;
- pour un échec, le message et la trace (avec l'extrait de code pour Playwright).

`history.jsonl` garde le message et la trace des échecs jusqu'à 20 exécutions de `main` : corriger le test ne les efface pas aussitôt du site. Un test ne doit donc jamais manipuler de donnée réelle.

[Le script](frontend/scripts/allure-report.mjs) n'y met ni pièces jointes (traces, captures, journaux), ni nom de machine ; il rend les chemins relatifs, masque les jetons GitHub (les autres secrets ne sont pas reconnus), retire la mesure d'audience qu'Allure ajoute, et ne garde aucun rapport si un chemin personnel, un jeton GitHub ou cette mesure d'audience subsiste. [Son test](frontend/scripts/allure-report.test.mjs) tourne avec `pnpm test`.

Les doctests Rust ne passent pas par `nextest` : `cargo test --doc` les exécute, hors du rapport.

### Documentation
Le contenu de `docs/` est publié sur https://sbailleul.github.io/chara/ à chaque merge sur `main`, par le workflow CI. En local, sur http://localhost:5174 :

```bash
docker compose up docs
```

Failles connues dans les dépendances (aussi contrôlées en CI à chaque PR et chaque lundi) :

```bash
docker compose run --rm dev sh -c "cargo audit --file backend/Cargo.lock && (cd frontend && pnpm audit) && (cd docs && pnpm audit)"
```

Si votre UID n'est pas 1000, exporter `UID` et `GID` avant de construire.

## Licence
[MIT](LICENSE). Les skills tiers de `.claude/skills/` gardent leur propre licence, indiquée dans leur dossier.
