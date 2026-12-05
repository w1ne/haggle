# syntax=docker/dockerfile:1
#
# Build from the repository root:  docker build -t pariti-bridge bridge/
# Run:  docker run --env-file .env -p 127.0.0.1:8787:8787 pariti-bridge
#
# Build and run stages use the same Debian release (13, trixie), so the glibc that the
# binary links against is the one in the run image.

FROM rust:1.100.1-trixie AS build
WORKDIR /src
COPY . .
# rust-toolchain.toml pins the same toolchain as this image. If it also lists components
# (rustfmt, clippy) that the image does not have, rustup downloads them here.
# The cache mounts keep the crate registry and target/ between builds; the binary is
# copied out of the cache in the same step because cache mounts are not part of the image.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked --bin pariti-bridge \
 && install -m 0755 target/release/pariti-bridge /pariti-bridge

# distroless "cc": glibc, libgcc, ca-certificates and tzdata; no shell, no package manager.
# The ":nonroot" tag runs as uid 65532 and sets SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt.
#
# Root certificates, as Cargo.toml stands now (the Rust code decides; check after a
# dependency change):
# - Gemini WebSocket (tokio-tungstenite, feature rustls-tls-webpki-roots): Mozilla roots
#   compiled into the binary; it does not read the system store.
# - Twilio REST (reqwest, feature rustls): rustls-platform-verifier, which on Linux reads
#   the system store in /etc/ssl/certs. This image has it.
FROM gcr.io/distroless/cc-debian13:nonroot
COPY --from=build /pariti-bridge /usr/local/bin/pariti-bridge
USER 65532:65532
ENV LISTEN_ADDR=0.0.0.0:8787
EXPOSE 8787
# No HEALTHCHECK: the image has no shell, curl or wget, and the binary has no health
# subcommand. Check GET /healthz from outside the container instead.
ENTRYPOINT ["/usr/local/bin/pariti-bridge"]
