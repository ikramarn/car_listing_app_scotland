# =============================================================================
# Dockerfile — API Gateway (OpenResty)
# Scotland Vehicle Marketplace
#
# OpenResty is NGINX bundled with LuaJIT and a curated set of Lua modules.
# It is used here in a plain NGINX capacity; the Lua runtime is available
# for future scripting needs without changing the base image.
# =============================================================================

FROM openresty/openresty:1.25.3.1-alpine

# ---------------------------------------------------------------------------
# Copy NGINX configuration
# ---------------------------------------------------------------------------

# Main configuration file (replaces the default openresty nginx.conf)
COPY nginx/nginx.conf /usr/local/openresty/nginx/conf/nginx.conf

# Virtual-host and upstream configuration included from nginx.conf
COPY nginx/conf.d/ /etc/nginx/conf.d/

# ---------------------------------------------------------------------------
# Expose ports
#   80  — HTTP (redirects to HTTPS)
#   443 — HTTPS (TLS termination)
# ---------------------------------------------------------------------------
EXPOSE 80 443

# ---------------------------------------------------------------------------
# Run OpenResty in the foreground (required for Docker / Kubernetes)
# ---------------------------------------------------------------------------
CMD ["openresty", "-g", "daemon off;"]
