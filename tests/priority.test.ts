import { describe, expect, it } from "vitest";
import ordersJson from "@/data/orders.json";
import { getTopOrders, PAST_RESERVE, TOP_LIMIT } from "@/lib/priority";
import type { OrderRecord } from "@/lib/orders";

// The sample JSON stores fields as plain strings; cast it once to the typed
// record shape the ranking works with (getTopOrders is pure — no database).
const sampleOrders = ordersJson as unknown as OrderRecord[];

function fakeOrder(partial: Partial<OrderRecord> & { reference: string }): OrderRecord {
  return {
    customerName: "Test Customer",
    email: `${partial.reference.toLowerCase()}@example.com`,
    service: "FINGERPRINT",
    receivedOn: "2027-01-08",
    stage: "RECEIVED",
    stageSince: "2027-01-08",
    neededBy: null,
    heldFrom: null,
    holdReason: null,
    ...partial,
  };
}

// Five past-due FINGERPRINT orders, due Jan 4, 5, 6, 7 and 8.
function pastFakes(): OrderRecord[] {
  return [
    fakeOrder({ reference: "PT-9101", receivedOn: "2026-12-30" }),
    fakeOrder({ reference: "PT-9102", receivedOn: "2026-12-31" }),
    fakeOrder({ reference: "PT-9103", receivedOn: "2027-01-01" }),
    fakeOrder({ reference: "PT-9104", receivedOn: "2027-01-04" }),
    fakeOrder({ reference: "PT-9105", receivedOn: "2027-01-05" }),
  ];
}

describe("getTopOrders with the sample data", () => {
  const picks = getTopOrders(sampleOrders);
  const references = picks.map((p) => p.order.reference);

  it("returns 10 orders, leaving out only PT-1012", () => {
    expect(picks).toHaveLength(10);
    expect(references).not.toContain("PT-1012");
    expect(references).not.toContain("PT-1005"); // delivered orders are not open
    for (const ref of [
      "PT-1001", "PT-1002", "PT-1003", "PT-1004", "PT-1006",
      "PT-1007", "PT-1008", "PT-1009", "PT-1010", "PT-1011",
    ]) {
      expect(references).toContain(ref);
    }
  });

  it("orders the display: imminent upcoming, then past picks, then the rest", () => {
    expect(references).toEqual([
      "PT-1002", // due today
      "PT-1003", // 1 working day left
      "PT-1007", // customer needs it tomorrow
      "PT-1008",
      "PT-1009", // past picks, oldest due first
      "PT-1001",
      "PT-1010",
      "PT-1011", // the rest, nearest deadline first
      "PT-1006",
      "PT-1004",
    ]);
  });

  it("uses the earlier of due date and neededBy as the deadline", () => {
    const byRef = (ref: string) => picks.find((p) => p.order.reference === ref);
    expect(byRef("PT-1011")?.deadline).toBe("2027-01-14"); // neededBy beats due Jan 22
    expect(byRef("PT-1011")?.daysLeft).toBe(3);
    expect(byRef("PT-1006")?.deadline).toBe("2027-01-15"); // due beats neededBy Jan 29
    expect(byRef("PT-1006")?.daysLeft).toBe(4);
    expect(byRef("PT-1002")?.daysLeft).toBe(0); // due today
    expect(byRef("PT-1009")?.daysLeft).toBe(-3); // past deadline is negative
  });

  it("counts stages left, using heldFrom for on-hold orders", () => {
    const byRef = (ref: string) => picks.find((p) => p.order.reference === ref);
    expect(byRef("PT-1003")?.stagesLeft).toBe(4); // RECEIVED
    expect(byRef("PT-1010")?.stagesLeft).toBe(1); // ISSUED
    expect(byRef("PT-1009")?.stagesLeft).toBe(3); // ON_HOLD held from DOCS_CHECKED
    expect(byRef("PT-1004")?.stagesLeft).toBe(4); // ON_HOLD held from RECEIVED
  });

  it("gives each pick a one-line reason and next action", () => {
    const byRef = (ref: string) => picks.find((p) => p.order.reference === ref);
    expect(byRef("PT-1007")).toMatchObject({
      reason: "Customer needs it tomorrow",
      nextAction: "check documents",
    });
    expect(byRef("PT-1002")).toMatchObject({
      reason: "Due today",
      nextAction: "submit documents",
    });
    expect(byRef("PT-1001")?.reason).toBe("Past due date");
    expect(byRef("PT-1004")?.nextAction).toBe(
      "Clear hold: Passport scan unreadable",
    );
    expect(byRef("PT-1009")?.nextAction).toBe("Clear hold (missing reason)");
  });
});

describe("getTopOrders selection rules", () => {
  it("exposes the limit and the past reserve as named constants", () => {
    expect(TOP_LIMIT).toBe(10);
    expect(PAST_RESERVE).toBe(3);
  });

  it("reserves at most 3 past places, then fills from upcoming", () => {
    const upcoming = [
      "2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14",
      "2027-01-15", "2027-01-18", "2027-01-19", "2027-01-20",
    ].map((neededBy, i) =>
      fakeOrder({
        reference: `PT-920${i + 1}`,
        service: "POLICE_CERT",
        receivedOn: "2027-01-08",
        neededBy,
      }),
    );

    const picks = getTopOrders([...pastFakes(), ...upcoming]);

    // Only the 3 oldest past orders get in; PT-9104/PT-9105 and the
    // furthest upcoming order (PT-9208) are left out.
    expect(picks.map((p) => p.order.reference)).toEqual([
      "PT-9201", "PT-9202", "PT-9203", // upcoming due within 2 working days
      "PT-9101", "PT-9102", "PT-9103", // the past picks
      "PT-9204", "PT-9205", "PT-9206", "PT-9207", // the rest of upcoming
    ]);
  });

  it("backfills from the rest of past when upcoming runs out", () => {
    const upcoming = [
      fakeOrder({
        reference: "PT-9301",
        service: "POLICE_CERT",
        receivedOn: "2027-01-08",
        neededBy: "2027-01-20",
      }),
      fakeOrder({
        reference: "PT-9302",
        service: "POLICE_CERT",
        receivedOn: "2027-01-08",
        neededBy: "2027-01-21",
      }),
      fakeOrder({ reference: "PT-9303", stage: "DELIVERED" }),
    ];

    const picks = getTopOrders([...pastFakes(), ...upcoming]);

    // 7 open orders, so all are returned: 3 past picks first (nothing is
    // due within 2 working days), then upcoming, then the backfilled past.
    expect(picks.map((p) => p.order.reference)).toEqual([
      "PT-9101", "PT-9102", "PT-9103",
      "PT-9301", "PT-9302",
      "PT-9104", "PT-9105",
    ]);
  });
});
