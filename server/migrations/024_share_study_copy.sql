-- The data a recipient can copy into their own workspace to report on: the shared scans with their AI findings, no
-- report, and patient identity only when the sender included it. NULL when the share left the scans out (or predates this).
ALTER TABLE share_grants ADD COLUMN IF NOT EXISTS snapshot_study jsonb;
