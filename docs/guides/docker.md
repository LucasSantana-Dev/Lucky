# Docker

## Compose files

- **docker-compose.yml** – Production-like stack: postgres, redis, bot, backend, frontend, nginx. Use for full local prod-like runs.
- **docker-compose.dev.yml** – Development: postgres, redis, bot (with volume mount and dev target). Use with `NODE_ENV=development` and `./scripts/discord-bot.sh start`.

## Changing POSTGRES_PASSWORD

The `postgres` image reads `POSTGRES_PASSWORD` only when it initialises an empty volume. After the first boot the password lives inside the data directory, so editing `.env` and running `docker compose up -d` leaves Postgres on the old password while the bot and backend connect with the new one. The symptom is a Prisma authentication error that looks like a network problem.

Rotate in this order:

```bash
NEW=$(openssl rand -hex 24)
docker compose exec postgres psql -U discordbot -d discordbot \
  -c "ALTER USER discordbot WITH PASSWORD '$NEW';"
# then set POSTGRES_PASSWORD=$NEW in .env and recreate the app containers
IMAGE_TAG=$(cut -c1-7 .deploy-last-good-sha) docker compose up -d --force-recreate bot backend
```

## Build targets

| Image                 | Command                                                                |
| --------------------- | ---------------------------------------------------------------------- |
| Bot (production)      | `docker build --target production-bot -t lucky-bot:latest .`           |
| Backend (production)  | `docker build --target production-backend -t lucky-backend:latest .`   |
| Bot (development)     | `docker build --target development -t lucky-bot:dev .`                 |
| Frontend (production) | `docker build --target production-frontend -t lucky-frontend:latest .` |
| Nginx                 | `docker build -f nginx/Dockerfile -t lucky-nginx:latest .`             |

Compose builds these when you run `docker compose up -d` or `docker compose -f docker-compose.dev.yml up -d`.

## Ports

In production compose only **nginx** is exposed on the host (port **8080**). Access the app at `http://localhost:8080`. Backend and frontend are not published; traffic goes through nginx.

## Logging

All services use the `json-file` driver with `max-size: "10m"` and `max-file: "3"` to limit log growth.

## Scripts

- `./scripts/discord-bot.sh build` – Builds bot image (production or development from `NODE_ENV`).
- `./scripts/discord-bot.sh start` – Starts compose (prod or dev from `NODE_ENV`).
- `./scripts/discord-bot.sh stop` – Stops both prod and dev compose stacks.
- `./scripts/discord-bot.sh logs` – Streams logs for the active stack.

## Nginx configs

- **nginx/nginx.conf** – Reverse proxy (used by the nginx container): `/api` → backend, `/` → frontend.
- **nginx/frontend.conf** – Static serving only (used by the frontend container): SPA fallback for `/`.

## Optional: Portainer

To deploy via Portainer instead of SSH, use `scripts/portainer-deploy.sh` and `scripts/portainer-webhook.sh`. Set `PORTAINER_URL`, `PORTAINER_USERNAME`, `PORTAINER_PASSWORD`, `PORTAINER_STACK_ID`, and `PORTAINER_ENDPOINT_ID`; the main deployment path is [ci-cd.md](../operations/ci-cd.md) (GitHub Actions → SSH).
