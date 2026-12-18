#!/usr/bin/env bash
# Smoke-tests a built Decidarr Docker image the way docker-compose.yml runs it.
# Usage: scripts/smoke-image.sh <image>
# Checks that the server answers HTTP with MongoDB and a secret,
# and that it refuses to start without DECIDARR_SECRET.
set -euo pipefail

image="${1:?usage: scripts/smoke-image.sh <image>}"
run_id="decidarr-smoke-$$"
network="$run_id-net"
port="${SMOKE_PORT:-3999}"

cleanup() {
  docker rm -f "$run_id-app" "$run_id-nosecret" "$run_id-mongo" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create "$network" >/dev/null
docker run -d --name "$run_id-mongo" --network "$network" mongo:7 >/dev/null

echo "Starting $image with a secret..."
docker run -d --name "$run_id-app" --network "$network" -p "127.0.0.1:$port:3000" \
  -e MONGODB_URI="mongodb://$run_id-mongo:27017/decidarr" \
  -e DECIDARR_SECRET="$(openssl rand -hex 32)" \
  "$image" >/dev/null

status=000
for _ in $(seq 1 60); do
  status="$(curl -s -o /dev/null -w '%{http_code}' --noproxy '*' "http://127.0.0.1:$port/" || true)"
  [ "$status" = "200" ] && break
  if [ "$(docker inspect -f '{{.State.Running}}' "$run_id-app")" != "true" ]; then
    echo "Container exited before serving:"
    docker logs "$run_id-app"
    exit 1
  fi
  sleep 1
done
if [ "$status" != "200" ]; then
  echo "Expected HTTP 200 from /, got $status"
  docker logs "$run_id-app"
  exit 1
fi
echo "Served HTTP 200."

echo "Starting $image without DECIDARR_SECRET, expecting it to exit..."
docker run -d --name "$run_id-nosecret" --network "$network" \
  -e MONGODB_URI="mongodb://$run_id-mongo:27017/decidarr" \
  "$image" >/dev/null
exit_code="$(timeout 60 docker wait "$run_id-nosecret" || echo timeout)"
if [ "$exit_code" = "0" ] || [ "$exit_code" = "timeout" ]; then
  echo "Expected a non-zero exit without DECIDARR_SECRET, got $exit_code"
  docker logs "$run_id-nosecret"
  exit 1
fi
echo "Refused to start without a secret (exit $exit_code)."
