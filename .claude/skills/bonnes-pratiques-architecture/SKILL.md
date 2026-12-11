---
name: bonnes-pratiques-architecture
description: Règles d'architecture et diagrammes animés des cas d'usage. À utiliser pour une décision technique, une revue d'architecture ou un cas d'usage.
---

# Architecture

## Règles à faire respecter
- Contrat des routes à venir écrit avant le code (`docs/api/a-venir/`) ; `docs/api/openapi.yaml` est généré depuis le code Rust (ADR 0010) et le front en tire ses types.
- Logique métier dans le back, indépendante du framework HTTP ; handlers minces.
- Dépendances dirigées vers le domaine ; pas d'abstraction sans second usage.
- Validation des entrées aux frontières ; aucun secret dans le dépôt.
- Décision structurante = ADR dans `docs/adr/`.

## Revue d'une PR
Vérifie ces règles sur le diff et commente avec `gh pr comment`, en commençant par `Avis architecte :`. N'approuve et ne merge jamais.

## Diagrammes animés
Pour chaque cas d'usage, crée `docs/diagrams/<cas>.html` :
- fichier autonome : SVG + CSS/JavaScript, sans CDN ni dépendance ;
- acteurs et composants, puis messages animés étape par étape avec une légende ;
- boutons lecture, pause, étape suivante ; respect de `prefers-reduced-motion` ;
- le chemin d'erreur principal en plus du chemin nominal.
Ouvre le rendu pour le vérifier si un navigateur est disponible ; sinon, dis qu'il n'a pas été vérifié.
