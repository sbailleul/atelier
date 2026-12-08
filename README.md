# atelier

Nom provisoire. Front TanStack Start, back Rust, développés par une équipe d'agents Claude Code (voir [CLAUDE.md](CLAUDE.md)).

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

### VS Code
Ouvrir `atelier.code-workspace`, puis « Dev Containers: Reopen in Container ». Lancer la tâche `dev` (arrêter d'abord `docker compose up`, qui utilise les mêmes ports).

### Vérifications
```bash
docker compose run --rm dev sh -c "cd backend && cargo fmt --check && cargo clippy --all-targets --locked -- -D warnings && cargo test --locked"
```
```bash
docker compose run --rm dev sh -c "cd frontend && pnpm install --frozen-lockfile && pnpm check && pnpm build && pnpm typecheck && pnpm test"
```

Tests de bout en bout (Playwright, Chromium inclus dans l'image : la reconstruire avec `docker compose build dev` après un changement de version) :

```bash
docker compose run --rm dev sh -c "cd frontend && pnpm install --frozen-lockfile && pnpm test:e2e"
```

### Rapport de tests
Un seul rapport [Allure](https://allurereport.org/) réunit les tests Rust, Vitest et Playwright. Celui de `main` est publié sur https://sbailleul.github.io/atelier/tests/, échecs compris. Une PR le produit aussi (artefact `allure-report` de son exécution CI) sans rien publier.

En local (reconstruire d'abord l'image avec `docker compose build dev`, qui apporte `cargo-nextest`) :

```bash
docker compose run --rm dev sh -c "cd frontend && pnpm install --frozen-lockfile && rm -rf allure-results && mkdir -p allure-results/rust; pnpm test; pnpm test:e2e; (cd ../backend && rm -f target/nextest/ci/junit.xml; cargo nextest run --locked --profile ci; cp target/nextest/ci/junit.xml ../frontend/allure-results/rust/); pnpm report"
```

Les `;` sont voulus : un test en échec n'empêche pas le rapport, et une suite sans résultat y apparaît « cassée ». Le rapport est écrit dans `frontend/allure-report/` et se consulte en HTTP, sur http://localhost:5175 :

```bash
docker compose run --rm -p 127.0.0.1:5175:5175 dev sh -c "cd frontend && pnpm exec allure open allure-report --host 0.0.0.0 --port 5175"
```

Le rapport est public : [le script](frontend/scripts/allure-report.mjs) n'y met ni pièces jointes (traces, captures, journaux), ni nom de machine, ni chemin absolu, retire la mesure d'audience qu'Allure ajoute, et échoue si l'une de ces données subsiste. Un message d'échec, lui, est publié (jetons GitHub et chemins masqués) : un test ne doit jamais y mettre de donnée réelle.

Les doctests Rust ne passent pas par `nextest` : `cargo test --doc` les exécute, hors du rapport.

### Documentation
Le contenu de `docs/` est publié sur https://sbailleul.github.io/atelier/ à chaque merge sur `main`, par le workflow CI. En local, sur http://localhost:5174 :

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
