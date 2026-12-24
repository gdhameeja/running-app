# Chromium and Node, for the browser tests (docker/test-screens.sh)
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium && rm -rf /var/lib/apt/lists/*
