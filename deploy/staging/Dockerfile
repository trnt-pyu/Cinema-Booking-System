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
WORKDIR /build/docs
# Documentation-only dependencies have their own committed lockfile.
COPY deploy/staging/swagger-deps/package.json deploy/staging/swagger-deps/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY docs/openapi.yaml ./openapi.yaml
COPY deploy/staging/prepare-docs.mjs ./prepare-docs.mjs
RUN node prepare-docs.mjs

FROM node:22.22.0-alpine AS runtime
WORKDIR /app/backend
ENV NODE_ENV=production
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY backend/knexfile.cjs ./
COPY backend/src ./src
COPY shared /app/shared
COPY backend/db ./db
COPY deploy/staging/config.mjs deploy/staging/server.mjs deploy/staging/bundle-check.mjs deploy/staging/db-maintenance.mjs ./staging/
COPY --from=frontend-build /build/frontend/dist ./staging/public
COPY --from=swagger-build /build/docs/openapi.json ./staging/swagger/openapi.json
COPY --from=swagger-build /build/docs/node_modules/swagger-ui-dist/swagger-ui-bundle.js /build/docs/node_modules/swagger-ui-dist/swagger-ui.css ./staging/swagger/
COPY deploy/staging/swagger-index.html ./staging/swagger/index.html
COPY deploy/staging/swagger-init.js ./staging/swagger/swagger-init.js
USER node
EXPOSE 3000
CMD ["node", "staging/server.mjs"]
