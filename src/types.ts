// Domain types for the Court Reporting Workflow Manager

export type JobStatus =
  | "NEW"
  | "ASSIGNED"
  | "TRANSCRIBED"
  | "REVIEWED"
  | "COMPLETED";

// Ordered status pipeline. Index defines progression order.
export const STATUS_FLOW: JobStatus[] = [
  "NEW",
  "ASSIGNED",
  "TRANSCRIBED",
  "REVIEWED",
  "COMPLETED",
];

export type JobLocation = "physical" | "remote";

export type ReviewStatus = "pending" | "approved";

export interface Reporter {
  id: number;
  name: string;
  city: string;
  available: boolean;
}

export interface Editor {
  id: number;
  name: string;
  flat_fee: number; // flat fee paid per job (IDR)
}

export interface Job {
  id: number;
  case_name: string;
  duration_minutes: number;
  location: JobLocation;
  city: string | null; // relevant for physical jobs
  status: JobStatus;
  reporter_id: number | null;
  editor_id: number | null;
  review_status: ReviewStatus | null;
  created_at: string;
}

// Payment configuration / business rules
export const RATE_PER_MINUTE = 2000; // IDR per transcribed minute, paid to reporter
export const DEFAULT_EDITOR_FLAT_FEE = 50000; // IDR per job, paid to editor

export interface PaymentBreakdown {
  reporter_payout: number;
  editor_payout: number;
  total_payout: number;
  rate_per_minute: number;
  duration_minutes: number;
}
