# chara

Application web : front TanStack Start, back Rust. Produit cadré dans [docs/product/cadrage.md](docs/product/cadrage.md) (V1, décisions, étape après la V1). Questions ouvertes : durée de conservation d'un lien, hébergement.

## Équipe
La session principale orchestre l'équipe et délègue aux subagents de `.claude/agents/` :

| Agent | Rôle | Écrit dans |
|---|---|---|
| `chef-de-projet` | cadrage, priorités, revue des PRs | `docs/product/` |
| `architecte` | choix techniques, contrat des routes à venir | `docs/adr/`, `docs/api/a-venir/`, `docs/diagrams/` |
| `ux-designer` | parcours, maquettes, accessibilité | `docs/design/` |
| `dev-front` | TanStack Start, TypeScript | `frontend/` |
| `dev-back` | Rust | `backend/`, `docs/api/openapi.yaml` et `frontend/src/api/` (générés par orval, ADR 0012 ; jusqu'à la migration, `frontend/src/analysis/api.gen.ts`), `docs/api/a-venir/` (retrait du livré) |

## Déroulé d'une feature
1. `chef-de-projet` rédige l'issue GitHub avec ses critères d'acceptation.
2. `ux-designer` et `architecte` produisent maquette et contrat des routes à venir.
3. `dev-front` et `dev-back` implémentent, avec tests, sur une branche `feat/<issue>-<slug>`.
4. Une PR vers `main` est ouverte avec le modèle fourni.
5. `chef-de-projet` publie son avis en commentaire de la PR.
6. L'utilisateur relit et merge lui-même.

## Règles
- Jamais de commit ni de push direct sur `main`.
- Aucun agent ne merge ni n'approuve une PR.
- Une PR par feature, la plus petite possible.
- Les subagents qui codent en parallèle utilisent chacun un worktree (`isolation: "worktree"`).
- Issues, PRs et docs en français ; code, identifiants et routes en anglais.
- Dans une description de PR, chaque ADR cité est un lien vers son fichier, en URL absolue : `blob/main/…` s'il est sur `main`, sinon `blob/<sha du commit>/…`.

## Environnement
Ni Node ni Rust sur l'hôte : toute commande passe par `docker compose run --rm dev <commande>` (voir README).

## Skills et veille
Les skills du projet sont dans `.claude/skills/`. Les développeurs et l'architecte utilisent les dernières versions stables et consignent leur veille dans `docs/veille/`.
