# ============================================================================
# deploy.ps1 — Build Docker images and deploy to local Docker Desktop K8s
# Scotland Vehicle Marketplace
# ============================================================================

$ErrorActionPreference = "Stop"

$DOCKER = "C:\Program Files\Docker\Docker\resources\bin\docker.exe"
$KUBECTL = "C:\Program Files\Docker\Docker\resources\bin\kubectl.exe"
$ROOT = Split-Path -Parent $PSScriptRoot

Write-Host "=== Scotland Vehicle Marketplace — Local K8s Deployment ===" -ForegroundColor Cyan

# ── Step 1: Build Docker images ─────────────────────────────────────────────
Write-Host "`n[1/4] Building Docker images..." -ForegroundColor Yellow

Write-Host "  Building svm/auth-service:local..."
& $DOCKER build -t svm/auth-service:local -f "$ROOT\packages\auth-service\Dockerfile" $ROOT

Write-Host "  Building svm/listing-service:local..."
& $DOCKER build -t svm/listing-service:local -f "$ROOT\packages\listing-service\Dockerfile" $ROOT

Write-Host "  Building svm/media-service:local..."
& $DOCKER build -t svm/media-service:local -f "$ROOT\packages\media-service\Dockerfile" $ROOT

Write-Host "  Building svm/chat-service:local..."
& $DOCKER build -t svm/chat-service:local -f "$ROOT\packages\chat-service\Dockerfile" $ROOT

Write-Host "  All images built successfully!" -ForegroundColor Green

# ── Step 2: Create namespace ────────────────────────────────────────────────
Write-Host "`n[2/4] Creating Kubernetes namespace..." -ForegroundColor Yellow
& $KUBECTL apply -f "$PSScriptRoot\namespace.yaml"

# ── Step 3: Deploy infrastructure (Postgres + Redis) ────────────────────────
Write-Host "`n[3/4] Deploying infrastructure..." -ForegroundColor Yellow
& $KUBECTL apply -f "$PSScriptRoot\configmap.yaml"
& $KUBECTL apply -f "$PSScriptRoot\postgres.yaml"
& $KUBECTL apply -f "$PSScriptRoot\redis.yaml"

Write-Host "  Waiting for Postgres to be ready..."
& $KUBECTL wait --for=condition=ready pod -l app=postgres -n svm --timeout=120s

Write-Host "  Waiting for Redis to be ready..."
& $KUBECTL wait --for=condition=ready pod -l app=redis -n svm --timeout=60s

# ── Step 4: Deploy application services ─────────────────────────────────────
Write-Host "`n[4/4] Deploying application services..." -ForegroundColor Yellow
& $KUBECTL apply -f "$PSScriptRoot\services.yaml"
& $KUBECTL apply -f "$PSScriptRoot\api-gateway.yaml"

Write-Host "`n  Waiting for all pods to be ready..."
& $KUBECTL wait --for=condition=ready pod -l app=auth-service -n svm --timeout=120s
& $KUBECTL wait --for=condition=ready pod -l app=listing-service -n svm --timeout=120s
& $KUBECTL wait --for=condition=ready pod -l app=media-service -n svm --timeout=120s
& $KUBECTL wait --for=condition=ready pod -l app=chat-service -n svm --timeout=120s
& $KUBECTL wait --for=condition=ready pod -l app=api-gateway -n svm --timeout=60s

# ── Done ────────────────────────────────────────────────────────────────────
Write-Host "`n=== Deployment Complete! ===" -ForegroundColor Green
Write-Host ""
Write-Host "API Gateway is accessible at: http://localhost:30080" -ForegroundColor Cyan
Write-Host ""
Write-Host "Test it:"
Write-Host "  curl http://localhost:30080/health"
Write-Host "  curl http://localhost:30080/listings"
Write-Host ""
Write-Host "To check pod status:"
Write-Host "  kubectl get pods -n svm"
Write-Host ""
