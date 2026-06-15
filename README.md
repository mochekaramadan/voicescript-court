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
npm test           # run the unit tests (node:test + tsx, no extra deps)
```

### Testing

Unit tests live next to the code as `src/*.test.ts` and run on Node's built-in
test runner (`node:test` + `node:assert`) via `tsx` — no test framework
dependency. They run against an in-memory SQLite database (`DB_PATH=":memory:"`)
so they never touch the persistent `data.sqlite` file.

```bash
npm test
```

Coverage focuses on the two pieces of real business logic:

- **Reporter assignment** (`src/repository.assignment.test.ts`) — same-city
  preference for physical jobs, fallback to another available city, the
  no-reporter-available case (explicit `409`), remote jobs (city irrelevant),
  and the busy-state rule (an assigned reporter is unavailable until the job
  completes).
- **Status state machine** (`src/repository.status.test.ts`) — valid one-step
  transitions, rejected step-skips and backward moves, and the assignment
  guards (`ASSIGNED` needs a reporter, `REVIEWED` needs an editor).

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

## Sample Outputs

A real end-to-end run against a freshly-seeded database (`npm start`), captured live
with `curl`. The seed provides reporters (`#1 Andi Wijaya / Jakarta`,
`#2 Sari Putri / Bandung`, `#3 Budi Santoso / Jakarta`, `#4 Maya Lestari / Surabaya`)
and editors (`#1 Rina Hartono / 50,000`, `#2 Dewi Anggraini / 60,000`).

**1. Create a job** (physical, Jakarta)

```bash
$ curl -X POST http://localhost:3000/api/jobs -H "Content-Type: application/json" \
    -d '{"case_name":"State v. Halim","duration_minutes":75,"location":"physical","city":"Jakarta"}'
```
```json
{
  "id": 3,
  "case_name": "State v. Halim",
  "duration_minutes": 75,
  "location": "physical",
  "city": "Jakarta",
  "status": "NEW",
  "reporter_id": null,
  "editor_id": null,
  "review_status": null,
  "created_at": "2026-06-15 14:45:23",
  "reporter_name": null,
  "editor_name": null,
  "payment": { "reporter_payout": 0, "editor_payout": 0, "total_payout": 0, "rate_per_minute": 2000, "duration_minutes": 75 }
}
```

**2. Suggest a reporter** — preview the auto-selection (same-city preference picks the Jakarta reporter)

```bash
$ curl http://localhost:3000/api/jobs/3/suggest-reporter
```
```json
{ "id": 1, "name": "Andi Wijaya", "city": "Jakarta", "available": true }
```

**3. Assign reporter (auto-select)** — note assigning a reporter advances the job to `ASSIGNED` in one call

```bash
$ curl -X POST http://localhost:3000/api/jobs/3/assign-reporter -H "Content-Type: application/json" -d '{}'
```
```json
{
  "id": 3, "case_name": "State v. Halim", "duration_minutes": 75,
  "location": "physical", "city": "Jakarta",
  "status": "ASSIGNED",
  "reporter_id": 1, "editor_id": null, "review_status": null,
  "created_at": "2026-06-15 14:45:23",
  "reporter_name": "Andi Wijaya", "editor_name": null,
  "payment": { "reporter_payout": 150000, "editor_payout": 0, "total_payout": 150000, "rate_per_minute": 2000, "duration_minutes": 75 }
}
```

**4. Advance to `TRANSCRIBED`**

```bash
$ curl -X POST http://localhost:3000/api/jobs/3/status -H "Content-Type: application/json" -d '{"status":"TRANSCRIBED"}'
```
```json
{
  "id": 3, "status": "TRANSCRIBED",
  "reporter_id": 1, "editor_id": null, "review_status": null,
  "reporter_name": "Andi Wijaya", "editor_name": null,
  "payment": { "reporter_payout": 150000, "editor_payout": 0, "total_payout": 150000, "rate_per_minute": 2000, "duration_minutes": 75 }
}
```

**5. Assign editor** (`#1` Rina Hartono) — review status becomes `pending`

```bash
$ curl -X POST http://localhost:3000/api/jobs/3/assign-editor -H "Content-Type: application/json" -d '{"editor_id":1}'
```
```json
{
  "id": 3, "status": "TRANSCRIBED",
  "reporter_id": 1, "editor_id": 1, "review_status": "pending",
  "reporter_name": "Andi Wijaya", "editor_name": "Rina Hartono",
  "payment": { "reporter_payout": 150000, "editor_payout": 50000, "total_payout": 200000, "rate_per_minute": 2000, "duration_minutes": 75 }
}
```

**6. Advance to `REVIEWED`** — review status is auto-marked `approved`

```bash
$ curl -X POST http://localhost:3000/api/jobs/3/status -H "Content-Type: application/json" -d '{"status":"REVIEWED"}'
```
```json
{
  "id": 3, "status": "REVIEWED",
  "reporter_id": 1, "editor_id": 1, "review_status": "approved",
  "reporter_name": "Andi Wijaya", "editor_name": "Rina Hartono",
  "payment": { "reporter_payout": 150000, "editor_payout": 50000, "total_payout": 200000, "rate_per_minute": 2000, "duration_minutes": 75 }
}
```

**7. Advance to `COMPLETED`** — frees the reporter back up

```bash
$ curl -X POST http://localhost:3000/api/jobs/3/status -H "Content-Type: application/json" -d '{"status":"COMPLETED"}'
```
```json
{
  "id": 3, "status": "COMPLETED",
  "reporter_id": 1, "editor_id": 1, "review_status": "approved",
  "reporter_name": "Andi Wijaya", "editor_name": "Rina Hartono",
  "payment": { "reporter_payout": 150000, "editor_payout": 50000, "total_payout": 200000, "rate_per_minute": 2000, "duration_minutes": 75 }
}
```

**8. Payment breakdown** for the job — `75 min × 2000 + 50,000 flat = 200,000 IDR`

```bash
$ curl http://localhost:3000/api/jobs/3/payment
```
```json
{ "reporter_payout": 150000, "editor_payout": 50000, "total_payout": 200000, "rate_per_minute": 2000, "duration_minutes": 75 }
```

**9. Summary** (immediately after the flow above — jobs `#1` and `#2` are still `NEW` from the seed)

```bash
$ curl http://localhost:3000/api/summary
```
```json
{
  "job_count": 3,
  "total_payout": 200000,
  "reporter_payout": 150000,
  "editor_payout": 50000,
  "by_status": { "COMPLETED": 1, "NEW": 2 }
}
```

### Dashboard

The screenshot below was taken after additionally advancing the two seeded jobs
(`#1` to `TRANSCRIBED` with a reporter + editor, `#2` to `ASSIGNED`), so the
dashboard shows three jobs at three different stages with assignments and live
payout totals (`480,000` reporter + `110,000` editor = `590,000` IDR).

![Court Reporting Workflow Manager dashboard](docs/screenshot-dashboard.png)

---

## Project structure

```
src/
  types.ts        Domain types, status flow, payment constants
  db.ts           SQLite schema + demo seed (node:sqlite)
  repository.ts   Business logic: assignment, status rules, payment
  server.ts       Express REST API + static hosting
  repository.assignment.test.ts   Unit tests: reporter assignment logic
  repository.status.test.ts       Unit tests: status state machine
public/
  index.html      Dashboard (vanilla JS, no build step)
docs/
  screenshot-dashboard.png        Dashboard screenshot (see Sample Outputs)
```

## Design notes / trade-offs

- **`node:sqlite`** (Node 22.5+) was chosen over `better-sqlite3` to avoid native compilation — the app runs with zero build tooling. The DB file persists between runs.
- Business rules (status progression, assignment guards) live in `repository.ts` so the API layer stays thin and the rules are unit-testable in isolation.
- The **no-available-reporter** edge case is handled explicitly rather than silently: `suggestReporter()` returns `undefined` and auto-assignment throws a clear `409 "No available reporter to assign"`. This was already the behavior; it is now locked in by a unit test. (`DB_PATH` was made overridable so tests can run against an in-memory DB — the only change made to support testing; production behavior is unchanged.)
- The dashboard is intentionally minimal per the brief ("function > design") but covers the full flow: create jobs, assign reporter/editor, advance status, and see live payout totals.
