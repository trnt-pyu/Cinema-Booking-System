# Single same-origin staging image; existing development Dockerfiles are unchanged.
FROM node:22.22.0-alpine AS frontend-build
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
COPY shared /build/shared
ENV VITE_API_BASE_URL=/api/v1 VITE_DEMO_FALLBACK=false
RUN npm run build

FROM node:22.22.0-alpine AS swagger-build
WORKDIR /build/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY backend/src ./src
COPY shared /build/shared
COPY backend/scripts/d13-openapi-check.mjs backend/scripts/d13-openapi-generate.mjs ./scripts/
COPY docs/openapi.yaml /build/docs/openapi.yaml
COPY deploy/staging/prepare-docs.mjs /build/docs/prepare-docs.mjs
RUN node scripts/d13-openapi-generate.mjs /build/docs/generated.json
WORKDIR /build/docs
RUN node prepare-docs.mjs

FROM axllent/mailpit:v1.33.1 AS mailpit

FROM node:22.22.0-alpine AS runtime
WORKDIR /app/backend
ENV NODE_ENV=production
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY backend/knexfile.cjs ./
COPY backend/src ./src
COPY shared /app/shared
COPY backend/db ./db
COPY backend/scripts/b12-upgrade-catalog.mjs backend/scripts/b12-refresh-schedule.mjs ./scripts/
COPY backend/scripts/s08-modern-preflight.mjs backend/scripts/s08-poster-bytes.mjs backend/scripts/s08-modern-upgrade.mjs ./scripts/
COPY deploy/staging/config.mjs deploy/staging/server.mjs deploy/staging/bundle-check.mjs deploy/staging/db-maintenance.mjs ./staging/
COPY --from=frontend-build /build/frontend/dist ./staging/public
# Resolve the validator's source-relative public root against the served build.
RUN mkdir -p /app/frontend && ln -s /app/backend/staging/public /app/frontend/public
COPY --from=swagger-build /build/docs/openapi.json ./staging/swagger/openapi.json
COPY deploy/staging/swagger-index.html ./staging/swagger/index.html
COPY deploy/staging/swagger-init.js ./staging/swagger/swagger-init.js
RUN apk add --no-cache openssl
COPY --from=mailpit /mailpit /usr/local/bin/mailpit
COPY backend/scripts/b12-provision-demo-accounts.mjs ./scripts/
COPY deploy/notification/init.sql ./cloud-demo/notification.sql
COPY deploy/cloud-demo/*.mjs ./cloud-demo/
USER node
EXPOSE 10000
CMD ["node", "cloud-demo/start.mjs"]
