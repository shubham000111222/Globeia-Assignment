// What a customer is allowed to see about their order — and nothing else.
//
// buildCustomerStatus constructs a brand-new object with exactly the safe
// fields, picked one by one. The database row is never spread or passed
// through, so fields like holdReason, heldFrom, history or staff names
// cannot leak into a response by accident.

import { TODAY } from "./config";
import { getOrder, normalizeEmail, type OrderRecord } from "./orders";
import { dueDate } from "./rules";
import type { Service, Stage } from "./types";

export const SERVICE_WORDS: Record<Service, string> = {
  POLICE_CERT: "Police certificate",
  APOSTILLE: "Apostille",
  FINGERPRINT: "Fingerprinting",
};

// Stage names translated into sentences a customer understands. Internal
// stage codes (RECEIVED, ON_HOLD, ...) never reach the customer.
export const STAGE_TEXT: Record<Stage, string> = {
  RECEIVED: "Received. We are checking your documents.",
  DOCS_CHECKED: "Your documents have been checked. We are preparing the next step.",
  SUBMITTED: "Submitted. We are waiting for the authority.",
  ISSUED: "Issued. Your document is on its way to you.",
  DELIVERED: "Delivered.",
  ON_HOLD: "Paused. Our team will contact you if we need anything.",
};

export const TAKING_LONGER_MESSAGE =
  "Taking longer than expected, we are working on it.";

// One message for every failed lookup, so a reply never reveals whether the
// reference or the email was the wrong part.
export const STATUS_NOT_FOUND_MESSAGE =
  "We could not find an order matching that reference and email.";

export interface CustomerStatusView {
  reference: string;
  service: string; // in words, e.g. "Police certificate"
  stage: string; // plain language, e.g. "Submitted. We are waiting for the authority."
  expectedDate: string | null; // YYYY-MM-DD due date, when still in the future
  message: string | null; // set instead of a date when we are past it
}

export function buildCustomerStatus(order: OrderRecord): CustomerStatusView {
  const due = dueDate(order);

  let expectedDate: string | null = null;
  let message: string | null = null;
  if (order.stage !== "DELIVERED") {
    if (due < TODAY) {
      // Already past the due date: apologise instead of quoting a past date.
      // (A hold does not pause the clock, so this applies on hold too.)
      message = TAKING_LONGER_MESSAGE;
    } else {
      expectedDate = due;
    }
  }
  // Delivered orders need neither: the stage text already says "Delivered."

  // Field by field — the only fields a customer may ever see.
  return {
    reference: order.reference,
    service: SERVICE_WORDS[order.service],
    stage: STAGE_TEXT[order.stage],
    expectedDate,
    message,
  };
}

// Look an order up by reference + email. Returns null for BOTH a wrong
// reference and a wrong email, so callers can answer identically either way.
export async function findCustomerStatus(
  reference: string,
  email: string,
): Promise<CustomerStatusView | null> {
  const order = await getOrder(reference);
  if (order === null || normalizeEmail(order.email) !== normalizeEmail(email)) {
    return null;
  }
  return buildCustomerStatus(order);
}
