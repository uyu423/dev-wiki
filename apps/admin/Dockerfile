# syntax=docker/dockerfile:1
# From the root of the repository: docker build -f apps/admin/Dockerfile -t <name> .
# What the build may read is listed in Dockerfile.dockerignore. No secret is needed here; the server gets them when it starts.

# Pinned by digest. For a newer version change both: node:<version>-trixie-slim@sha256:<digest>
ARG NODE_IMAGE=node:24.24.0-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6

FROM ${NODE_IMAGE} AS build
WORKDIR /wiki
RUN npm install --global pnpm@10.25.0
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter dev-wiki-admin build && pnpm --filter dev-wiki-admin build:server
# The packages that are not in the bundle, without those for building
RUN pnpm --filter dev-wiki-admin deploy --legacy --prod /deploy

FROM ${NODE_IMAGE}
# Nothing here installs packages.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
# Owned by root, so the server cannot change its own files
COPY --from=build /deploy/node_modules ./node_modules
COPY --from=build /wiki/apps/admin/dist ./dist
# The guides that the model writes by are in it as well, see vite.server.config.ts.
COPY --from=build /wiki/apps/admin/dist-server ./dist-server
RUN echo '{"type":"module"}' > package.json
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/healthz`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist-server/main.js"]
