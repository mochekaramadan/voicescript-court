import { db } from "./db.js";
import {
  Editor,
  Job,
  JobLocation,
  JobStatus,
  PaymentBreakdown,
  RATE_PER_MINUTE,
  Reporter,
  STATUS_FLOW,
} from "./types.js";

// ---- Row mappers ---------------------------------------------------------

function mapReporter(row: any): Reporter {
  return { ...row, available: !!row.available };
}

function mapJob(row: any): Job {
  return row as Job;
}

// ---- Reporters -----------------------------------------------------------

export function listReporters(): Reporter[] {
  return (db.prepare("SELECT * FROM reporters ORDER BY name").all() as any[]).map(
    mapReporter
  );
}

export function createReporter(input: {
  name: string;
  city: string;
  available?: boolean;
}): Reporter {
  const res = db
    .prepare("INSERT INTO reporters (name, city, available) VALUES (?, ?, ?)")
    .run(input.name, input.city, input.available === false ? 0 : 1);
  return getReporter(Number(res.lastInsertRowid))!;
}

export function getReporter(id: number): Reporter | undefined {
  const row = db.prepare("SELECT * FROM reporters WHERE id = ?").get(id) as any;
  return row ? mapReporter(row) : undefined;
}

// ---- Editors -------------------------------------------------------------

export function listEditors(): Editor[] {
  return db.prepare("SELECT * FROM editors ORDER BY name").all() as unknown as Editor[];
}

export function createEditor(input: {
  name: string;
  flat_fee?: number;
}): Editor {
  const res = db
    .prepare("INSERT INTO editors (name, flat_fee) VALUES (?, COALESCE(?, 50000))")
    .run(input.name, input.flat_fee ?? null);
  return getEditor(Number(res.lastInsertRowid))!;
}

export function getEditor(id: number): Editor | undefined {
  return db.prepare("SELECT * FROM editors WHERE id = ?").get(id) as
    | unknown as Editor | undefined;
}

// ---- Jobs ----------------------------------------------------------------

export function listJobs(): Job[] {
  return (
    db.prepare("SELECT * FROM jobs ORDER BY created_at DESC, id DESC").all() as any[]
  ).map(mapJob);
}

export function getJob(id: number): Job | undefined {
  const row = db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as any;
  return row ? mapJob(row) : undefined;
}

export function createJob(input: {
  case_name: string;
  duration_minutes: number;
  location: JobLocation;
  city?: string | null;
}): Job {
  const city = input.location === "physical" ? input.city ?? null : null;
  const res = db
    .prepare(
      `INSERT INTO jobs (case_name, duration_minutes, location, city, status)
       VALUES (?, ?, ?, ?, 'NEW')`
    )
    .run(input.case_name, input.duration_minutes, input.location, city);
  return getJob(Number(res.lastInsertRowid))!;
}

// ---- Assignment logic ----------------------------------------------------

/**
 * Suggest the best reporter for a job.
 *  - Physical jobs: prefer an available reporter in the same city.
 *  - Otherwise (remote, or no same-city match): any available reporter.
 */
export function suggestReporter(job: Job): Reporter | undefined {
  const available = listReporters().filter((r) => r.available);
  if (available.length === 0) return undefined;

  if (job.location === "physical" && job.city) {
    const sameCity = available.find(
      (r) => r.city.toLowerCase() === job.city!.toLowerCase()
    );
    if (sameCity) return sameCity;
  }
  // Remote assignment fallback.
  return available[0];
}

export function assignReporter(jobId: number, reporterId?: number): Job {
  const job = getJob(jobId);
  if (!job) throw new HttpError(404, "Job not found");

  let reporter: Reporter | undefined;
  if (reporterId != null) {
    reporter = getReporter(reporterId);
    if (!reporter) throw new HttpError(404, "Reporter not found");
  } else {
    reporter = suggestReporter(job);
    if (!reporter) throw new HttpError(409, "No available reporter to assign");
  }

  db.prepare(
    "UPDATE jobs SET reporter_id = ?, status = 'ASSIGNED' WHERE id = ?"
  ).run(reporter.id, jobId);
  // Mark the reporter busy.
  db.prepare("UPDATE reporters SET available = 0 WHERE id = ?").run(reporter.id);

  return getJob(jobId)!;
}

export function assignEditor(jobId: number, editorId: number): Job {
  const job = getJob(jobId);
  if (!job) throw new HttpError(404, "Job not found");
  if (job.status !== "TRANSCRIBED") {
    throw new HttpError(
      409,
      "Editor can only be assigned after the job is TRANSCRIBED"
    );
  }
  const editor = getEditor(editorId);
  if (!editor) throw new HttpError(404, "Editor not found");

  db.prepare(
    "UPDATE jobs SET editor_id = ?, review_status = 'pending' WHERE id = ?"
  ).run(editorId, jobId);

  return getJob(jobId)!;
}

// ---- Status transitions --------------------------------------------------

export function updateStatus(jobId: number, next: JobStatus): Job {
  const job = getJob(jobId);
  if (!job) throw new HttpError(404, "Job not found");

  if (!STATUS_FLOW.includes(next)) {
    throw new HttpError(400, `Invalid status: ${next}`);
  }

  const curIdx = STATUS_FLOW.indexOf(job.status);
  const nextIdx = STATUS_FLOW.indexOf(next);
  if (nextIdx !== curIdx + 1) {
    throw new HttpError(
      409,
      `Cannot move from ${job.status} to ${next}. Status must advance one step at a time.`
    );
  }

  // Guard rails tied to assignments.
  if (next === "ASSIGNED" && !job.reporter_id) {
    throw new HttpError(409, "Assign a reporter before marking ASSIGNED");
  }
  if (next === "REVIEWED" && !job.editor_id) {
    throw new HttpError(409, "Assign an editor before marking REVIEWED");
  }

  db.prepare("UPDATE jobs SET status = ? WHERE id = ?").run(next, jobId);

  // When reviewed, mark the editor's review approved.
  if (next === "REVIEWED") {
    db.prepare("UPDATE jobs SET review_status = 'approved' WHERE id = ?").run(
      jobId
    );
  }
  // When completed, free the reporter back up.
  if (next === "COMPLETED" && job.reporter_id) {
    db.prepare("UPDATE reporters SET available = 1 WHERE id = ?").run(
      job.reporter_id
    );
  }

  return getJob(jobId)!;
}

// ---- Payment -------------------------------------------------------------

export function calculatePayment(job: Job): PaymentBreakdown {
  const reporter_payout = job.reporter_id
    ? job.duration_minutes * RATE_PER_MINUTE
    : 0;
  const editor = job.editor_id ? getEditor(job.editor_id) : undefined;
  const editor_payout = editor ? editor.flat_fee : 0;
  return {
    reporter_payout,
    editor_payout,
    total_payout: reporter_payout + editor_payout,
    rate_per_minute: RATE_PER_MINUTE,
    duration_minutes: job.duration_minutes,
  };
}

// A job enriched with names + payment, convenient for the dashboard.
export function jobView(job: Job) {
  const reporter = job.reporter_id ? getReporter(job.reporter_id) : undefined;
  const editor = job.editor_id ? getEditor(job.editor_id) : undefined;
  return {
    ...job,
    reporter_name: reporter?.name ?? null,
    editor_name: editor?.name ?? null,
    payment: calculatePayment(job),
  };
}

// ---- Helpers -------------------------------------------------------------

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
