// The app's fixed vocabulary: service names, stage names, action names.
//
// In the database these are plain TEXT columns. SQLite has no enum type and
// Prisma 6 does not offer one for SQLite, so the database on its own cannot
// stop a wrong string (e.g. stage = "DONE") from being stored. These
// TypeScript union types are our guardrail on the code side — and in Phase 3,
// lib/orders.ts will check database rows against them before passing them to
// the rules.

export const SERVICES = ["POLICE_CERT", "APOSTILLE", "FINGERPRINT"] as const;
export type Service = (typeof SERVICES)[number];

export const STAGES = [
  "RECEIVED",
  "DOCS_CHECKED",
  "SUBMITTED",
  "ISSUED",
  "DELIVERED",
  "ON_HOLD",
] as const;
export type Stage = (typeof STAGES)[number];

// The normal journey, in order. ON_HOLD sits outside it: an order goes on
// hold from whichever journey stage it is in, then resumes back to it.
export const FLOW_STAGES = [
  "RECEIVED",
  "DOCS_CHECKED",
  "SUBMITTED",
  "ISSUED",
  "DELIVERED",
] as const;
export type FlowStage = (typeof FLOW_STAGES)[number];

export const ACTIONS = ["advance", "hold", "resume"] as const;
export type ActionType = (typeof ACTIONS)[number];

// Delivered is its own status; late / at-risk / on-track are worked out from
// the due date in lib/rules.ts.
export type OrderStatus = "delivered" | "late" | "at-risk" | "on-track";

// The few order fields the date/stage rules need. Keeping this small means
// tests can pass plain objects, and pages only hand the rules mapped,
// validated rows (see lib/orders.ts in Phase 3).
export interface OrderLike {
  service: Service;
  receivedOn: string; // YYYY-MM-DD
  stage: Stage;
  heldFrom: Stage | null; // journey stage before the hold, while ON_HOLD
}
