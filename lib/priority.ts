// Part 2: choosing which open orders to work on today.
//
// Scenario: 40 open orders, time for 10. The method, in short:
//   1. Split open orders into "past" (due date already passed) and
//      "upcoming" (everything else).
//   2. Always include up to PAST_RESERVE of the most overdue orders, so
//      late orders are not starved by newer ones.
//   3. Fill the remaining places from upcoming orders, nearest deadline
//      first (more stages left first when deadlines tie).
//   4. If places are still left, backfill from the rest of the past list.
//   5. Display in this order: upcoming picks due within 2 working days,
//      then the past picks, then everything else.
//
// Pure functions over already-loaded orders — no database access here.

import { TODAY } from "./config";
import { workingDaysBetween } from "./dates";
import { dueDate, isFlowStage } from "./rules";
import { FLOW_STAGES, type FlowStage } from "./types";
import type { OrderRecord } from "./orders";

export const TOP_LIMIT = 10;
export const PAST_RESERVE = 3;

export interface PriorityPick {
  order: OrderRecord;
  due: string; // target due date (YYYY-MM-DD)
  deadline: string; // earlier of due date and neededBy
  daysLeft: number; // working days from today to deadline (0 = today, negative = past)
  stagesLeft: number; // journey steps remaining to DELIVERED
  isPast: boolean; // due date is before today
  reason: string; // one-line why this order, e.g. "Customer needs it tomorrow"
  nextAction: string; // what to do next, e.g. "check documents"
}

// The journey stage that counts for an order: an on-hold order counts as
// the stage it was held from (falling back to RECEIVED if that is missing).
function effectiveStage(order: OrderRecord): FlowStage {
  if (order.stage !== "ON_HOLD") {
    return order.stage;
  }
  return isFlowStage(order.heldFrom) ? order.heldFrom : "RECEIVED";
}

function stagesLeftFor(order: OrderRecord): number {
  const stage = effectiveStage(order);
  return FLOW_STAGES.length - 1 - FLOW_STAGES.indexOf(stage);
}

// What to do next, by journey stage. On hold, the next action is always to
// clear the hold (with its reason, when staff recorded one).
const NEXT_ACTION_BY_STAGE: Record<FlowStage, string> = {
  RECEIVED: "check documents",
  DOCS_CHECKED: "submit documents",
  SUBMITTED: "follow up with the authority",
  ISSUED: "deliver to customer",
  DELIVERED: "none",
};

function nextActionFor(order: OrderRecord): string {
  if (order.stage === "ON_HOLD") {
    const reason = order.holdReason?.trim();
    return reason ? `Clear hold: ${reason}` : "Clear hold (missing reason)";
  }
  return NEXT_ACTION_BY_STAGE[effectiveStage(order)];
}

function reasonFor(
  order: OrderRecord,
  due: string,
  deadline: string,
  daysLeft: number,
  isPast: boolean,
): string {
  if (isPast) {
    return "Past due date";
  }
  // The customer's own date is sooner than our target: that is the deadline.
  if (order.neededBy !== null && order.neededBy < due) {
    if (daysLeft === 0) return "Customer needs it today";
    if (daysLeft === 1) return "Customer needs it tomorrow";
    return `Customer needs it by ${deadline}`;
  }
  if (daysLeft === 0) return "Due today";
  if (daysLeft === 1) return "Due tomorrow";
  return `Due in ${daysLeft} working days`;
}

interface ScoredOrder {
  order: OrderRecord;
  due: string;
  deadline: string;
  daysLeft: number;
  stagesLeft: number;
  isPast: boolean;
}

function scoreOrder(order: OrderRecord, today: string): ScoredOrder {
  const due = dueDate(order);
  const deadline =
    order.neededBy !== null && order.neededBy < due ? order.neededBy : due;
  return {
    order,
    due,
    deadline,
    daysLeft: workingDaysBetween(today, deadline),
    stagesLeft: stagesLeftFor(order),
    isPast: due < today,
  };
}

function byReference(a: ScoredOrder, b: ScoredOrder): number {
  if (a.order.reference < b.order.reference) return -1;
  if (a.order.reference > b.order.reference) return 1;
  return 0;
}

// Past: oldest due date first; ties go to the order with fewer stages left
// (quickest to finish), then reference for a stable order.
function comparePast(a: ScoredOrder, b: ScoredOrder): number {
  if (a.due !== b.due) return a.due < b.due ? -1 : 1;
  if (a.stagesLeft !== b.stagesLeft) return a.stagesLeft - b.stagesLeft;
  return byReference(a, b);
}

// Upcoming: nearest deadline first; ties go to the order with MORE stages
// left (it needs the most-notice head start), then reference.
function compareUpcoming(a: ScoredOrder, b: ScoredOrder): number {
  if (a.daysLeft !== b.daysLeft) return a.daysLeft - b.daysLeft;
  if (a.stagesLeft !== b.stagesLeft) return b.stagesLeft - a.stagesLeft;
  return byReference(a, b);
}

function toPick(scored: ScoredOrder): PriorityPick {
  return {
    order: scored.order,
    due: scored.due,
    deadline: scored.deadline,
    daysLeft: scored.daysLeft,
    stagesLeft: scored.stagesLeft,
    isPast: scored.isPast,
    reason: reasonFor(
      scored.order,
      scored.due,
      scored.deadline,
      scored.daysLeft,
      scored.isPast,
    ),
    nextAction: nextActionFor(scored.order),
  };
}

export function getTopOrders(
  orders: OrderRecord[],
  today: string = TODAY,
): PriorityPick[] {
  const open = orders
    .filter((order) => order.stage !== "DELIVERED")
    .map((order) => scoreOrder(order, today));

  const past = open.filter((o) => o.isPast).sort(comparePast);
  const upcoming = open.filter((o) => !o.isPast).sort(compareUpcoming);

  // 1) Reserve places for the most overdue orders.
  const pastPicks = past.slice(0, PAST_RESERVE);
  // 2) Fill the rest from upcoming, nearest deadline first.
  const upcomingPicks = upcoming.slice(
    0,
    Math.max(0, TOP_LIMIT - pastPicks.length),
  );
  // 3) Still places left (few upcoming orders)? Backfill from the rest of past.
  const backfill = past
    .slice(PAST_RESERVE)
    .slice(0, Math.max(0, TOP_LIMIT - pastPicks.length - upcomingPicks.length));

  // Display order: imminent upcoming first, then the past picks, then the rest.
  const display = [
    ...upcomingPicks.filter((o) => o.daysLeft <= 2),
    ...pastPicks,
    ...upcomingPicks.filter((o) => o.daysLeft > 2),
    ...backfill,
  ];

  return display.map(toPick);
}
