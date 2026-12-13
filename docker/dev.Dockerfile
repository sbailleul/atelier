# Image de développement commune : Rust + Node
FROM node:26-bookworm-slim AS node

FROM rust:1.100-bookworm
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && npm install -g --prefix /usr/local pnpm@12.26.0 \
 && rustup component add rustfmt clippy rust-analyzer rust-src \
 && cargo install watchexec-cli --locked \
 && cargo install cargo-audit --locked --version 0.23.0 \
 && cargo install cargo-nextest --locked --version 0.9.152

# Browser for the end-to-end tests. Same version as @playwright/test in frontend/package.json.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN pnpm dlx playwright@1.65.2 install --with-deps --only-shell chromium

ARG UID=1000
ARG GID=1000
RUN groupadd -o -g "$GID" dev && useradd -o -m -u "$UID" -g "$GID" -s /bin/bash dev \
 && mkdir -p /home/dev/target /home/dev/pnpm-store /home/dev/snapshots \
 && chown -R dev:dev /home/dev /usr/local/cargo
ENV CARGO_TARGET_DIR=/home/dev/target
ENV pnpm_config_store_dir=/home/dev/pnpm-store
USER dev
WORKDIR /workspace
