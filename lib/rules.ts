// Business rules: due dates, late / at-risk status, and stage transitions.
// Pure functions over plain data — no database — so they are easy to test.

import { TODAY } from "./config";
import { addWorkingDays } from "./dates";
import {
  FLOW_STAGES,
  type ActionType,
  type FlowStage,
  type OrderLike,
  type OrderStatus,
  type Service,
  type Stage,
} from "./types";

// How many working days each service may take. Day 1 is the first working
// day AFTER receivedOn, so a FINGERPRINT order received on Friday is due
// the following Wednesday (Mon 1, Tue 2, Wed 3).
export const TARGET_WORKING_DAYS: Record<Service, number> = {
  POLICE_CERT: 10,
  APOSTILLE: 7,
  FINGERPRINT: 3,
};

// An undelivered order is "at risk" when its due date is today or within
// this many working days.
export const AT_RISK_WORKING_DAYS = 2;

export function dueDate(order: Pick<OrderLike, "service" | "receivedOn">): string {
  return addWorkingDays(order.receivedOn, TARGET_WORKING_DAYS[order.service]);
}

export function getStatus(order: OrderLike, today: string = TODAY): OrderStatus {
  if (order.stage === "DELIVERED") {
    return "delivered";
  }
  const due = dueDate(order);
  // "YYYY-MM-DD" strings compare correctly as text, so < and <= work as dates.
  if (due < today) {
    return "late";
  }
  if (due <= addWorkingDays(today, AT_RISK_WORKING_DAYS)) {
    return "at-risk";
  }
  return "on-track";
  // Note: ON_HOLD is deliberately not checked above. A hold does not pause
  // the clock, so an on-hold order can still be late or at risk.
}

// Stage transitions -------------------------------------------------------

// The next journey stage after `stage`, or null when there is none
// (DELIVERED has ended; ON_HOLD must be resumed first).
export function nextStage(stage: Stage): FlowStage | null {
  if (stage === "ON_HOLD") {
    return null;
  }
  const index = FLOW_STAGES.indexOf(stage);
  if (index < 0 || index >= FLOW_STAGES.length - 1) {
    return null;
  }
  return FLOW_STAGES[index + 1];
}

export function canAdvance(stage: Stage): boolean {
  return nextStage(stage) !== null;
}

export function canHold(stage: Stage): boolean {
  return stage !== "DELIVERED" && stage !== "ON_HOLD";
}

export function canResume(stage: Stage): boolean {
  return stage === "ON_HOLD";
}

export interface TransitionAction {
  type: ActionType;
  reason?: string | null; // required, non-blank, for "hold"
}

export type TransitionResult =
  | {
      ok: true;
      action: ActionType;
      fromStage: Stage;
      toStage: Stage;
      heldFrom: Stage | null; // new heldFrom value to store
      holdReason: string | null; // new holdReason value to store
      reason: string | null; // trimmed reason, for the history row
      stageSince: string; // always `today` — every move restarts the stage clock
    }
  | { ok: false; error: string };

export function isFlowStage(stage: Stage | null): stage is FlowStage {
  return stage !== null && (FLOW_STAGES as readonly string[]).includes(stage);
}

// Work out what `action` does to an order in its current stage. The caller
// (Phase 3) applies the result to the database; this only decides the move.
export function applyTransition(
  order: { stage: Stage; heldFrom: Stage | null },
  action: TransitionAction,
  today: string = TODAY,
): TransitionResult {
  const fromStage = order.stage;
  const reason = action.reason?.trim() || null; // blank counts as no reason

  const succeed = (
    toStage: Stage,
    heldFrom: Stage | null,
    holdReason: string | null,
  ): TransitionResult => ({
    ok: true,
    action: action.type,
    fromStage,
    toStage,
    heldFrom,
    holdReason,
    reason,
    stageSince: today,
  });
  const fail = (error: string): TransitionResult => ({ ok: false, error });

  if (action.type === "advance") {
    const toStage = nextStage(fromStage);
    if (toStage === null) {
      return fail(
        fromStage === "ON_HOLD"
          ? "An on-hold order must be resumed before it can advance."
          : "A delivered order cannot advance.",
      );
    }
    // Exactly one step along the journey — never a skip.
    return succeed(toStage, null, null);
  }

  if (action.type === "hold") {
    if (fromStage === "DELIVERED") {
      return fail("A delivered order cannot be put on hold.");
    }
    if (fromStage === "ON_HOLD") {
      return fail("This order is already on hold.");
    }
    if (reason === null) {
      return fail("A hold reason is required.");
    }
    // Remember where it was, so resume can return it there.
    return succeed("ON_HOLD", fromStage, reason);
  }

  // action.type === "resume"
  if (fromStage !== "ON_HOLD") {
    return fail("Only an on-hold order can be resumed.");
  }
  const heldFrom = order.heldFrom;
  if (!isFlowStage(heldFrom)) {
    return fail("This on-hold order has no stage to resume to.");
  }
  return succeed(heldFrom, null, null);
}
