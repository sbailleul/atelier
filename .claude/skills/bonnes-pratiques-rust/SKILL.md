---
name: bonnes-pratiques-rust
description: Bonnes pratiques et optimisation Rust. À utiliser pour tout code dans backend/.
---

# Rust

Complète le skill `rust-best-practices` avec les choix du projet. En cas de conflit, ce fichier et les ADR priment (voir `docs/adr/0002-profil-memoire-backend.md`).

## Code
- Erreurs typées et propagées avec `?` ; pas de `unwrap`/`expect`/`panic` hors tests.
- Emprunter plutôt que cloner ; `&str` et slices dans les signatures.
- Types qui rendent les états invalides impossibles ; pas d'`unsafe` sans ADR.
- Async : aucun appel bloquant dans une tâche Tokio, aucun verrou tenu à travers un `.await`, canaux bornés, délais sur les appels externes.
- Tests unitaires pour le domaine, tests d'intégration dans `backend/tests/` pour l'API.

## Performance
- Mesurer avant d'optimiser (Criterion, flamegraph) et donner les chiffres avant/après dans la PR.
- Chemins chauds : éviter allocations et clones inutiles, préallouer, préférer les itérateurs.
- Vérifier la complexité des algorithmes avant les micro-optimisations.

## Avant la PR
`cargo fmt --check`, `cargo clippy --all-targets --locked -- -D warnings`, `cargo test --locked`.
