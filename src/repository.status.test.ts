// Unit tests for the job state-machine transitions.
// Flow: NEW -> ASSIGNED -> TRANSCRIBED -> REVIEWED -> COMPLETED
// Run with: npm test

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

process.env.DB_PATH = ":memory:";

const { db, initDb } = await import("./db.js");
const {
  createReporter,
  createJob,
  assignReporter,
  updateStatus,
  HttpError,
} = await import("./repository.js");

initDb();

beforeEach(() => {
  db.exec("DELETE FROM jobs; DELETE FROM editors; DELETE FROM reporters;");
});

// Attach a reporter to a job without going through assignReporter (which would
// also move the status to ASSIGNED). Lets us test the NEW -> ASSIGNED guard.
function attachReporter(jobId: number, reporterId: number) {
  db.prepare("UPDATE jobs SET reporter_id = ? WHERE id = ?").run(
    reporterId,
    jobId
  );
}

test("valid one-step forward transition NEW -> ASSIGNED succeeds (with a reporter assigned)", () => {
  const r = createReporter({ name: "Andi", city: "Jakarta" });
  const job = createJob({
    case_name: "Job",
    duration_minutes: 60,
    location: "physical",
    city: "Jakarta",
  });
  attachReporter(job.id, r.id);

  const updated = updateStatus(job.id, "ASSIGNED");
  assert.equal(updated.status, "ASSIGNED");
});

test("skipping a step NEW -> TRANSCRIBED is rejected with 409", () => {
  const job = createJob({
    case_name: "Job",
    duration_minutes: 60,
    location: "remote",
    city: null,
  });

  assert.throws(
    () => updateStatus(job.id, "TRANSCRIBED"),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 409);
      assert.match(err.message, /one step at a time/i);
      return true;
    }
  );
});

test("moving backward ASSIGNED -> NEW is rejected with 409", () => {
  const r = createReporter({ name: "Andi", city: "Jakarta" });
  const job = createJob({
    case_name: "Job",
    duration_minutes: 60,
    location: "physical",
    city: "Jakarta",
  });
  assignReporter(job.id); // job is now ASSIGNED

  assert.throws(
    () => updateStatus(job.id, "NEW"),
    (err: unknown) => err instanceof HttpError && err.status === 409
  );
});

test("ASSIGNED cannot be reached without a reporter assigned", () => {
  const job = createJob({
    case_name: "Job",
    duration_minutes: 60,
    location: "remote",
    city: null,
  });

  assert.throws(
    () => updateStatus(job.id, "ASSIGNED"),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 409);
      assert.match(err.message, /reporter/i);
      return true;
    }
  );
});

test("REVIEWED cannot be reached without an editor assigned (after TRANSCRIBED)", () => {
  const r = createReporter({ name: "Andi", city: "Jakarta" });
  const job = createJob({
    case_name: "Job",
    duration_minutes: 60,
    location: "physical",
    city: "Jakarta",
  });
  assignReporter(job.id); // ASSIGNED
  updateStatus(job.id, "TRANSCRIBED"); // TRANSCRIBED, still no editor

  assert.throws(
    () => updateStatus(job.id, "REVIEWED"),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 409);
      assert.match(err.message, /editor/i);
      return true;
    }
  );
});
