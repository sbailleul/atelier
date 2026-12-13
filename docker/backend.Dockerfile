# Image de production du back (ADR 0011). Contexte : la racine du dépôt.
# Versions de base alignées sur docker/dev.Dockerfile.
FROM rust:1.100-bookworm AS build
WORKDIR /src
COPY backend/Cargo.toml backend/Cargo.lock ./
COPY backend/src ./src
# Les caches de montage restent hors de l'image ; le binaire est copié avant la fin de l'étape.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked \
 && install -D target/release/backend /out/backend

FROM debian:bookworm-slim
# ca-certificates : appels HTTPS vers api.github.com. curl : sonde de santé de Compose.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin app \
 && mkdir -p /data/snapshots \
 && chown -R app:app /data
COPY --from=build /out/backend /usr/local/bin/backend
# Aucun jeton dans l'image : GITHUB_TOKEN est fourni à l'exécution.
ENV BIND_ADDR=0.0.0.0:8081 \
    SNAPSHOT_DIR=/data/snapshots
USER 10001
EXPOSE 8081
ENTRYPOINT ["backend"]
