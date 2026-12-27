ALTER TABLE users
  ADD COLUMN IF NOT EXISTS organization_verification_status VARCHAR(30) NOT NULL DEFAULT 'verified',
  ADD COLUMN IF NOT EXISTS verification_document_url TEXT,
  ADD COLUMN IF NOT EXISTS verification_document_public_id TEXT,
  ADD COLUMN IF NOT EXISTS verification_reviewed_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verification_reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS verification_review_note TEXT;

CREATE INDEX IF NOT EXISTS idx_verified_organizations
  ON users (name)
  WHERE role = 'organization' AND organization_verification_status = 'verified'
    AND is_active = TRUE AND is_blocked = FALSE;
