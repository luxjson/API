# Database migrations

Apply SQL files in this directory to existing databases, in filename order, after the base schema has been created.

For the community reporter lifecycle fix, run `20261207_community_reporter_cascade.sql` once against the target PostgreSQL database. The script is transactional and safe to re-run. It deletes a report when its reporter account is deleted, preserving the invariant that every stored report has exactly one reporter.

This repository change does not execute SQL against a production database automatically. Apply the migration through the database's controlled migration process before enabling account deletion for these records.
