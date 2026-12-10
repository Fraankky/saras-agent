ALTER TABLE kader_assignments DROP CONSTRAINT IF EXISTS kader_assignments_role_check;
ALTER TABLE kader_assignments
  ADD CONSTRAINT kader_assignments_role_check
  CHECK (role IN ('kader', 'puskesmas', 'desa'));

CREATE TABLE complaint_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inbox_message_id uuid REFERENCES inbox_messages (id) ON DELETE SET NULL,
  member_id uuid REFERENCES household_members (id) ON DELETE SET NULL,
  dusun text NOT NULL DEFAULT 'unknown' CHECK (length(dusun) BETWEEN 1 AND 120),
  age_band text NOT NULL DEFAULT 'unknown' CHECK (age_band IN ('0-4', '5-17', '18-59', '60+', 'unknown')),
  sex text NOT NULL DEFAULT 'unknown' CHECK (sex IN ('female', 'male', 'other', 'unknown')),
  category text NOT NULL CHECK (length(category) BETWEEN 1 AND 120),
  red_flag boolean NOT NULL DEFAULT false,
  action text NOT NULL CHECK (action IN ('emergency', 'clarify', 'education', 'refusal', 'facility')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX complaint_signals_period_idx ON complaint_signals (created_at, dusun);
CREATE INDEX complaint_signals_group_idx ON complaint_signals (dusun, age_band, sex, category);
CREATE UNIQUE INDEX complaint_signals_inbox_unique
  ON complaint_signals (inbox_message_id)
  WHERE inbox_message_id IS NOT NULL;

ALTER TABLE inbox_messages
  ADD COLUMN input_kind text NOT NULL DEFAULT 'text' CHECK (input_kind IN ('text', 'voice')),
  ADD COLUMN transcript_confidence numeric(4,3),
  ADD COLUMN transcription_latency_ms integer,
  ADD COLUMN transcription_cost_idr numeric(12,2);
