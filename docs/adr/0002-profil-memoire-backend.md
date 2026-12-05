# 0002 — Profil mémoire du backend

## Contexte
Le skill `rust-best-practices` demande par défaut un code sans allocation (« heapless » ou « allocation-free ») pour le traitement répété de requêtes. C'est disproportionné pour une API web Axum et Serde.

## Décision
Le backend suit le profil **allocation-conscious**. Un profil plus strict demande un ADR dédié et une mesure qui le justifie.

## Règles retenues
- Les règles de code du skill (types, ownership, erreurs typées, travail borné).
- `#![forbid(unsafe_code)]` et profil mémoire déclaré en tête de crate.
- En CI : `cargo fmt --check`, `cargo clippy --all-targets --locked -- -D warnings`, `cargo test --locked`.

## Règles non retenues pour l'instant
- `--workspace` et `--all-features` (une seule crate, aucune feature).
- Profil `release-assertions`, `overflow-checks` en release, test `no_alloc`.
- Lints supplémentaires (`missing_docs`, `pedantic`, `unwrap_used`, `panic`, etc.).

## Conséquences
Une revue n'exige pas les règles non retenues. Les ajouter fait l'objet d'une PR qui met cet ADR à jour.
