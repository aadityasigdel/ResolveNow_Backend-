CREATE INDEX IF NOT EXISTS idx_complaint_feed_visible
  ON complaint (submission_date DESC, complaint_id DESC)
  WHERE COALESCE(moderation_status, 'normal') <> 'removed';

CREATE INDEX IF NOT EXISTS idx_vote_complaint_id
  ON vote (complaint_id);

CREATE INDEX IF NOT EXISTS idx_feedback_complaint_created
  ON feedback (complaint_id, created_at DESC);
