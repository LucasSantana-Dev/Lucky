#!/usr/bin/env bash
set -euo pipefail

# Asserts which client address the nginx image hands to the upstream. The
# backend takes the last X-Forwarded-For item as req.ip, so that item has to be
# the visitor, not the tunnel container that opened the connection.
#
# Usage: nginx-client-ip.sh [image]   (default lucky-nginx:ci)

IMAGE="${1:-lucky-nginx:ci}"
PREFIX="lucky-nginx-ip-$$"
NGINX="$PREFIX-nginx"
UPSTREAM="$PREFIX-backend"
CLIENT="$PREFIX-client"
OUTSIDER="$PREFIX-outsider"
# The first subnet is inside the range nginx.conf trusts, the second is not.
TRUSTED_NET="$PREFIX-trusted"
TRUSTED_SUBNET="172.31.213.0/24"
OTHER_NET="$PREFIX-other"
OTHER_SUBNET="10.213.77.0/24"

cleanup() {
    docker rm -f "$NGINX" "$UPSTREAM" "$CLIENT" "$OUTSIDER" >/dev/null 2>&1 || true
    docker network rm "$TRUSTED_NET" "$OTHER_NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create --subnet "$TRUSTED_SUBNET" "$TRUSTED_NET" >/dev/null
docker network create --subnet "$OTHER_SUBNET" "$OTHER_NET" >/dev/null

# Stands in for the backend: answers with the two headers it received.
# shellcheck disable=SC2016 # the $http_* names are nginx variables
ECHO_CONF='pid /tmp/echo.pid;
events {}
http {
    access_log off;
    client_body_temp_path /tmp/client_body;
    proxy_temp_path /tmp/proxy;
    fastcgi_temp_path /tmp/fastcgi;
    uwsgi_temp_path /tmp/uwsgi;
    scgi_temp_path /tmp/scgi;
    server {
        listen 3000;
        location / {
            default_type text/plain;
            return 200 "xff=$http_x_forwarded_for\nreal=$http_x_real_ip\n";
        }
    }
}'
docker run -d --name "$UPSTREAM" --network "$TRUSTED_NET" --network-alias backend \
    -e ECHO_CONF="$ECHO_CONF" --entrypoint sh "$IMAGE" \
    -c 'printf "%s" "$ECHO_CONF" >/tmp/echo.conf && exec nginx -c /tmp/echo.conf -g "daemon off;"' \
    >/dev/null

docker run -d --name "$NGINX" --network "$TRUSTED_NET" --network-alias edge "$IMAGE" >/dev/null
docker network connect --alias edge "$OTHER_NET" "$NGINX"

# Requests come from their own containers, so nginx sees a network peer and not
# loopback.
docker run -d --name "$CLIENT" --network "$TRUSTED_NET" --entrypoint sleep "$IMAGE" 600 >/dev/null
docker run -d --name "$OUTSIDER" --network "$OTHER_NET" --entrypoint sleep "$IMAGE" 600 >/dev/null

address_of() {
    docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$1"
}

# Prints what the upstream received for one request from the given container.
request() {
    local from="$1"
    shift
    docker exec "$from" curl -s --fail --max-time 10 "$@" http://edge:8080/api/echo || true
}

for from in "$CLIENT" "$OUTSIDER"; do
    ready=false
    for _ in $(seq 1 30); do
        if [[ "$(request "$from")" == xff=* ]]; then
            ready=true
            break
        fi
        sleep 1
    done
    if [ "$ready" != true ]; then
        echo "$from never got an answer through nginx" >&2
        docker logs "$NGINX" >&2 || true
        docker logs "$UPSTREAM" >&2 || true
        exit 1
    fi
done

failures=0

# Checks both the last X-Forwarded-For item and X-Real-IP.
expect_client_ip() {
    local label="$1" want="$2" from="$3"
    shift 3
    local got xff real last
    got=$(request "$from" "$@")
    xff=$(sed -n 's/^xff=//p' <<<"$got")
    real=$(sed -n 's/^real=//p' <<<"$got")
    last="${xff##*, }"
    if [ "$last" = "$want" ] && [ "$real" = "$want" ]; then
        echo "ok: $label"
    else
        echo "FAIL: $label: want '$want', got last X-Forwarded-For '$last', X-Real-IP '$real'" >&2
        failures=$((failures + 1))
    fi
}

client_ip=$(address_of "$CLIENT")
outsider_ip=$(address_of "$OUTSIDER")

expect_client_ip "visitor address from X-Forwarded-For" 203.0.113.7 "$CLIENT" \
    -H 'X-Forwarded-For: 203.0.113.7'

expect_client_ip "a second visitor gets its own address" 203.0.113.8 "$CLIENT" \
    -H 'X-Forwarded-For: 203.0.113.8'

expect_client_ip "IPv6 visitor" 2001:db8::7 "$CLIENT" \
    -H 'X-Forwarded-For: 2001:db8::7'

# Cloudflare appends with a comma and no space.
expect_client_ip "client-supplied earlier item is not used" 203.0.113.7 "$CLIENT" \
    -H 'X-Forwarded-For: 198.51.100.9,203.0.113.7'

# Fails with real_ip_recursive on, which would skip the trusted last item.
expect_client_ip "visitor inside the trusted range, earlier item still not used" 172.31.213.200 "$CLIENT" \
    -H 'X-Forwarded-For: 198.51.100.9,172.31.213.200'

expect_client_ip "two X-Forwarded-For lines, the last one is used" 203.0.113.7 "$CLIENT" \
    -H 'X-Forwarded-For: 198.51.100.9' -H 'X-Forwarded-For: 203.0.113.7'

expect_client_ip "unparsable last item keeps the peer address" "$client_ip" "$CLIENT" \
    -H 'X-Forwarded-For: 203.0.113.7, not-an-address'

expect_client_ip "CF-Connecting-IP alone does not change the address" "$client_ip" "$CLIENT" \
    -H 'CF-Connecting-IP: 203.0.113.7'

expect_client_ip "no forwarding header keeps the peer address" "$client_ip" "$CLIENT"

expect_client_ip "X-Forwarded-For from outside the trusted range is ignored" "$outsider_ip" "$OUTSIDER" \
    -H 'X-Forwarded-For: 203.0.113.7'

if [ "$failures" -gt 0 ]; then
    echo "$failures check(s) failed" >&2
    exit 1
fi
echo "client IP smoke OK"
