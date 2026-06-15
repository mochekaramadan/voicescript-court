import express, { NextFunction, Request, Response } from "express";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { initDb } from "./db.js";
import {
  assignEditor,
  assignReporter,
  calculatePayment,
  createEditor,
  createJob,
  createReporter,
  getJob,
  HttpError,
  jobView,
  listEditors,
  listJobs,
  listReporters,
  suggestReporter,
  updateStatus,
} from "./repository.js";
import { JobLocation, JobStatus } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

initDb();

const app = express();
app.use(express.json());

// Serve the dashboard.
app.use(express.static(path.join(__dirname, "..", "public")));

// --- small async wrapper so thrown HttpErrors become clean JSON responses ---
const wrap =
  (fn: (req: Request, res: Response) => void) =>
  (req: Request, res: Response, next: NextFunction) => {
    try {
      fn(req, res);
    } catch (err) {
      next(err);
    }
  };

// ===== Jobs =====

app.get(
  "/api/jobs",
  wrap((_req, res) => {
    res.json(listJobs().map(jobView));
  })
);

app.get(
  "/api/jobs/:id",
  wrap((req, res) => {
    const job = getJob(Number(req.params.id));
    if (!job) throw new HttpError(404, "Job not found");
    res.json(jobView(job));
  })
);

app.post(
  "/api/jobs",
  wrap((req, res) => {
    const { case_name, duration_minutes, location, city } = req.body ?? {};
    if (!case_name || typeof case_name !== "string") {
      throw new HttpError(400, "case_name is required");
    }
    if (!Number.isFinite(duration_minutes) || duration_minutes <= 0) {
      throw new HttpError(400, "duration_minutes must be a positive number");
    }
    if (location !== "physical" && location !== "remote") {
      throw new HttpError(400, "location must be 'physical' or 'remote'");
    }
    const job = createJob({
      case_name,
      duration_minutes,
      location: location as JobLocation,
      city: city ?? null,
    });
    res.status(201).json(jobView(job));
  })
);

app.post(
  "/api/jobs/:id/assign-reporter",
  wrap((req, res) => {
    const reporterId = req.body?.reporter_id;
    const job = assignReporter(
      Number(req.params.id),
      reporterId != null ? Number(reporterId) : undefined
    );
    res.json(jobView(job));
  })
);

// Preview which reporter would be auto-selected (same-city preference).
app.get(
  "/api/jobs/:id/suggest-reporter",
  wrap((req, res) => {
    const job = getJob(Number(req.params.id));
    if (!job) throw new HttpError(404, "Job not found");
    res.json(suggestReporter(job) ?? null);
  })
);

app.post(
  "/api/jobs/:id/assign-editor",
  wrap((req, res) => {
    const editorId = Number(req.body?.editor_id);
    if (!editorId) throw new HttpError(400, "editor_id is required");
    const job = assignEditor(Number(req.params.id), editorId);
    res.json(jobView(job));
  })
);

app.post(
  "/api/jobs/:id/status",
  wrap((req, res) => {
    const status = req.body?.status as JobStatus;
    if (!status) throw new HttpError(400, "status is required");
    const job = updateStatus(Number(req.params.id), status);
    res.json(jobView(job));
  })
);

app.get(
  "/api/jobs/:id/payment",
  wrap((req, res) => {
    const job = getJob(Number(req.params.id));
    if (!job) throw new HttpError(404, "Job not found");
    res.json(calculatePayment(job));
  })
);

// ===== Reporters =====

app.get(
  "/api/reporters",
  wrap((_req, res) => res.json(listReporters()))
);

app.post(
  "/api/reporters",
  wrap((req, res) => {
    const { name, city, available } = req.body ?? {};
    if (!name || !city) throw new HttpError(400, "name and city are required");
    res.status(201).json(createReporter({ name, city, available }));
  })
);

// ===== Editors =====

app.get(
  "/api/editors",
  wrap((_req, res) => res.json(listEditors()))
);

app.post(
  "/api/editors",
  wrap((req, res) => {
    const { name, flat_fee } = req.body ?? {};
    if (!name) throw new HttpError(400, "name is required");
    res.status(201).json(createEditor({ name, flat_fee }));
  })
);

// ===== Summary (total payout across all jobs) =====

app.get(
  "/api/summary",
  wrap((_req, res) => {
    const jobs = listJobs();
    let total = 0;
    let reporterTotal = 0;
    let editorTotal = 0;
    for (const j of jobs) {
      const p = calculatePayment(j);
      total += p.total_payout;
      reporterTotal += p.reporter_payout;
      editorTotal += p.editor_payout;
    }
    const byStatus: Record<string, number> = {};
    for (const j of jobs) byStatus[j.status] = (byStatus[j.status] ?? 0) + 1;
    res.json({
      job_count: jobs.length,
      total_payout: total,
      reporter_payout: reporterTotal,
      editor_payout: editorTotal,
      by_status: byStatus,
    });
  })
);

// ===== Error handler =====

app.use(
  (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
    } else {
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

const PORT = Number(process.env.PORT ?? 3000);
app.listen(PORT, () => {
  console.log(`Court Reporting Workflow Manager running on http://localhost:${PORT}`);
});
