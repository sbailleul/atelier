# Image de développement commune : Rust + Node
FROM node:26-bookworm-slim AS node

FROM rust:1.100-bookworm
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && rustup component add rustfmt clippy rust-analyzer rust-src \
 && cargo install watchexec-cli --locked

ARG UID=1000
ARG GID=1000
RUN groupadd -o -g "$GID" dev && useradd -o -m -u "$UID" -g "$GID" -s /bin/bash dev \
 && mkdir -p /home/dev/target \
 && chown -R dev:dev /home/dev /usr/local/cargo
ENV CARGO_TARGET_DIR=/home/dev/target
USER dev
WORKDIR /workspace
