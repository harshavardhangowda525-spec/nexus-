# Optional slimmer image for agent computers (FORGE). Build it and set
# SANDBOX_EXEC_IMAGE=nexus-exec:latest. The default is the Playwright image,
# which already has Node.js, git and browsers for end-to-end tests.
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/*
