FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 CI=true
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY patches patches
COPY packages/contracts/package.json packages/contracts/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @cediah/web... --filter @cediah/contracts...
COPY packages/contracts packages/contracts
COPY apps/web apps/web
ENV NEXT_PUBLIC_SITE_URL=https://koraz.app NEXT_PUBLIC_MEDIA_DISABLED=true
RUN pnpm --filter @cediah/contracts build && NODE_OPTIONS=--max-old-space-size=1792 pnpm --filter @cediah/web build && test -f apps/web/.next/standalone/apps/web/server.js

FROM node:24-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 NEXT_PUBLIC_SITE_URL=https://koraz.app NEXT_PUBLIC_MEDIA_DISABLED=true
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
