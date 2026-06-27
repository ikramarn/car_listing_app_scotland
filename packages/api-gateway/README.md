# API Gateway — Scotland Vehicle Marketplace

OpenResty (NGINX + LuaJIT) gateway that provides TLS termination, JWT validation, and path-prefix routing for all four backend microservices.

---

## Directory structure

```
packages/api-gateway/
├── Dockerfile
├── README.md
└── nginx/
    ├── nginx.conf          # Main config: worker processes, http context, correlation-ID map
    └── conf.d/
        ├── upstream.conf   # Upstream backend definitions
        └── default.conf    # Server blocks (HTTP redirect + HTTPS routing)
```

---

## Routing table

| Path prefix | Backend service | Auth required |
|---|---|---|
| `POST /auth/register` | auth-service:3001 | No |
| `POST /auth/login` | auth-service:3001 | No |
| `GET /auth/verify-email` | auth-service:3001 | No |
| `/auth/*` (all other) | auth-service:3001 | Yes — JWT |
| `GET /listings` (exact) | listing-service:3002 | No |
| `/listings/*` | listing-service:3002 | Yes — JWT |
| `/media/*` | media-service:3003 | Yes — JWT |
| `/chat/*` | chat-service:3004 | Yes — JWT |
| Everything else | — | — → 404 |

JWT validation is performed via an `auth_request` subrequest to `Auth_Service GET /auth/validate-token`. A 401 response from the subrequest is forwarded to the client unchanged.

---

## TLS certificates

Certificates are expected at:

| Path | Content |
|---|---|
| `/etc/ssl/certs/tls.crt` | PEM certificate (+ intermediate chain) |
| `/etc/ssl/private/tls.key` | PEM private key |

In Kubernetes these are mounted from a `Secret` of type `kubernetes.io/tls`:

```yaml
# Example Secret (created externally by cert-manager or manually):
apiVersion: v1
kind: Secret
metadata:
  name: api-gateway-tls
  namespace: scotland-marketplace
type: kubernetes.io/tls
data:
  tls.crt: <base64-encoded certificate chain>
  tls.key: <base64-encoded private key>
```

Mount the secret in the Deployment:

```yaml
volumes:
  - name: tls-secret
    secret:
      secretName: api-gateway-tls
containers:
  - name: api-gateway
    volumeMounts:
      - name: tls-secret
        mountPath: /etc/ssl/certs
        subPath: tls.crt
      - name: tls-secret
        mountPath: /etc/ssl/private
        subPath: tls.key
```

---

## Correlation IDs

Every request receives an `X-Correlation-ID` header before being proxied:

- If the inbound request already carries `X-Correlation-ID`, that value is reused.
- Otherwise, NGINX generates a unique ID from `$request_id` (32 hex characters).

All upstream services receive the header and must include it in their log entries and error responses to enable end-to-end distributed tracing.

---

## Building the image

```bash
# From the monorepo root
docker build -t scotland-marketplace/api-gateway:latest packages/api-gateway

# Or from within the api-gateway package
cd packages/api-gateway
docker build -t scotland-marketplace/api-gateway:latest .
```

---

## Running locally (development / smoke test)

> **Note:** You must provide your own TLS certificate and key. Self-signed certificates are acceptable for local testing.

```bash
# Generate a self-signed certificate (for local use only)
openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout tls.key -out tls.crt \
  -subj "/CN=localhost"

docker run --rm -p 80:80 -p 443:443 \
  -v "$(pwd)/tls.crt:/etc/ssl/certs/tls.crt:ro" \
  -v "$(pwd)/tls.key:/etc/ssl/private/tls.key:ro" \
  --add-host auth-service:host-gateway \
  --add-host listing-service:host-gateway \
  --add-host media-service:host-gateway \
  --add-host chat-service:host-gateway \
  scotland-marketplace/api-gateway:latest
```

Replace `host-gateway` with the actual IP or hostname where your backend services are listening, or use Docker Compose to run the full stack.

---

## Environment variables

The NGINX configuration does not read environment variables directly. All backend hostnames are resolved via DNS at runtime using the names defined in `upstream.conf`:

| Hostname | Resolved by | Default port |
|---|---|---|
| `auth-service` | Kubernetes DNS (ClusterIP Service) | 3001 |
| `listing-service` | Kubernetes DNS (ClusterIP Service) | 3002 |
| `media-service` | Kubernetes DNS (ClusterIP Service) | 3003 |
| `chat-service` | Kubernetes DNS (ClusterIP Service) | 3004 |

In non-Kubernetes environments, add entries to `/etc/hosts` or use a custom DNS resolver.

---

## Timeouts and error codes

| Scenario | HTTP status | Notes |
|---|---|---|
| Plain HTTP request | 301 | Redirected to HTTPS |
| Valid JWT or public endpoint | — | Request proxied to backend |
| Missing / expired / invalid JWT | 401 | Returned by `auth_request` subrequest |
| Unmatched path prefix | 404 | Catch-all `location /` block |
| Backend unreachable within 30 s | 503 | `proxy_connect_timeout` / `proxy_read_timeout` |
