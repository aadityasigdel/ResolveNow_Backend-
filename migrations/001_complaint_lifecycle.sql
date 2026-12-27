-- ResolveNow complaint lifecycle foundation.
-- Run during a maintenance window after taking a database backup.

ALTER TYPE complaint_status_enum ADD VALUE IF NOT EXISTS 'Submitted';
ALTER TYPE complaint_status_enum ADD VALUE IF NOT EXISTS 'Under Review';
ALTER TYPE complaint_status_enum ADD VALUE IF NOT EXISTS 'Assigned';
ALTER TYPE complaint_status_enum ADD VALUE IF NOT EXISTS 'In Progress';
ALTER TYPE complaint_status_enum ADD VALUE IF NOT EXISTS 'Reopened';

CREATE TABLE IF NOT EXISTS complaint_status_history (
    history_id BIGSERIAL PRIMARY KEY,
    complaint_id INTEGER NOT NULL REFERENCES complaint(complaint_id) ON DELETE CASCADE,
    from_status complaint_status_enum,
    to_status complaint_status_enum NOT NULL,
    changed_by INTEGER NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_complaint_status_history_complaint
    ON complaint_status_history (complaint_id, created_at DESC);

CREATE TABLE IF NOT EXISTS complaint_assignment (
    assignment_id BIGSERIAL PRIMARY KEY,
    complaint_id INTEGER NOT NULL REFERENCES complaint(complaint_id) ON DELETE CASCADE,
    assigned_to INTEGER NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    assigned_by INTEGER NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    unassigned_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_complaint_assignment
    ON complaint_assignment (complaint_id) WHERE active = TRUE;

ALTER TABLE complaint
    ADD COLUMN IF NOT EXISTS current_assignee_id INTEGER REFERENCES users(user_id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_complaint_current_assignee
    ON complaint (current_assignee_id);
