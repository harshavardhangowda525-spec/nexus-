FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
COPY apps/server/package.json apps/server/package.json
RUN npm ci --workspace @nexus/web --include-workspace-root --no-audit --no-fund
ARG NEXT_PUBLIC_API_PORT=4000
ARG NEXT_PUBLIC_WS_URL=
ENV NEXT_PUBLIC_API_PORT=$NEXT_PUBLIC_API_PORT NEXT_PUBLIC_WS_URL=$NEXT_PUBLIC_WS_URL
RUN npm run build -w @nexus/web

FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=build /app /app
WORKDIR /app/apps/web
EXPOSE 3000
CMD ["npx", "next", "start", "-p", "3000"]
