---
name: bonnes-pratiques-tanstack
description: Bonnes pratiques TanStack Start et tests UI. À utiliser pour tout code dans frontend/.
---

# TanStack Start

## Documentation de référence
Les paquets installés embarquent des skills officiels, alignés sur la version utilisée. Lis ceux qui concernent la tâche :
`frontend/node_modules/.pnpm/@tanstack+*/node_modules/@tanstack/{react-start,react-router,start-client-core,start-server-core,router-core,router-plugin}/skills/**/SKILL.md`

Ce dossier est caché : cherche avec `find frontend/node_modules/.pnpm -path "*@tanstack/*/skills/*" -name SKILL.md`.

## Outils
- pnpm uniquement, jamais npm ni npx.
- Lint avec oxlint et format avec oxfmt ; ni Biome, ni ESLint, ni Prettier.

## Styles
Tailwind CSS v4. Les exemples des skills Tailwind tiers utilisent Radix, CVA ou React Hook Form : n'ajoute ces dépendances que si une feature le justifie.

## Code
- TypeScript strict, pas de `any` ; données externes validées.
- Chargement par les `loader` ; accès serveur par server functions (`src/server/`).
- Aucun secret ni logique métier côté client.
- Composants de présentation séparés des routes, donc testables.
- HTML sémantique, navigation clavier.

## Tests UI
- Composants et logique : Vitest.
- Parcours : Playwright, dans `frontend/e2e/`, avec des sélecteurs par rôle et libellé, sans attente fixe.
- Chaque écran couvre les états vide, chargement, erreur et succès de la maquette.
- Playwright n'est pas encore installé : la première feature avec interface l'ajoute (dépendance, service Compose avec navigateurs, job CI).

## Avant la PR
`pnpm check`, `pnpm build`, `pnpm typecheck`, `pnpm test`.
