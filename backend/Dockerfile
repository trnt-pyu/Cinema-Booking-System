FROM node:22-alpine
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY backend/ .
COPY shared /shared
# Tracked contract for source-relative HTTP parity tests in the dev image.
COPY docs/openapi.yaml /docs/openapi.yaml
EXPOSE 3000 3001
CMD ["npm", "run", "dev"]
