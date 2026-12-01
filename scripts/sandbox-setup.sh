#!/usr/bin/env bash
# Prepares the agent computers: pulls the sandbox image, installs the browser worker's
# dependencies and creates the browser network. Safe to run more than once.
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE="${SANDBOX_BROWSER_IMAGE:-mcr.microsoft.com/playwright:v1.49.1-noble}"
EXEC_IMAGE="${SANDBOX_EXEC_IMAGE:-$IMAGE}"
NETWORK="${SANDBOX_BROWSER_NETWORK:-nexus-browser}"

command -v docker >/dev/null || { echo "Docker is required: https://docs.docker.com/get-docker/" >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker is installed but not running. Start it and retry." >&2; exit 1; }

for img in "$IMAGE" "$EXEC_IMAGE"; do
  if docker image inspect "$img" >/dev/null 2>&1; then echo "✓ image $img"; else echo "pulling $img"; docker pull "$img"; fi
done

npm install --prefix sandbox/browser-worker --no-audit --no-fund --no-package-lock
echo "✓ browser worker dependencies"

if docker network inspect "$NETWORK" >/dev/null 2>&1; then echo "✓ network $NETWORK"; else docker network create --driver bridge --label nexus=1 "$NETWORK" >/dev/null; echo "✓ created network $NETWORK"; fi
echo "Sandbox ready."
