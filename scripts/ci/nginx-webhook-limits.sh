#!/usr/bin/env bash
set -euo pipefail

# Asserts the limits the nginx image puts on the deploy hook (/webhook/): POST
# only, a small body and a per-visitor request rate that leaves room for the CI
# caller and its retries. Other locations keep their own rules.
#
# Usage: nginx-webhook-limits.sh [image]   (default lucky-nginx:ci)

IMAGE="${1:-lucky-nginx:ci}"
PREFIX="lucky-nginx-hook-$$"
NGINX="$PREFIX-nginx"
UPSTREAM="$PREFIX-upstream"
CLIENT="$PREFIX-client"
NET="$PREFIX-net"
# Inside the range nginx.conf trusts, and apart from the one in
# nginx-client-ip.sh so both can run at once.
SUBNET="172.31.214.0/24"

cleanup() {
    docker rm -f "$NGINX" "$UPSTREAM" "$CLIENT" >/dev/null 2>&1 || true
    docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create --subnet "$SUBNET" "$NET" >/dev/null

# Stands in for the webhook service and the backend: logs each request and
# answers with the port, method and path it got.
# shellcheck disable=SC2016 # the $ names are nginx variables
ECHO_CONF='pid /tmp/echo.pid;
events {}
http {
    log_format seen "seen $server_port $request_method $request_uri";
    access_log /dev/stdout seen;
    client_max_body_size 50M;
    client_body_temp_path /tmp/client_body;
    proxy_temp_path /tmp/proxy;
    fastcgi_temp_path /tmp/fastcgi;
    uwsgi_temp_path /tmp/uwsgi;
    scgi_temp_path /tmp/scgi;
    server {
        listen 9000;
        listen 3000;
        location / {
            default_type text/plain;
            return 200 "seen $server_port $request_method $request_uri\n";
        }
    }
}'
docker run -d --name "$UPSTREAM" --network "$NET" --network-alias webhook --network-alias backend \
    -e ECHO_CONF="$ECHO_CONF" --entrypoint sh "$IMAGE" \
    -c 'printf "%s" "$ECHO_CONF" >/tmp/echo.conf && exec nginx -c /tmp/echo.conf -g "daemon off;"' \
    >/dev/null

docker run -d --name "$NGINX" --network "$NET" --network-alias edge "$IMAGE" >/dev/null

# Requests come from their own container, on a Docker bridge address, so the
# X-Forwarded-For below picks the visitor nginx sees.
docker run -d --name "$CLIENT" --network "$NET" --entrypoint sleep "$IMAGE" 600 >/dev/null
docker exec "$CLIENT" sh -c 'dd if=/dev/zero of=/tmp/big bs=1024 count=1024 2>/dev/null &&
    dd if=/dev/zero of=/tmp/over bs=1024 count=20 2>/dev/null'

# Each check uses its own visitor address, so one check cannot spend the rate
# budget of the next. Prints the response headers, the body and the status code.
request() {
    local visitor="$1" path="$2"
    shift 2
    docker exec "$CLIENT" curl -s -i --max-time 10 -w '\nstatus=%{http_code}\n' \
        -H "X-Forwarded-For: $visitor" "$@" "http://edge:8080$path" || true
}

ready=false
for _ in $(seq 1 30); do
    if [[ "$(request 203.0.113.1 /api/ready)" == *status=200* ]]; then
        ready=true
        break
    fi
    sleep 1
done
if [ "$ready" != true ]; then
    echo "no answer through nginx" >&2
    docker logs "$NGINX" >&2 || true
    docker logs "$UPSTREAM" >&2 || true
    exit 1
fi

failures=0

ok() { echo "ok: $1"; }
fail() {
    echo "FAIL: $1" >&2
    failures=$((failures + 1))
}

# expect <label> <status> <text the response must hold> <response>
expect() {
    if grep -q "^status=$2\$" <<<"$4" && grep -qi -- "$3" <<<"$4"; then
        ok "$1"
    else
        fail "$1: want status $2 with '$3', got: $(tr '\r\n' '  ' <<<"$4")"
    fi
}

upstream_count() {
    docker logs "$UPSTREAM" 2>/dev/null | grep -c -- "$1" || true
}

expect "POST with no body reaches the hook" 200 'seen 9000 POST /hooks/deploy' \
    "$(request 203.0.113.10 /webhook/deploy -X POST)"

got=$(request 203.0.113.11 /webhook/deploy)
expect "GET is refused" 405 'X-Frame-Options: DENY' "$got"
expect "the refusal keeps nosniff" 405 'X-Content-Type-Options: nosniff' "$got"
expect "the refusal keeps the referrer policy" 405 'Referrer-Policy: no-referrer' "$got"

expect "a 20 KB body is refused" 413 'X-Frame-Options: DENY' \
    "$(request 203.0.113.12 /webhook/big --data-binary @/tmp/over)"
expect "a 20 KB chunked body is refused" 413 'X-Frame-Options: DENY' \
    "$(request 203.0.113.13 /webhook/big -H 'Transfer-Encoding: chunked' --data-binary @/tmp/over)"
if [ "$(upstream_count '/hooks/big')" = 0 ]; then
    ok "bodies over the limit do not reach the hook"
else
    fail "a body over the limit reached the hook"
fi

passed=0
for _ in $(seq 1 6); do
    [[ "$(request 203.0.113.14 /webhook/deploy -X POST)" == *status=200* ]] && passed=$((passed + 1))
done
if [ "$passed" = 6 ]; then
    ok "6 quick POSTs from one visitor all pass"
else
    fail "only $passed of 6 quick POSTs passed"
fi

limited=""
for _ in $(seq 1 30); do
    got=$(request 203.0.113.15 /webhook/deploy -X POST)
    if [[ "$got" == *status=429* ]]; then
        limited="$got"
        break
    fi
done
expect "a larger burst is limited" 429 'X-Frame-Options: DENY' "$limited"

expect "another visitor is not limited" 200 'seen 9000 POST /hooks/deploy' \
    "$(request 203.0.113.16 /webhook/deploy -X POST)"

# With no forwarding header real_ip does not apply, so there is no rate key.
passed=0
for _ in $(seq 1 20); do
    got=$(docker exec "$CLIENT" curl -s -o /dev/null --max-time 10 -w '%{http_code}' \
        -X POST http://edge:8080/webhook/deploy || true)
    [ "$got" = 200 ] && passed=$((passed + 1))
done
if [ "$passed" = 20 ]; then
    ok "requests without a visitor address are not limited"
else
    fail "only $passed of 20 POSTs without a visitor address passed"
fi

# The visitor that was just limited, on the other locations.
for path in /webhooks/topgg-votes /api/echo; do
    expect "$path takes a 1 MB body" 200 "seen 3000 POST $path" \
        "$(request 203.0.113.15 "$path" --data-binary @/tmp/big)"
    expect "$path takes a GET" 200 "seen 3000 GET $path" \
        "$(request 203.0.113.15 "$path")"
done

if [ "$failures" -gt 0 ]; then
    echo "$failures check(s) failed" >&2
    exit 1
fi
echo "deploy hook limits smoke OK"
