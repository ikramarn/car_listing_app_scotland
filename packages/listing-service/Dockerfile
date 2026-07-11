FROM node:20-alpine AS builder

WORKDIR /app

# Copy root workspace files
COPY package.json package-lock.json tsconfig.base.json ./

# Copy shared package
COPY packages/shared/package.json packages/shared/tsconfig.json packages/shared/
COPY packages/shared/src/ packages/shared/src/

# Copy listing-service package
COPY packages/listing-service/package.json packages/listing-service/tsconfig.json packages/listing-service/
COPY packages/listing-service/src/ packages/listing-service/src/

# Install dependencies
RUN npm ci --workspace=@svm/shared --workspace=@svm/listing-service --include-workspace-root

# Build shared first, then listing-service
RUN npm run build --workspace=packages/shared
RUN npm run build --workspace=packages/listing-service

# ── Production image ──────────────────────────────────────────────────────────
FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/listing-service/package.json packages/listing-service/

RUN npm ci --workspace=@svm/shared --workspace=@svm/listing-service --include-workspace-root --omit=dev

COPY --from=builder /app/packages/shared/dist/ packages/shared/dist/
COPY --from=builder /app/packages/listing-service/dist/ packages/listing-service/dist/

ENV NODE_ENV=production
ENV PORT=3002

EXPOSE 3002

CMD ["node", "packages/listing-service/dist/server.js"]
