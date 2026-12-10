-- Apply after community.sql on an existing database.
-- A report has exactly one reporter; cascading the report avoids setting both
-- reporter columns to NULL and violating chk_reporter during account deletion.
BEGIN;

ALTER TABLE community_reports
  DROP CONSTRAINT IF EXISTS community_reports_reporter_user_id_fkey;
ALTER TABLE community_reports
  ADD CONSTRAINT community_reports_reporter_user_id_fkey
  FOREIGN KEY (reporter_user_id)
  REFERENCES community_users(id)
  ON DELETE CASCADE;

ALTER TABLE community_reports
  DROP CONSTRAINT IF EXISTS community_reports_reporter_admin_id_fkey;
ALTER TABLE community_reports
  ADD CONSTRAINT community_reports_reporter_admin_id_fkey
  FOREIGN KEY (reporter_admin_id)
  REFERENCES admins(id)
  ON DELETE CASCADE;

COMMIT;
