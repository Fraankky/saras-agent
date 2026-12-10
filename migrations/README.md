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

Current migration:

- `0001_ingress.sql` — senders, sessions, inbox, outbox, rate-limit windows and
  idempotent rate-limit events. Inbox enforces `(channel, external_message_id)`
  uniqueness; outbox is unique per inbox. Rate-limit events keyed by external
  message id keep redelivery from consuming quota. Attempt limits match the
  worker configuration ceilings (5 inbox, 3 outbox).
- `0002_households_education.sql` — households, members, sender links, consents
  with active-purpose uniqueness, approved knowledge documents/chunks, and GIN
  full-text index. Anvia memory tables are created by
  `@anvia/memory-postgres` `ensure()`, not this runner.
- `0003_tickets_reminders.sql` — household dusun, kader assignments/API keys,
  tickets/events, reminder schedules/occurrences with unique occurrence and
  retry/lease columns.
- `0004_reports_console.sql` — desa role, complaint signals with aggregate-only
  fields, and voice transcript metadata columns on inbox messages.
- `0005_retention_decouple.sql` — reminder schedules keep existing when their
  source inbox is purged; `source_inbox_id` becomes nullable with `ON DELETE SET NULL`.