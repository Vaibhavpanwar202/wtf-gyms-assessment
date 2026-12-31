# Build context is the repository root.
FROM node:22.20.0-alpine3.22 AS deps
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci

FROM deps AS build
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22.20.0-alpine3.22 AS test
WORKDIR /app/backend
COPY --from=deps --chown=node:node /app/node_modules /app/node_modules
COPY --chown=node:node backend/package.json backend/tsconfig.json backend/vitest.config.ts ./
COPY --chown=node:node backend/src ./src
COPY --chown=node:node backend/migrations ./migrations
COPY --chown=node:node backend/tests ./tests
COPY --chown=node:node review /app/review
RUN chown node:node /app /app/backend
USER node
CMD ["node", "/app/node_modules/vitest/vitest.mjs", "run"]

FROM node:22.20.0-alpine3.22 AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY backend/package.json ./
COPY backend/migrations ./migrations
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
