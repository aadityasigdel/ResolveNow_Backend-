ALTER TABLE notification
  ADD COLUMN IF NOT EXISTS outbox_event_id BIGINT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_outbox_event
  ON notification (outbox_event_id)
  WHERE outbox_event_id IS NOT NULL;
