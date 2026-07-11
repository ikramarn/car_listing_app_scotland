FROM node:20-alpine AS builder

WORKDIR /app

# Copy root workspace files
COPY package.json package-lock.json tsconfig.base.json ./

# Copy shared package
COPY packages/shared/package.json packages/shared/tsconfig.json packages/shared/
COPY packages/shared/src/ packages/shared/src/

# Copy media-service package
COPY packages/media-service/package.json packages/media-service/tsconfig.json packages/media-service/
COPY packages/media-service/src/ packages/media-service/src/

# Install dependencies
RUN npm ci --workspace=@svm/shared --workspace=@svm/media-service --include-workspace-root

# Build shared first, then media-service
RUN npm run build --workspace=packages/shared
RUN npm run build --workspace=packages/media-service

# ── Production image ──────────────────────────────────────────────────────────
FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/media-service/package.json packages/media-service/

RUN npm ci --workspace=@svm/shared --workspace=@svm/media-service --include-workspace-root --omit=dev

COPY --from=builder /app/packages/shared/dist/ packages/shared/dist/
COPY --from=builder /app/packages/media-service/dist/ packages/media-service/dist/

ENV NODE_ENV=production
ENV PORT=3003

EXPOSE 3003

CMD ["node", "packages/media-service/dist/server.js"]
