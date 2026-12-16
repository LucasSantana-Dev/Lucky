#!/usr/bin/env bash
set -euo pipefail

# Asserts what the nginx image answers to plain HTTP that came through
# Cloudflare, and that requests from anywhere else are left alone.
# `nginx -t` only proves the config parses.
#
# Usage: nginx-plain-http-redirect.sh [image]   (default lucky-nginx:ci)

IMAGE="${1:-lucky-nginx:ci}"
NAME="lucky-nginx-redirect-$$"
NETWORK="$NAME"

cleanup() {
    docker rm -f "$NAME" >/dev/null 2>&1 || true
    docker network rm "$NETWORK" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# A user-defined network gives the container Docker's DNS at 127.0.0.11, the
# resolver nginx.conf points at. No upstream exists here, so a request that
# reaches its proxy_pass gets a fast 502 instead of hanging on the resolver.
# That 502 is what "left alone" looks like below: any other status means
# something answered before the proxy.
docker network create "$NETWORK" >/dev/null
docker run -d --name "$NAME" --network "$NETWORK" "$IMAGE" >/dev/null

# Prints "<status> <redirect target or ->" for one request made inside the
# container.
probe() {
    docker exec "$NAME" curl -s -o /dev/null --max-time 10 \
        -w '%{http_code} %{redirect_url}' "$@" | sed 's/ $/ -/' || true
}

ready=false
for _ in $(seq 1 30); do
    if docker exec "$NAME" curl -s -o /dev/null --max-time 5 http://127.0.0.1:8080/; then
        ready=true
        break
    fi
    sleep 1
done
if [ "$ready" != true ]; then
    echo "nginx never answered on :8080" >&2
    docker logs "$NAME" >&2 || true
    exit 1
fi

failures=0

expect_redirect() {
    local label="$1" want="$2"
    shift 2
    local got
    got=$(probe "$@")
    if [ "$got" = "301 $want" ]; then
        echo "ok: $label"
    else
        echo "FAIL: $label: want '301 $want', got '$got'" >&2
        failures=$((failures + 1))
    fi
}

expect_untouched() {
    local label="$1"
    shift
    local got
    got=$(probe "$@")
    if [ "$got" = "502 -" ]; then
        echo "ok: $label"
    else
        echo "FAIL: $label: want '502 -' (proxied, no upstream here), got '$got'" >&2
        failures=$((failures + 1))
    fi
}

CF=(-H 'CF-Ray: 0000000000000000-GIG')

expect_redirect "site on :8080 over http drops the port, keeps path and query" \
    "https://lucky.example.test/servers/1?tab=music" \
    "${CF[@]}" -H 'X-Forwarded-Proto: http' -H 'Host: lucky.example.test:8080' \
    'http://127.0.0.1:8080/servers/1?tab=music'

expect_redirect "api over http" \
    "https://lucky.example.test/api/health" \
    "${CF[@]}" -H 'X-Forwarded-Proto: http' -H 'Host: lucky.example.test' \
    http://127.0.0.1:8080/api/health

expect_redirect "POST over http" \
    "https://lucky.example.test/webhooks/topgg-votes" \
    "${CF[@]}" -H 'X-Forwarded-Proto: http' -H 'Host: lucky.example.test' \
    -X POST http://127.0.0.1:8080/webhooks/topgg-votes

expect_redirect "Host in another letter case redirects to the lowercase name" \
    "https://lucky.example.test/" \
    "${CF[@]}" -H 'X-Forwarded-Proto: http' -H 'Host: LUCKY.Example.Test' \
    http://127.0.0.1:8080/

expect_untouched "Host that is not a plain hostname is never a redirect target" \
    "${CF[@]}" -H 'X-Forwarded-Proto: http' -H 'Host: lucky_example.test' \
    http://127.0.0.1:8080/

expect_untouched "https through Cloudflare" \
    "${CF[@]}" -H 'X-Forwarded-Proto: https' -H 'Host: lucky.example.test' \
    http://127.0.0.1:8080/

expect_untouched "Cloudflare request with no X-Forwarded-Proto" \
    "${CF[@]}" -H 'Host: lucky.example.test' \
    http://127.0.0.1:8080/

expect_untouched "no proxy headers (container healthcheck, deploy probes)" \
    http://127.0.0.1:8080/api/health

expect_untouched "plain-HTTP proxy that is not Cloudflare" \
    -H 'X-Forwarded-Proto: http' -H 'Host: lucky.example.test' \
    http://127.0.0.1:8080/

if [ "$failures" -gt 0 ]; then
    echo "$failures check(s) failed" >&2
    exit 1
fi
echo "plain-HTTP redirect smoke OK"
