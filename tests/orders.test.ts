import { describe, expect, it } from "vitest";
import ordersJson from "@/data/orders.json";
import {
  normalizeEmail,
  normalizeReference,
  warningsFor,
  type OrderRecord,
} from "@/lib/orders";

// The sample JSON stores fields as plain strings; cast it once to the typed
// record shape lib/orders.ts works with (warningsFor is pure — no database).
const orders = ordersJson as unknown as OrderRecord[];

function byReference(reference: string): OrderRecord {
  const order = orders.find((o) => o.reference === reference);
  if (!order) {
    throw new Error(`No sample order ${reference}`);
  }
  return order;
}

describe("warningsFor", () => {
  it("flags an on-hold order with no reason (PT-1009)", () => {
    expect(warningsFor(byReference("PT-1009"), orders)).toContain(
      "On hold with missing reason",
    );
  });

  it("does not flag an on-hold order that has a reason (PT-1004)", () => {
    expect(warningsFor(byReference("PT-1004"), orders)).toEqual([]);
  });

  it("flags both possible duplicates (PT-1007 and PT-1008)", () => {
    expect(warningsFor(byReference("PT-1007"), orders)).toContain(
      "Possible duplicate",
    );
    expect(warningsFor(byReference("PT-1008"), orders)).toContain(
      "Possible duplicate",
    );
    expect(warningsFor(byReference("PT-1001"), orders)).not.toContain(
      "Possible duplicate",
    );
  });

  it("flags neededBy earlier than the due date, and only then", () => {
    // PT-1007: needed by 2027-01-12, due 2027-01-13.
    expect(warningsFor(byReference("PT-1007"), orders)).toContain(
      "Customer needs it before target",
    );
    // PT-1011: needed by 2027-01-14, due 2027-01-22.
    expect(warningsFor(byReference("PT-1011"), orders)).toContain(
      "Customer needs it before target",
    );
    // PT-1002: needed by 2027-01-13, due 2027-01-11 — target is sooner.
    expect(warningsFor(byReference("PT-1002"), orders)).not.toContain(
      "Customer needs it before target",
    );
  });
});

describe("normalisation", () => {
  it("trims and uppercases references", () => {
    expect(normalizeReference(" pt-1009 ")).toBe("PT-1009");
  });

  it("trims and lowercases emails", () => {
    expect(normalizeEmail(" Mei.Tanaka@Example.com ")).toBe(
      "mei.tanaka@example.com",
    );
  });
});
