ALTER TABLE reminder_schedules
  ALTER COLUMN source_inbox_id DROP NOT NULL;

ALTER TABLE reminder_schedules
  DROP CONSTRAINT IF EXISTS reminder_schedules_source_inbox_id_fkey,
  ADD CONSTRAINT reminder_schedules_source_inbox_id_fkey
    FOREIGN KEY (source_inbox_id) REFERENCES inbox_messages (id) ON DELETE SET NULL;
