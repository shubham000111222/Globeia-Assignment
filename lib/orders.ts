// Database reads and writes for orders, plus the mapping between database
// rows and the typed shapes the rest of the app uses.
//
// Why mapping matters: SQLite stores stage/service as plain TEXT (see
// lib/types.ts), so a Prisma row types them as `string`. Before any row is
// handed to the rules or a page, we check those strings against the known
// values — an unknown value means the data is broken, and we fail loudly
// instead of guessing.

import type { History as DbHistory, Order as DbOrder } from "@prisma/client";
import { db } from "./db";
import { TODAY } from "./config";
import { applyTransition, dueDate } from "./rules";
import {
  ACTIONS,
  SERVICES,
  STAGES,
  type ActionType,
  type OrderLike,
  type OrderStatus,
  type Service,
  type Stage,
} from "./types";

// --- Normalising lookups --------------------------------------------------
// Emails are stored trimmed and lowercased; references trimmed and
// uppercased. Applying the same normalisation on the way in (seed) and on
// lookup means "pt-1001", " PT-1001 " and "PT-1001" all find the same order.

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeReference(reference: string): string {
  return reference.trim().toUpperCase();
}

// --- Typed records --------------------------------------------------------

export interface OrderRecord extends OrderLike {
  reference: string;
  customerName: string;
  email: string;
  stageSince: string; // YYYY-MM-DD
  neededBy: string | null; // YYYY-MM-DD
  holdReason: string | null;
}

export interface HistoryRecord {
  id: number;
  orderReference: string;
  action: ActionType;
  fromStage: Stage;
  toStage: Stage;
  reason: string | null;
  actor: string;
  at: Date; // real timestamp of the move
  businessDate: string; // TODAY on the day the move happened
}

export const STATUS_LABELS: Record<OrderStatus, string> = {
  delivered: "Delivered",
  late: "Late",
  "at-risk": "At risk",
  "on-track": "On track",
};

function asService(value: string, reference: string): Service {
  if ((SERVICES as readonly string[]).includes(value)) {
    return value as Service;
  }
  throw new Error(`Order ${reference} has unknown service "${value}"`);
}

function asStage(value: string, reference: string, field = "stage"): Stage {
  if ((STAGES as readonly string[]).includes(value)) {
    return value as Stage;
  }
  throw new Error(`Order ${reference} has unknown ${field} "${value}"`);
}

function asAction(value: string, orderReference: string): ActionType {
  if ((ACTIONS as readonly string[]).includes(value)) {
    return value as ActionType;
  }
  throw new Error(`History for ${orderReference} has unknown action "${value}"`);
}

function toOrderRecord(row: DbOrder): OrderRecord {
  return {
    reference: row.reference,
    customerName: row.customerName,
    email: row.email,
    service: asService(row.service, row.reference),
    receivedOn: row.receivedOn,
    stage: asStage(row.stage, row.reference),
    stageSince: row.stageSince,
    neededBy: row.neededBy,
    heldFrom:
      row.heldFrom === null
        ? null
        : asStage(row.heldFrom, row.reference, "heldFrom"),
    holdReason: row.holdReason,
  };
}

function toHistoryRecord(row: DbHistory): HistoryRecord {
  return {
    id: row.id,
    orderReference: row.orderReference,
    action: asAction(row.action, row.orderReference),
    fromStage: asStage(row.fromStage, row.orderReference, "fromStage"),
    toStage: asStage(row.toStage, row.orderReference, "toStage"),
    reason: row.reason,
    actor: row.actor,
    at: new Date(row.at),
    businessDate: row.businessDate,
  };
}

// --- Reads ------------------------------------------------------------------

export async function listOrders(): Promise<OrderRecord[]> {
  const rows = await db.order.findMany({ orderBy: { reference: "asc" } });
  return rows.map(toOrderRecord);
}

export async function getOrder(reference: string): Promise<OrderRecord | null> {
  const row = await db.order.findUnique({
    where: { reference: normalizeReference(reference) },
  });
  return row === null ? null : toOrderRecord(row);
}

