# 0002 — Profil mémoire du backend

## Contexte
Le skill `rust-best-practices` demande par défaut un code sans allocation (« heapless » ou « allocation-free ») pour le traitement répété de requêtes. C'est disproportionné pour une API web Axum et Serde.

## Décision
Le backend suit le profil **allocation-conscious**. Un profil plus strict demande un ADR dédié et une mesure qui le justifie.

Les contrôles de CI propres au skill (profil `release-assertions`, test `no_alloc`) ne sont pas ajoutés.

## Conséquences
Les autres règles du skill s'appliquent.
