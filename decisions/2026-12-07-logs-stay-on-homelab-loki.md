# ADR 2026-12-07: Container logs stay on the homelab Loki; Lucky's own Loki and Alloy are removed

**Status:** Accepted (amends section 1 of `2026-09-26-lucky-owned-observability-stack.md`, logs only)
**Deciders:** Lucas Santana

## Context

Phase P2b of the 2026-09-26 ADR (#2393) added `loki`, `alloy` and `docker-socket-proxy` to the `observability` profile, with a cutover plan: point the homelab Grafana at `lucky-loki` and drop the Lucky containers from the homelab promtail. The cutover never happened.

The Grafana review of 2026-12-06 found every Lucky dashboard reading the homelab Loki (fed by the homelab promtail). `lucky-alloy` shipped to `lucky-loki` and nothing read it. The logger also sends each log at the configured level to Sentry as a log record, and Sentry is where the logs are actually queried.

The three containers reserved 768 MB (512m, 192m and 64m) and kept a Docker socket proxy running for a copy nobody used.

## Decision

Remove `loki`, `alloy` and `docker-socket-proxy` from `docker-compose.yml`, with their config, volumes and the `lucky-docker-api` network. The homelab Loki stays the log store for the Grafana panels; Sentry stays the place for log queries. The deploy's `up --remove-orphans` removes the old containers; the `loki_data` and `alloy_data` volumes are left for the operator to drop.

## Consequences

- No dashboard changes: they already read the homelab Loki.
- Portability of logs (the goal of P2b) is given up for now. If Lucky leaves the homelab, Sentry covers the app logs and a Loki can come back from git history.
- The rest of the profile (Prometheus, Grafana, Alertmanager, node-exporter, cAdvisor) is untouched by this decision.

## Revisit when

Lucky moves off the homelab, or a diagnosis needs host logs that Sentry does not have.
