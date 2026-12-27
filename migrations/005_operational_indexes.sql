CREATE INDEX IF NOT EXISTS idx_complaint_status_submission
    ON complaint (status, submission_date DESC);

CREATE INDEX IF NOT EXISTS idx_complaint_user_submission
    ON complaint (user_id, submission_date DESC);

CREATE INDEX IF NOT EXISTS idx_complaint_category_priority
    ON complaint (category, priority);

CREATE INDEX IF NOT EXISTS idx_complaint_report_org_status
    ON complaint_report (organization_id, report_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notification_user_created
    ON notification (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
    ON messages (conversation_id, created_at ASC);
