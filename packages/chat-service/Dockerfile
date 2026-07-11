FROM node:20-alpine AS builder

WORKDIR /app

# Copy root workspace files
COPY package.json package-lock.json tsconfig.base.json ./

# Copy shared package
COPY packages/shared/package.json packages/shared/tsconfig.json packages/shared/
COPY packages/shared/src/ packages/shared/src/

# Copy chat-service package
COPY packages/chat-service/package.json packages/chat-service/tsconfig.json packages/chat-service/
COPY packages/chat-service/src/ packages/chat-service/src/

# Install dependencies
RUN npm ci --workspace=@svm/shared --workspace=@svm/chat-service --include-workspace-root

# Build shared first, then chat-service
RUN npm run build --workspace=packages/shared
RUN npm run build --workspace=packages/chat-service

# ── Production image ──────────────────────────────────────────────────────────
FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/chat-service/package.json packages/chat-service/

RUN npm ci --workspace=@svm/shared --workspace=@svm/chat-service --include-workspace-root --omit=dev

COPY --from=builder /app/packages/shared/dist/ packages/shared/dist/
COPY --from=builder /app/packages/chat-service/dist/ packages/chat-service/dist/

ENV NODE_ENV=production
ENV PORT=3004

EXPOSE 3004

CMD ["node", "packages/chat-service/dist/server.js"]
