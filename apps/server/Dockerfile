# NEXUS API + worker. Needs the host Docker socket to run agent computers (see docker-compose.yml).
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates libnss3-tools \
 && rm -rf /var/lib/apt/lists/*
COPY --from=docker:27-cli /usr/local/bin/docker /usr/local/bin/docker
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server apps/server
COPY apps/web/package.json apps/web/package.json
COPY sandbox sandbox
RUN npm ci --workspace @nexus/server --include-workspace-root --no-audit --no-fund \
 && npm install --prefix sandbox/browser-worker --no-audit --no-fund --no-package-lock
ENV SANDBOX_BROWSER_WORKER_DIR=/app/sandbox/browser-worker
WORKDIR /app/apps/server
EXPOSE 4000
CMD ["npx", "tsx", "src/index.ts"]
