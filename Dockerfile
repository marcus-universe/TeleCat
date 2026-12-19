# syntax=docker/dockerfile:1
# TeleCat sync server + web UI: static Rust binary in a scratch image (no Node, no nginx at runtime).

# ---- 1. Web UI (Nuxt SPA, served from /) ----
FROM node:24-alpine AS web
WORKDIR /app
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NUXT_APP_BASE_URL=/ NUXT_PUBLIC_API_BASE=
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY patches ./patches
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm generate

# ---- 2. Server binary (musl, statically linked) ----
FROM rust:1-alpine AS server
RUN apk add --no-cache musl-dev
WORKDIR /src
# Dependencies first (cached unless Cargo.toml/lock change)
COPY crates/telecat-server/Cargo.toml crates/telecat-server/Cargo.lock ./
RUN mkdir src && echo "fn main() {}" > src/main.rs && touch src/lib.rs \
	&& cargo build --release --locked && rm -rf src
COPY crates/telecat-server/src ./src
RUN touch src/main.rs src/lib.rs && cargo build --release --locked \
	&& mkdir -p /out/data && cp target/release/telecat-server /out/

# ---- 3. Runtime ----
FROM scratch
COPY --from=server /out/telecat-server /telecat-server
COPY --from=server --chown=10001:10001 /out/data /data
COPY --from=web /app/.output/public /public
ENV TELECAT_STATIC_DIR=/public \
	TELECAT_PORT=4000 \
	DATABASE_URL=sqlite:///data/telecat.sqlite \
	RUST_LOG=info
USER 10001:10001
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["/telecat-server", "healthcheck"]
ENTRYPOINT ["/telecat-server"]
