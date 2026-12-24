#!/usr/bin/env bash
# Browser tests of the screens (tests/screens/run.js) in a container that can't take
# over the machine: 1.5 GB, 3 cores, 5 minutes. GitHub runs them with its own Chrome.
# Usage: npm ci first, then docker/test-screens.sh [part of a test's name]
set -euo pipefail
cd "$(dirname "$0")/.."
docker build -q -t runtracker-screens -f docker/screens.Dockerfile docker > /dev/null
timeout 5m docker run --rm --init --network none --memory 1500m --memory-swap 1500m --cpus 3 --pids-limit 512 \
  -u "$(id -u):$(id -g)" -e HOME=/tmp -e CHROME=/usr/bin/chromium -v "$PWD":/app:ro -w /app \
  runtracker-screens node tests/screens/run.js "$@"
