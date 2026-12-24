# syntax=docker/dockerfile:1

ARG MIERU_VERSION=3.41.0

# 1) Build Web UI
FROM node:26-bookworm-slim AS web-build
WORKDIR /build/web
COPY web/package.json ./
RUN npm install
COPY web/ ./
RUN npm run build

# 2) Build Server
FROM node:26-bookworm-slim AS server-build
WORKDIR /build/server
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY server/package.json ./
RUN npm install
COPY server/ ./
RUN npm run build && npm prune --omit=dev

# 3) Download official mita & mieru binaries (with SHA-256 verification)
FROM debian:bookworm-slim AS mita-fetch
ARG MIERU_VERSION
ARG TARGETARCH
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates tar && rm -rf /var/lib/apt/lists/*
RUN set -eu; \
    ARCH="${TARGETARCH:-}"; \
    if [ -z "$ARCH" ]; then \
      case "$(uname -m)" in \
        x86_64) ARCH=amd64 ;; \
        aarch64|arm64) ARCH=arm64 ;; \
        *) echo "Unsupported arch: $(uname -m)" >&2; exit 1 ;; \
      esac; \
    fi; \
    BASE="https://github.com/enfein/mieru/releases/download/v${MIERU_VERSION}"; \
    for NAME in mita mieru; do \
      TAR="${NAME}_${MIERU_VERSION}_linux_${ARCH}.tar.gz"; \
      curl -fsSL "${BASE}/${TAR}" -o "/tmp/${TAR}"; \
      curl -fsSL "${BASE}/${TAR}.sha256.txt" -o "/tmp/${TAR}.sha256.txt"; \
      (cd /tmp && EXPECTED="$(awk '{print $1}' "${TAR}.sha256.txt")" && echo "${EXPECTED}  ${TAR}" | sha256sum -c -); \
      mkdir -p "/tmp/${NAME}-extract"; \
      tar -xzf "/tmp/${TAR}" -C "/tmp/${NAME}-extract"; \
      BIN="$(find "/tmp/${NAME}-extract" -type f -name "${NAME}" | head -n 1)"; \
      test -n "$BIN"; \
      install -m 0755 "$BIN" "/usr/local/bin/${NAME}"; \
      "/usr/local/bin/${NAME}" version; \
    done

# 4) Runtime image
FROM node:26-bookworm-slim AS runtime
ARG MIERU_VERSION
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
      tini \
      openssl \
      curl \
      ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY --from=mita-fetch /usr/local/bin/mita /usr/local/bin/mita
COPY --from=mita-fetch /usr/local/bin/mieru /usr/local/bin/mieru
COPY --from=server-build /build/server/package.json ./server/package.json
COPY --from=server-build /build/server/node_modules ./server/node_modules
COPY --from=server-build /build/server/dist ./server/dist
COPY --from=web-build /build/web/dist ./web/dist

RUN mkdir -p /data /var/run/deimos

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=9443
ENV DATA_DIR=/data
ENV RUN_DIR=/var/run/deimos
ENV MITA_BIN=/usr/local/bin/mita
ENV MIERU_BIN=/usr/local/bin/mieru
ENV MIERU_VERSION=${MIERU_VERSION}
ENV WEB_DIST_DIR=/app/web/dist
ENV TRUST_PROXY=true

VOLUME ["/data"]
EXPOSE 9443

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsSk http://127.0.0.1:${PORT}/healthz || curl -fsSk https://127.0.0.1:${PORT}/healthz || exit 1

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server/dist/index.js"]
