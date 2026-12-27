-- Baseline schema for a fresh PostgreSQL database.
-- Existing installations may already contain these objects; all definitions are idempotent.

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('user', 'admin', 'organization');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE priority_enum AS ENUM ('Low', 'Medium', 'High', 'Urgent');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE complaint_status_enum AS ENUM ('Posted', 'Pending', 'Resolved', 'Declined');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS users (
  user_id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password VARCHAR(255),
  role user_role NOT NULL DEFAULT 'user',
  contact_number VARCHAR(20),
  address VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  google_id VARCHAR(255),
  auth_provider VARCHAR(50) NOT NULL DEFAULT 'local',
  istrackerverified BOOLEAN NOT NULL DEFAULT TRUE,
  email_verification_token VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS complaint (
  complaint_id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  category VARCHAR(100),
  priority priority_enum NOT NULL DEFAULT 'Medium',
  status complaint_status_enum NOT NULL DEFAULT 'Posted',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  address VARCHAR(255),
  img_proof BYTEA,
  img_proof_public_id TEXT,
  submission_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolution_date TIMESTAMPTZ,
  moderation_status VARCHAR(50) NOT NULL DEFAULT 'normal'
);

CREATE TABLE IF NOT EXISTS notification (
  notification_id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
  complaint_id INTEGER REFERENCES complaint(complaint_id) ON DELETE CASCADE,
  type VARCHAR(50),
  message TEXT,
  outbox_event_id BIGINT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS complaint_report (
  report_id SERIAL PRIMARY KEY,
  complaint_id INTEGER REFERENCES complaint(complaint_id) ON DELETE CASCADE,
  organization_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
  reported_by INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
  report_status VARCHAR(50),
  img_proof BYTEA,
  img_proof_public_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_complaint_user ON complaint (user_id, submission_date DESC);
CREATE INDEX IF NOT EXISTS idx_users_email ON users (LOWER(email));
