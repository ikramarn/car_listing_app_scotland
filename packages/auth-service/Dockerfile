FROM node:20-alpine AS builder

WORKDIR /app

# Copy root workspace files
COPY package.json package-lock.json tsconfig.base.json ./

# Copy shared package
COPY packages/shared/package.json packages/shared/tsconfig.json packages/shared/
COPY packages/shared/src/ packages/shared/src/

# Copy auth-service package
COPY packages/auth-service/package.json packages/auth-service/tsconfig.json packages/auth-service/
COPY packages/auth-service/src/ packages/auth-service/src/

# Install dependencies
RUN npm ci --workspace=@svm/shared --workspace=@svm/auth-service --include-workspace-root

# Build shared first, then auth-service
RUN npm run build --workspace=packages/shared
RUN npm run build --workspace=packages/auth-service

# ── Production image ──────────────────────────────────────────────────────────
FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/auth-service/package.json packages/auth-service/

RUN npm ci --workspace=@svm/shared --workspace=@svm/auth-service --include-workspace-root --omit=dev

COPY --from=builder /app/packages/shared/dist/ packages/shared/dist/
COPY --from=builder /app/packages/auth-service/dist/ packages/auth-service/dist/

ENV NODE_ENV=production
ENV PORT=3001

EXPOSE 3001

CMD ["node", "packages/auth-service/dist/server.js"]
