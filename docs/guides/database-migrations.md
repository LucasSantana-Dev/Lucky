# Database migrations

How to change the Lucky schema. What each table is for:
[architecture/database.md](../architecture/database.md).

## Setup

Prisma 7 with PostgreSQL. Schema: `prisma/schema.prisma`; migrations:
`prisma/migrations/<timestamp>_<name>/migration.sql`; config:
`prisma/prisma.config.ts` (reads `DIRECT_URL`, else `DATABASE_URL`).

```bash
npm run db:generate   # regenerate the client after a schema change
npm run db:status     # which migrations a database has
npm run db:deploy     # apply pending migrations (never creates new ones)
```

## Making a change

1. Edit `prisma/schema.prisma`.
2. Write the SQL. Against a local database that has the full chain applied,
   `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script --config prisma/prisma.config.ts`
   prints what Prisma expects. Copy it into a new
   `prisma/migrations/<UTC timestamp>_<snake_name>/migration.sql`.
3. Make it idempotent ([ADR](../../decisions/2026-07-16-idempotent-migrations.md)):
   `CREATE ... IF NOT EXISTS`, `DROP ... IF EXISTS`, `ADD COLUMN IF NOT EXISTS`,
   constraints dropped before they are re-added. `migrate deploy` is not
   transactional, so a half-applied migration must be safe to run again.
4. Check locally: apply it twice, then run the `migrate diff` above again; it
   must print `-- This is an empty migration.`
5. Update [database.md](../architecture/database.md): a new table gets a
   dictionary row, a dropped one loses it.
6. A new table that holds a guild id goes in `GUILD_PURGE_TARGETS` or
   `GUILD_PURGE_KEPT_TABLES` (with the reason) in
   `packages/shared/src/services/database/DatabaseService.ts`.

`npm run verify:prisma-schema` checks steps 5 and 6 and that every model has
production code.

## What CI runs

- **Migration Gate** (`.github/workflows/migration-gate.yml`): applies the
  whole chain on Postgres 18, then re-applies the PR's new migrations.
  Migrations are append-only: editing or deleting a merged one fails.
- **Verify Prisma schema** (`ci.yml`): the guard above.

## Deploy

`scripts/deploy.sh` runs `prisma migrate deploy` before the rollout. A lot
that carries a migration always recreates the bot, so the per-guild handover
does not run in it (see
[deploy-handover.md](../architecture/deploy-handover.md)). Group migrations
in their own lot when a deploy needs the handover.

A migration that drops a table or column loses data for good: back up the
affected tables with `pg_dump -t <table>` on the host before the deploy, and
name the command in the PR.

## Baseline

The chain starts with `20250101000000_baseline`, the schema as it was before
migrations were tracked. A database created before that only needs the
baseline marked as applied:

```bash
npx prisma migrate resolve --applied 20250101000000_baseline
```
