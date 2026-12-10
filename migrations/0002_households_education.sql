CREATE TABLE households (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE household_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (length(full_name) BETWEEN 1 AND 120),
  relation text NOT NULL CHECK (length(relation) BETWEEN 1 AND 40),
  birth_date date,
  sex text CHECK (sex IN ('female', 'male', 'other')),
  language text NOT NULL DEFAULT 'id' CHECK (language IN ('id', 'jv')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX household_members_household_idx ON household_members (household_id);

CREATE TABLE household_senders (
  sender_id uuid PRIMARY KEY REFERENCES senders (id) ON DELETE CASCADE,
  household_id uuid NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  default_member_id uuid REFERENCES household_members (id) ON DELETE SET NULL
);

CREATE TABLE consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES household_members (id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('profile', 'reminder', 'escalation')),
  document_version text NOT NULL,
  granted_by_sender_id uuid REFERENCES senders (id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE UNIQUE INDEX consents_active_unique
  ON consents (member_id, purpose)
  WHERE revoked_at IS NULL;

CREATE TABLE knowledge_documents (
  document_id text NOT NULL,
  version text NOT NULL,
  title text NOT NULL,
  publisher text NOT NULL,
  approval_status text NOT NULL CHECK (approval_status IN ('approved', 'candidate', 'retired')),
  usage_note text,
  approved_at timestamptz,
  PRIMARY KEY (document_id, version)
);

CREATE TABLE knowledge_chunks (
  document_id text NOT NULL,
  version text NOT NULL,
  section text NOT NULL,
  body text NOT NULL,
  approval_status text NOT NULL CHECK (approval_status IN ('approved', 'candidate', 'retired')),
  tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', body)) STORED,
  PRIMARY KEY (document_id, version, section),
  FOREIGN KEY (document_id, version)
    REFERENCES knowledge_documents (document_id, version)
    ON DELETE CASCADE
);

CREATE INDEX knowledge_chunks_tsv_idx ON knowledge_chunks USING GIN (tsv);
CREATE INDEX knowledge_chunks_approved_idx
  ON knowledge_chunks (document_id, version)
  WHERE approval_status = 'approved';