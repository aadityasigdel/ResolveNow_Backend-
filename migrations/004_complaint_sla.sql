ALTER TABLE complaint
    ADD COLUMN IF NOT EXISTS sla_due_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS sla_escalated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_complaint_sla_due
    ON complaint (sla_due_at) WHERE sla_due_at IS NOT NULL AND sla_escalated_at IS NULL;