export async function listHistory(reference: string): Promise<HistoryRecord[]> {
  const rows = await db.history.findMany({
    where: { orderReference: normalizeReference(reference) },
    orderBy: [{ at: "desc" }, { id: "desc" }], // newest first
  });
  return rows.map(toHistoryRecord);
}

// --- Data-quality warnings (shown in the UI, never sent to customers) -----
//
// Pure function over already-loaded orders, so the list page can reuse the
// one query it already made and tests need no database.

export function warningsFor(order: OrderRecord, allOrders: OrderRecord[]): string[] {
  const warnings: string[] = [];

  if (order.stage === "ON_HOLD" && !order.holdReason?.trim()) {
    warnings.push("On hold with missing reason");
  }

  const email = normalizeEmail(order.email);
  const hasDuplicate = allOrders.some(
    (other) =>
      other.reference !== order.reference &&
      normalizeEmail(other.email) === email &&
      other.service === order.service &&
      other.receivedOn === order.receivedOn,
  );
  if (hasDuplicate) {
    warnings.push("Possible duplicate");
  }

  // The customer's own deadline beats our target — worth flagging, even
  // though late / at-risk status still follow the due date (see lib/rules.ts).
  if (order.neededBy !== null && order.neededBy < dueDate(order)) {
    warnings.push("Customer needs it before target");
  }

  return warnings;
}

// --- Writes: applying an action --------------------------------------------
//
// The caller (the API route) has already validated the input shape with
// Zod. expectedStage is the stage the caller saw when rendering the page:
// if the order has moved since, we reject instead of moving it twice.

export interface OrderActionInput {
  type: ActionType;
  actor: string;
  reason?: string | null;
  expectedStage: Stage;
}

export type OrderActionResult =
  | { ok: true; order: OrderRecord; fromStage: Stage; toStage: Stage }
  | { ok: false; status: 404 | 409; error: string };

// Thrown inside the transaction to abort it when the conditional update
// matches no row — i.e. someone else moved the order first.
class StaleStageError extends Error {}

export async function applyOrderAction(
  reference: string,
  input: OrderActionInput,
): Promise<OrderActionResult> {
  const ref = normalizeReference(reference);

  const existing = await getOrder(ref);
  if (existing === null) {
    return { ok: false, status: 404, error: "Order not found." };
  }

  if (existing.stage !== input.expectedStage) {
    return {
      ok: false,
      status: 409,
      error: `This order is ${existing.stage}, not ${input.expectedStage}. Refresh the page and try again.`,
    };
  }

  // The rules decide the move (and reject rule-breaking ones with 409).
  const result = applyTransition(existing, {
    type: input.type,
    reason: input.reason ?? null,
  });
  if (!result.ok) {
    return { ok: false, status: 409, error: result.error };
  }
  const move = result;

  try {
    // One transaction: the order update and its History row land together
    // or not at all. The updateMany is conditional on the stage still being
    // expectedStage (a compare-and-swap), so two clicks racing each other
    // cannot both move the order: the loser matches 0 rows, throws, and
    // its transaction rolls back — including any History row.
    await db.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { reference: ref, stage: input.expectedStage },
        data: {
          stage: move.toStage,
          stageSince: move.stageSince,
          heldFrom: move.heldFrom,
          holdReason: move.holdReason,
        },
      });
      if (updated.count !== 1) {
        throw new StaleStageError();
      }
      await tx.history.create({
        data: {
          orderReference: ref,
          action: move.action,
          fromStage: move.fromStage,
          toStage: move.toStage,
          reason: move.reason,
          actor: input.actor.trim(),
          businessDate: TODAY,
          // `at` is left to the database default: the real timestamp.
        },
      });
    });
  } catch (error) {
    if (error instanceof StaleStageError) {
      return {
        ok: false,
        status: 409,
        error:
          "This order was just changed by someone else. Refresh the page and try again.",
      };
    }
    throw error;
  }

  const order = await getOrder(ref);
  if (order === null) {
    throw new Error(`Order ${ref} disappeared after update`);
  }
  return { ok: true, order, fromStage: move.fromStage, toStage: move.toStage };
}
