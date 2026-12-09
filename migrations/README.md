# Migrations

SQL files here are applied by `pnpm db:migrate` through
`src/platform/db/migrations.ts`. Rules:

- Name files `NNNN_slug.sql`, e.g. `0001_inbox.sql`.
- Migrations are forward-only; never edit one after it has been applied.
- Each file runs in its own transaction and is recorded in `schema_migrations`
  with a SHA-256 checksum. A changed checksum stops the run.
- A PostgreSQL advisory lock serializes concurrent runners.
- Each module owns its own tables. Add migrations with the phase that first
  needs the table instead of pre-creating empty schemas.

No production migration exists yet: PR-0 delivers the runner and ledger only.