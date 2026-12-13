FROM node:22-alpine
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY backend/ .
COPY shared /shared
EXPOSE 3000 3001
CMD ["npm", "run", "dev"]
