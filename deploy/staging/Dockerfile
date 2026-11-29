# Single same-origin staging image; existing development Dockerfiles are unchanged.
FROM node:22-alpine AS frontend-build
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
ENV VITE_API_BASE_URL=/api/v1 VITE_DEMO_FALLBACK=false
RUN npm run build

FROM node:22-alpine AS swagger-build
WORKDIR /build/docs
# Pin documentation-only dependencies, independent of both application lockfiles.
RUN npm install --no-save --no-package-lock --ignore-scripts --no-audit --no-fund swagger-ui-dist@5.34.1 yaml@2.8.1
COPY docs/openapi.yaml ./openapi.yaml
COPY deploy/staging/prepare-docs.mjs ./prepare-docs.mjs
RUN node prepare-docs.mjs

FROM node:22-alpine AS runtime
WORKDIR /app/backend
ENV NODE_ENV=production
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY backend/knexfile.cjs ./
COPY backend/src ./src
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
