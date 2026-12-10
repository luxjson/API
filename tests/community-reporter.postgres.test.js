"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { Client } = require("pg");

const connectionString = process.env.TEST_DATABASE_URL;
const migration = fs.readFileSync(
  path.join(__dirname, "..", "migrations", "20261207_community_reporter_cascade.sql"),
  "utf8",
);

test("reporter deletion cascades on PostgreSQL after the existing-database migration", {
  skip: !connectionString,
}, async () => {
  const client = new Client({ connectionString });
  const schema = `community_test_${randomUUID().replace(/-/g, "")}`;
  const quotedSchema = `"${schema}"`;
  let connected = false;

  try {
    await client.connect();
    connected = true;
    await client.query(`CREATE SCHEMA ${quotedSchema}`);
    await client.query(`SET search_path TO ${quotedSchema}`);

    // Model the schema as it existed before this fix, including the conflicting
    // ON DELETE SET NULL references and the exactly-one-reporter check.
    await client.query(`
      CREATE TABLE admins (
        id SERIAL PRIMARY KEY
      );

      CREATE TABLE community_users (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        username VARCHAR(50) NOT NULL UNIQUE,
        password_hash TEXT NOT NULL
      );

      CREATE TABLE community_posts (
        id SERIAL PRIMARY KEY
      );

      CREATE TABLE community_reports (
        id SERIAL PRIMARY KEY,
        post_id INTEGER NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
        reporter_user_id INTEGER REFERENCES community_users(id) ON DELETE SET NULL,
        reporter_admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL,
        reason TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        CONSTRAINT chk_reporter CHECK (
          (reporter_user_id IS NOT NULL AND reporter_admin_id IS NULL) OR
          (reporter_admin_id IS NOT NULL AND reporter_user_id IS NULL)
        )
      );
    `);

    // Apply the checked-in migration twice to verify it can safely be retried.
    await client.query(migration);
    await client.query(migration);

    const foreignKeys = await client.query(`
      SELECT conname, confdeltype
      FROM pg_constraint
      WHERE conrelid = 'community_reports'::regclass
        AND conname IN (
          'community_reports_reporter_user_id_fkey',
          'community_reports_reporter_admin_id_fkey'
        )
      ORDER BY conname
    `);

    assert.equal(foreignKeys.rowCount, 2);
    assert.ok(foreignKeys.rows.every((row) => row.confdeltype === "c"));

    const userA = await client.query(
      "INSERT INTO community_users(name, username, password_hash) VALUES ($1, $2, $3) RETURNING id",
      ["User A", "user_a", "hash"],
    );
    const userB = await client.query(
      "INSERT INTO community_users(name, username, password_hash) VALUES ($1, $2, $3) RETURNING id",
      ["User B", "user_b", "hash"],
    );
    const admin = await client.query("INSERT INTO admins DEFAULT VALUES RETURNING id");
    const post = await client.query("INSERT INTO community_posts DEFAULT VALUES RETURNING id");

    await client.query(
      "INSERT INTO community_reports(post_id, reporter_user_id, reason) VALUES ($1, $2, $3)",
      [post.rows[0].id, userA.rows[0].id, "User report"],
    );
    await client.query(
      "INSERT INTO community_reports(post_id, reporter_user_id, reason) VALUES ($1, $2, $3)",
      [post.rows[0].id, userB.rows[0].id, "Surviving report"],
    );
    await client.query(
      "INSERT INTO community_reports(post_id, reporter_admin_id, reason) VALUES ($1, $2, $3)",
      [post.rows[0].id, admin.rows[0].id, "Admin report"],
    );

    await client.query("DELETE FROM community_users WHERE id = $1", [userA.rows[0].id]);
    await client.query("DELETE FROM admins WHERE id = $1", [admin.rows[0].id]);

    const remaining = await client.query(
      "SELECT reporter_user_id, reporter_admin_id, reason FROM community_reports ORDER BY id",
    );

    assert.deepEqual(remaining.rows, [{
      reporter_user_id: userB.rows[0].id,
      reporter_admin_id: null,
      reason: "Surviving report",
    }]);
  } finally {
    if (connected) {
      try {
        await client.query(`DROP SCHEMA IF EXISTS ${quotedSchema} CASCADE`);
      } finally {
        await client.end();
      }
    }
  }
});

const communitySchema = fs.readFileSync(
  path.join(__dirname, "..", "community.sql"),
  "utf8",
);

test("fresh community schema preserves reporter ownership and cascades safely", {
  skip: !connectionString,
}, async () => {
  const client = new Client({ connectionString });
  const schema = `community_fresh_test_${randomUUID().replace(/-/g, "")}`;
  const quotedSchema = `"${schema}"`;
  let connected = false;

  try {
    await client.connect();
    connected = true;
    await client.query(`CREATE SCHEMA ${quotedSchema}`);
    await client.query(`SET search_path TO ${quotedSchema}`);
    await client.query("CREATE TABLE admins (id SERIAL PRIMARY KEY)");
    await client.query(communitySchema);

    const reporter = await client.query(
      "INSERT INTO community_users(name, username, password_hash) VALUES ($1, $2, $3) RETURNING id",
      ["Reporter", "reporter", "hash"],
    );
    const survivor = await client.query(
      "INSERT INTO community_users(name, username, password_hash) VALUES ($1, $2, $3) RETURNING id",
      ["Survivor", "survivor", "hash"],
    );
    const admin = await client.query("INSERT INTO admins DEFAULT VALUES RETURNING id");
    const post = await client.query(
      "INSERT INTO community_posts(content, author_user_id) VALUES ($1, $2) RETURNING id",
      ["A valid community post", survivor.rows[0].id],
    );

    await client.query(
      "INSERT INTO community_reports(post_id, reporter_user_id, reason) VALUES ($1, $2, $3)",
      [post.rows[0].id, reporter.rows[0].id, "User report"],
    );
    await client.query(
      "INSERT INTO community_reports(post_id, reporter_admin_id, reason) VALUES ($1, $2, $3)",
      [post.rows[0].id, admin.rows[0].id, "Admin report"],
    );
    await client.query(
      "INSERT INTO community_reports(post_id, reporter_user_id, reason) VALUES ($1, $2, $3)",
      [post.rows[0].id, survivor.rows[0].id, "Surviving report"],
    );

    await client.query("DELETE FROM community_users WHERE id = $1", [reporter.rows[0].id]);
    await client.query("DELETE FROM admins WHERE id = $1", [admin.rows[0].id]);

    const result = await client.query(
      "SELECT reporter_user_id, reporter_admin_id, reason FROM community_reports",
    );
    assert.deepEqual(result.rows, [{
      reporter_user_id: survivor.rows[0].id,
      reporter_admin_id: null,
      reason: "Surviving report",
    }]);
  } finally {
    if (connected) {
      try {
        await client.query(`DROP SCHEMA IF EXISTS ${quotedSchema} CASCADE`);
      } finally {
        await client.end();
      }
    }
  }
});
