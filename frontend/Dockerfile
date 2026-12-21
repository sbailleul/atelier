# Image de production du front (ADR 0011). Contexte de construction : frontend/.
# Aucun secret ici : SNAPSHOT_CONTACT_EMAIL, CLIENT_IP_HEADER et BACKEND_URL
# sont lues à l'exécution, depuis l'environnement du conteneur.

FROM node:26-bookworm-slim AS base
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Même version de pnpm que le champ packageManager.
RUN npm install --global "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1]")"

# Dépendances d'exécution seules.
FROM base AS deps
RUN pnpm install --frozen-lockfile --prod

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:26-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
WORKDIR /app
# Fichiers appartenant à root : lecture seule pour l'utilisateur d'exécution.
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json server.mjs ./
USER node
EXPOSE 3000
# Même commande que `pnpm start` : server.mjs importe dist/server/server.js, donc src/server.ts
# (avertissements de démarrage), et sert dist/client. Pas le CLI de srvx : il journalise
# chaque URL, y compris /s/<id> (ADR 0009).
CMD ["node", "server.mjs"]
