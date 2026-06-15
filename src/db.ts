import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { DEFAULT_EDITOR_FLAT_FEE } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// DB_PATH can be overridden (e.g. ":memory:" in tests) for isolation;
// production defaults to a persistent file next to the project root.
const DB_PATH = process.env.DB_PATH ?? path.join(__dirname, "..", "data.sqlite");

export const db = new DatabaseSync(DB_PATH);

export function initDb(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS reporters (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      name      TEXT NOT NULL,
      city      TEXT NOT NULL,
      available INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS editors (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      name     TEXT NOT NULL,
      flat_fee INTEGER NOT NULL DEFAULT ${DEFAULT_EDITOR_FLAT_FEE}
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      case_name        TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL,
      location         TEXT NOT NULL CHECK (location IN ('physical','remote')),
      city             TEXT,
      status           TEXT NOT NULL DEFAULT 'NEW',
      reporter_id      INTEGER REFERENCES reporters(id),
      editor_id        INTEGER REFERENCES editors(id),
      review_status    TEXT,
      created_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedIfEmpty();
}

// Provide a little demo data so the dashboard isn't empty on first run.
function seedIfEmpty(): void {
  const reporterCount = (
    db.prepare("SELECT COUNT(*) AS c FROM reporters").get() as { c: number }
  ).c;
  if (reporterCount === 0) {
    const insR = db.prepare(
      "INSERT INTO reporters (name, city, available) VALUES (?, ?, ?)"
    );
    insR.run("Andi Wijaya", "Jakarta", 1);
    insR.run("Sari Putri", "Bandung", 1);
    insR.run("Budi Santoso", "Jakarta", 1);
    insR.run("Maya Lestari", "Surabaya", 1);
  }

  const editorCount = (
    db.prepare("SELECT COUNT(*) AS c FROM editors").get() as { c: number }
  ).c;
  if (editorCount === 0) {
    const insE = db.prepare(
      "INSERT INTO editors (name, flat_fee) VALUES (?, ?)"
    );
    insE.run("Rina Hartono", DEFAULT_EDITOR_FLAT_FEE);
    insE.run("Dewi Anggraini", 60000);
  }

  const jobCount = (
    db.prepare("SELECT COUNT(*) AS c FROM jobs").get() as { c: number }
  ).c;
  if (jobCount === 0) {
    const insJ = db.prepare(
      "INSERT INTO jobs (case_name, duration_minutes, location, city) VALUES (?, ?, ?, ?)"
    );
    insJ.run("State v. Pratama", 120, "physical", "Jakarta");
    insJ.run("Civil Dispute 2026-014", 45, "remote", null);
  }
}
