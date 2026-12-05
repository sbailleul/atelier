# 0001 — Socle technique

## Contexte
Le produit n'est pas encore cadré. L'équipe a besoin d'un socle exécutable sans rien installer sur l'hôte hormis Docker.

## Décision
- Front TanStack Start (TypeScript, pnpm, oxlint, oxfmt, Tailwind CSS v4, Vitest) ; back Rust avec Axum.
- Le front appelle l'API côté serveur (server functions) : pas de CORS.
- Une seule image de développement (Rust + Node) pour Compose et le devcontainer.
- Pas de base de données ni d'image de production tant que le produit ne les demande pas.

## Conséquences
Image de développement volumineuse, mais un seul environnement à maintenir.
