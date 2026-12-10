CREATE TABLE senders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel text NOT NULL CHECK (channel IN ('telegram', 'wa')),
  external_id text NOT NULL CHECK (length(external_id) BETWEEN 1 AND 256),
  role text NOT NULL DEFAULT 'citizen' CHECK (role IN ('citizen')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel, external_id)
);

CREATE TABLE conversation_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES senders (id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('telegram', 'wa')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sender_id, channel)
);

CREATE TABLE inbox_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq bigint GENERATED ALWAYS AS IDENTITY,
  channel text NOT NULL CHECK (channel IN ('telegram', 'wa')),
  external_message_id text NOT NULL CHECK (length(external_message_id) BETWEEN 1 AND 256),
  sender_id uuid NOT NULL REFERENCES senders (id),
  session_id uuid NOT NULL REFERENCES conversation_sessions (id),
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 4096),
  trace_id uuid NOT NULL,
  traceparent text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'processed', 'failed')),
  claim_token uuid,
  claimed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 5),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error_name text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE (channel, external_message_id)
);

CREATE INDEX inbox_claim_idx ON inbox_messages (status, next_attempt_at, seq);
CREATE INDEX inbox_session_idx ON inbox_messages (session_id, seq);

CREATE TABLE outbox_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq bigint GENERATED ALWAYS AS IDENTITY,
  inbox_message_id uuid NOT NULL UNIQUE REFERENCES inbox_messages (id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES conversation_sessions (id),
  channel text NOT NULL CHECK (channel IN ('telegram', 'wa')),
  recipient_external_id text NOT NULL CHECK (length(recipient_external_id) BETWEEN 1 AND 256),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 4096),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'emergency')),
  trace_id uuid NOT NULL,
  traceparent text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'failed')),
  claim_token uuid,
  claimed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 3),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE INDEX outbox_claim_idx ON outbox_messages (status, next_attempt_at, priority, seq);
CREATE INDEX outbox_session_idx ON outbox_messages (session_id, seq);

CREATE TABLE rate_limit_windows (
  channel text NOT NULL CHECK (channel IN ('telegram', 'wa')),
  sender_id uuid NOT NULL REFERENCES senders (id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  count integer NOT NULL CHECK (count > 0),
  PRIMARY KEY (channel, sender_id, window_start)
);

CREATE INDEX rate_limit_window_idx ON rate_limit_windows (window_start);
CREATE TABLE rate_limit_events (
  channel text NOT NULL CHECK (channel IN ('telegram', 'wa')),
  sender_id uuid NOT NULL REFERENCES senders (id) ON DELETE CASCADE,
  external_message_id text NOT NULL CHECK (length(external_message_id) BETWEEN 1 AND 256),
  window_start timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel, sender_id, external_message_id)
);

CREATE INDEX rate_limit_events_window_idx ON rate_limit_events (window_start);
