# CareerOS: one image serving the built React app and the Express API together.
# Build:  docker build --build-arg CAREEROS_REVISION=$(git rev-parse HEAD) -t careeros:<tag> .
# The image contains no secrets: GEMINI_API_KEY and limits are supplied at run time.

FROM node:24.20.0-bookworm-slim AS build
# Optional URL prefix for a shared host (e.g. /careeros); it is compiled into the asset URLs.
ARG BASE_PATH=
ENV BASE_PATH=${BASE_PATH}
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.ts tsconfig.json server.ts ./
COPY src ./src
RUN npm run build

FROM node:24.20.0-bookworm-slim AS runtime
ARG CAREEROS_REVISION=unknown
ARG BASE_PATH=
LABEL org.opencontainers.image.title="careeros" \
      org.opencontainers.image.revision="${CAREEROS_REVISION}" \
      org.opencontainers.image.base-path="${BASE_PATH}"
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    AI_USAGE_FILE=/var/lib/careeros/ai-usage.json \
    BUILD_ID=${CAREEROS_REVISION} \
    BASE_PATH=${BASE_PATH} \
    NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY data ./data
COPY evaluation ./evaluation
# Application files are root-owned and read-only to the app; only the usage-counter directory is writable.
RUN install -d -o node -g node -m 700 /var/lib/careeros
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000'+(process.env.BASE_PATH||'')+'/api/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "--max-old-space-size=384", "dist/server.cjs"]
