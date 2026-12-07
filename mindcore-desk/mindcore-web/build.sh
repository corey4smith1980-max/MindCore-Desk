#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

test -f ../mindcore-core/plain-server/Cargo.toml
VITE_APP_API_HOST="" yarn build --outDir ../mindcore-core/assets/web --emptyOutDir
