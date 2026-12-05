#!/usr/bin/env bash
# Runs the same checks as .github/workflows/bridge.yml, in the same order.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

for tool in cargo-deny cargo-audit cargo-machete; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "error: $tool is not installed. Install it with: cargo install --locked $tool" >&2
    exit 1
  fi
done

run() {
  echo "==> $*"
  "$@"
}

run cargo fmt --check
run cargo clippy --all-targets --locked -- -D warnings
run cargo test --locked
run cargo build --release --locked
run cargo deny check
run cargo audit
run cargo machete
echo "==> all checks passed"
