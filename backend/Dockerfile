FROM node:22-alpine
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY backend/ .
COPY shared /shared
# Seed validation reads the same poster bytes served by the frontend.
COPY frontend/public/posters/s08-modern/ /frontend/public/posters/s08-modern/
# Tracked contract for source-relative HTTP parity tests in the dev image.
COPY docs/openapi.yaml /docs/openapi.yaml
EXPOSE 3000 3001
CMD ["npm", "run", "dev"]
