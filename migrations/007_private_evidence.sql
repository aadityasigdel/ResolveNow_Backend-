ALTER TABLE complaint
  ADD COLUMN IF NOT EXISTS img_proof_public_id TEXT;

ALTER TABLE complaint_report
  ADD COLUMN IF NOT EXISTS img_proof_public_id TEXT;
