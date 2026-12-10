ALTER TABLE households ADD COLUMN dusun text NOT NULL DEFAULT 'Sambirejo';

CREATE TABLE kader_assignments (
  sender_id uuid PRIMARY KEY REFERENCES senders (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('kader', 'puskesmas')),
  dusun text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE kader_api_keys (
  key_hash text PRIMARY KEY,
  sender_id uuid NOT NULL REFERENCES senders (id) ON DELETE CASCADE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_event_id text NOT NULL UNIQUE CHECK (length(source_event_id) BETWEEN 1 AND 200),
  member_id uuid REFERENCES household_members (id) ON DELETE SET NULL,
  household_id uuid REFERENCES households (id) ON DELETE SET NULL,
  destination_dusun text NOT NULL CHECK (length(destination_dusun) BETWEEN 1 AND 120),
  summary text NOT NULL CHECK (length(summary) BETWEEN 1 AND 2000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'acked', 'resolved')),
  assignee_sender_id uuid REFERENCES senders (id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  acked_at timestamptz,
  resolved_at timestamptz,
  sla_due_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  escalated_at timestamptz
);

CREATE INDEX tickets_scope_idx ON tickets (destination_dusun, status, created_at);
CREATE INDEX tickets_assignee_idx ON tickets (assignee_sender_id, status);

CREATE TABLE ticket_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('created', 'acked', 'resolved', 'sla_escalated')),
  actor_sender_id uuid REFERENCES senders (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ticket_events_ticket_idx ON ticket_events (ticket_id, created_at);

CREATE TABLE reminder_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_inbox_id uuid NOT NULL UNIQUE REFERENCES inbox_messages (id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES household_members (id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES senders (id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('telegram', 'wa')),
  recipient_external_id text NOT NULL CHECK (length(recipient_external_id) BETWEEN 1 AND 256),
  kind text NOT NULL CHECK (kind IN ('medication', 'control')),
  time_of_day time NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reminder_occurrences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id uuid NOT NULL REFERENCES reminder_schedules (id) ON DELETE CASCADE,
  due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'leased', 'sent', 'confirmed', 'cancelled', 'failed')),
  claim_token uuid,
  claimed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 3),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  confirmed_at timestamptz,
  last_error_name text,
  UNIQUE (schedule_id, due_at)
);

CREATE INDEX reminder_occurrences_due_idx ON reminder_occurrences (status, due_at);