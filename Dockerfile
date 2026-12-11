# The site is static: Bun builds dist/, nginx serves it.
# Server config (caching, headers, 404): deploy/nginx.conf. Background: docs/deploy-vps.md.
ARG BUN_VERSION=1.4.3
FROM oven/bun:${BUN_VERSION} AS build
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
# A rehosted copy: no short-link storage and no Google sign-in, so nothing in the page
# contacts the public services (docs/deploy-vps.md).
ENV PERFBOARD_PROJECTS_URL=off \
    PERFBOARD_GOOGLE_CLIENT_ID=off
RUN bun run build

FROM nginx:1.29-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
