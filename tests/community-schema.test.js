const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const schema = fs.readFileSync(path.join(__dirname, "..", "community.sql"), "utf8");
const migration = fs.readFileSync(
  path.join(__dirname, "..", "migrations", "20261207_community_reporter_cascade.sql"),
  "utf8",
);

test("community report ownership cascades instead of violating chk_reporter", () => {
  assert.match(
    schema,
    /reporter_user_id INTEGER REFERENCES community_users\(id\) ON DELETE CASCADE/i,
  );
  assert.match(
    schema,
    /reporter_admin_id INTEGER REFERENCES admins\(id\) ON DELETE CASCADE/i,
  );
  assert.match(
    schema,
    /CONSTRAINT chk_reporter CHECK\s*\(\(reporter_user_id IS NOT NULL AND reporter_admin_id IS NULL\) OR \(reporter_admin_id IS NOT NULL AND reporter_user_id IS NULL\)\)/i,
  );
});

test("the existing-database migration replaces both conflicting foreign keys atomically", () => {
  assert.match(migration, /^BEGIN;/m);
  assert.match(migration, /DROP CONSTRAINT IF EXISTS community_reports_reporter_user_id_fkey/i);
  assert.match(migration, /DROP CONSTRAINT IF EXISTS community_reports_reporter_admin_id_fkey/i);
  assert.equal((migration.match(/ON DELETE CASCADE/gi) || []).length, 2);
  assert.match(migration, /COMMIT;/);
});
