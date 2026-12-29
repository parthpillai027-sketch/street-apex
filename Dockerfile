# The whole game in one container on $PORT. Any host that runs a Dockerfile can use it.
FROM node:22-bookworm
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build && rm -rf web/.next/cache

ENV NODE_ENV=production
CMD ["node", "scripts/host.mjs"]
