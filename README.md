# Court Reporting Workflow Manager

A simplified workflow system for managing court transcription jobs — assign reporters and editors, track job status through the pipeline, and calculate payouts.

Built for the Fullstack Assessment. **Stack:** Node.js + TypeScript + Express + SQLite (Node's built-in `node:sqlite`, so **no native build step**). Vanilla-JS dashboard, no frontend build needed.

---

## Quick start

```bash
npm install
npm start          # starts on http://localhost:3000
```

Open **http://localhost:3000** in a browser. The database (`data.sqlite`) is created and seeded with demo reporters, editors, and jobs on first run.

Other scripts:

```bash
npm run dev        # auto-restart on file changes (tsx watch)
npm run build      # compile TypeScript -> dist/
```

---

## Workflow

Jobs move through a strict, one-step-at-a-time pipeline:

```
NEW → ASSIGNED → TRANSCRIBED → REVIEWED → COMPLETED
```

- A **reporter** must be assigned before a job can be `ASSIGNED`.
- An **editor** must be assigned (after `TRANSCRIBED`) before a job can be `REVIEWED`.
- Skipping or reversing steps is rejected with `409`.

### Reporter assignment logic
- **Physical** jobs prefer an available reporter in the **same city**.
- If no same-city reporter is free (or the job is **remote**), any available reporter is used.
- Posting with no `reporter_id` triggers **auto-selection**; posting with a `reporter_id` assigns that specific reporter.
- Assigning marks the reporter *busy*; completing the job frees them again.

### Payment rules
- **Reporter:** `duration_minutes × 2000 IDR/min`
- **Editor:** flat fee per job (default `50,000 IDR`, configurable per editor)
- **Total payout** = reporter + editor, shown per-job and aggregated in the dashboard summary.

---

## REST API

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET`  | `/api/jobs` | List all jobs (with names + payment breakdown) |
| `POST` | `/api/jobs` | Create a job `{ case_name, duration_minutes, location, city? }` |
| `GET`  | `/api/jobs/:id` | Get one job |
| `POST` | `/api/jobs/:id/assign-reporter` | Assign reporter `{ reporter_id? }` (auto-selects if omitted) |
| `GET`  | `/api/jobs/:id/suggest-reporter` | Preview the auto-selected reporter |
| `POST` | `/api/jobs/:id/assign-editor` | Assign editor `{ editor_id }` (job must be `TRANSCRIBED`) |
| `POST` | `/api/jobs/:id/status` | Advance status `{ status }` (one step at a time) |
| `GET`  | `/api/jobs/:id/payment` | Payment breakdown for a job |
| `GET`  | `/api/reporters` · `POST /api/reporters` | List / create reporters `{ name, city, available? }` |
| `GET`  | `/api/editors` · `POST /api/editors` | List / create editors `{ name, flat_fee? }` |
| `GET`  | `/api/summary` | Totals: job count, payouts, counts by status |

### Example

```bash
# Create a 90-minute physical job in Jakarta
curl -X POST http://localhost:3000/api/jobs \
  -H 'Content-Type: application/json' \
  -d '{"case_name":"State v. Doe","duration_minutes":90,"location":"physical","city":"Jakarta"}'

# Auto-assign the best reporter (prefers same city)
curl -X POST http://localhost:3000/api/jobs/1/assign-reporter -H 'Content-Type: application/json' -d '{}'
```

---

## Project structure

```
src/
  types.ts        Domain types, status flow, payment constants
  db.ts           SQLite schema + demo seed (node:sqlite)
  repository.ts   Business logic: assignment, status rules, payment
  server.ts       Express REST API + static hosting
public/
  index.html      Dashboard (vanilla JS, no build step)
```

## Design notes / trade-offs

- **`node:sqlite`** (Node 22.5+) was chosen over `better-sqlite3` to avoid native compilation — the app runs with zero build tooling. The DB file persists between runs.
- Business rules (status progression, assignment guards) live in `repository.ts` so the API layer stays thin and the rules are unit-testable in isolation.
- The dashboard is intentionally minimal per the brief ("function > design") but covers the full flow: create jobs, assign reporter/editor, advance status, and see live payout totals.
