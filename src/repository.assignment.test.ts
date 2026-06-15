// Unit tests for reporter-assignment logic.
// Run with: npm test  (node --test + tsx, no extra dependencies)
//
// Uses an in-memory SQLite DB (DB_PATH=":memory:") so tests are isolated
// from the persistent data.sqlite file. Env must be set BEFORE importing
// the modules, so we use dynamic import() after assigning it.

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

process.env.DB_PATH = ":memory:";

const { db, initDb } = await import("./db.js");
const {
  createReporter,
  createEditor,
  createJob,
  assignReporter,
  assignEditor,
  updateStatus,
  suggestReporter,
  getReporter,
  HttpError,
} = await import("./repository.js");

initDb(); // create tables (also seeds demo rows, which we clear below)

beforeEach(() => {
  // Reset to a clean slate before every test.
  db.exec("DELETE FROM jobs; DELETE FROM editors; DELETE FROM reporters;");
});

test("physical job: prefers an available reporter in the same city", () => {
  const jakarta = createReporter({ name: "Andi", city: "Jakarta" });
  createReporter({ name: "Sari", city: "Bandung" });

  const job = createJob({
    case_name: "State v. A",
    duration_minutes: 60,
    location: "physical",
    city: "Jakarta",
  });

  const suggested = suggestReporter(job);
  assert.equal(suggested?.id, jakarta.id, "should suggest the Jakarta reporter");

  const assigned = assignReporter(job.id); // auto-select
  assert.equal(assigned.reporter_id, jakarta.id);
  assert.equal(assigned.status, "ASSIGNED");
});

test("physical job: falls back to an available reporter in another city when no same-city reporter is available", () => {
  // Same-city reporter exists but is NOT available; another city is.
  createReporter({ name: "Andi", city: "Jakarta", available: false });
  const bandung = createReporter({ name: "Sari", city: "Bandung" });

  const job = createJob({
    case_name: "State v. B",
    duration_minutes: 30,
    location: "physical",
    city: "Jakarta",
  });

  const suggested = suggestReporter(job);
  assert.equal(
    suggested?.id,
    bandung.id,
    "should fall back to the available Bandung reporter"
  );

  const assigned = assignReporter(job.id);
  assert.equal(assigned.reporter_id, bandung.id);
});

test("physical job: no reporter available at all -> suggestReporter returns undefined and assignReporter throws an explicit 409", () => {
  // Only reporter is unavailable.
  createReporter({ name: "Andi", city: "Jakarta", available: false });

  const job = createJob({
    case_name: "State v. C",
    duration_minutes: 90,
    location: "physical",
    city: "Jakarta",
  });

  assert.equal(suggestReporter(job), undefined);

  assert.throws(
    () => assignReporter(job.id), // auto-select with nobody available
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 409);
      assert.match(err.message, /no available reporter/i);
      return true;
    }
  );
});

test("remote job: any available reporter can be selected; city is irrelevant", () => {
  // No reporter shares the (nonexistent) job city, yet assignment still works.
  const andi = createReporter({ name: "Andi", city: "Surabaya" });
  createReporter({ name: "Sari", city: "Medan" });

  const job = createJob({
    case_name: "Remote Hearing",
    duration_minutes: 45,
    location: "remote",
    city: null,
  });

  const suggested = suggestReporter(job);
  assert.ok(suggested, "a reporter should be suggested for a remote job");
  assert.equal(suggested!.available, true);
  // available[0] by name ordering ("Andi" before "Sari").
  assert.equal(suggested!.id, andi.id);

  const assigned = assignReporter(job.id);
  assert.ok(assigned.reporter_id, "remote job should get a reporter assigned");
});

test("busy state: an assigned reporter cannot be assigned to another job until the first job is COMPLETED", () => {
  const andi = createReporter({ name: "Andi", city: "Jakarta" });
  const editor = createEditor({ name: "Rina", flat_fee: 50000 });

  const job1 = createJob({
    case_name: "Job 1",
    duration_minutes: 60,
    location: "physical",
    city: "Jakarta",
  });
  const job2 = createJob({
    case_name: "Job 2",
    duration_minutes: 60,
    location: "physical",
    city: "Jakarta",
  });

  // Assign Andi to job1 -> Andi becomes busy.
  assignReporter(job1.id);
  assert.equal(getReporter(andi.id)!.available, false, "Andi should be busy");

  // job2 cannot auto-assign: the only reporter is busy.
  assert.equal(suggestReporter(job2), undefined);
  assert.throws(
    () => assignReporter(job2.id),
    (err: unknown) => err instanceof HttpError && err.status === 409
  );

  // Walk job1 through to COMPLETED, which frees Andi.
  updateStatus(job1.id, "TRANSCRIBED");
  assignEditor(job1.id, editor.id);
  updateStatus(job1.id, "REVIEWED");
  updateStatus(job1.id, "COMPLETED");
  assert.equal(
    getReporter(andi.id)!.available,
    true,
    "Andi should be free again after job1 completes"
  );

  // Now job2 can be assigned to the same reporter.
  const assigned2 = assignReporter(job2.id);
  assert.equal(assigned2.reporter_id, andi.id);
  assert.equal(assigned2.status, "ASSIGNED");
});
