import { describe, expect, it } from "vitest";
import ordersJson from "@/data/orders.json";
import { TODAY } from "@/lib/config";
import {
  applyTransition,
  dueDate,
  getStatus,
  type TransitionResult,
} from "@/lib/rules";
import type { OrderLike } from "@/lib/types";

// The sample JSON stores stage/service as plain strings (it is just data).
// Cast it to the typed shape the rules expect, once, here.
interface SampleOrder extends OrderLike {
  reference: string;
  stageSince: string;
  neededBy: string | null;
  holdReason: string | null;
}
const orders = ordersJson as unknown as SampleOrder[];

function byReference(reference: string): SampleOrder {
  const order = orders.find((o) => o.reference === reference);
  if (!order) {
    throw new Error(`No sample order ${reference}`);
  }
  return order;
}

function fakeOrder(overrides: Partial<OrderLike>): OrderLike {
  return {
    service: "FINGERPRINT",
    receivedOn: "2027-01-08",
    stage: "RECEIVED",
    heldFrom: null,
    ...overrides,
  };
}

function unwrap(result: TransitionResult) {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result;
}

describe("dueDate", () => {
  it("matches the due dates pinned in the brief", () => {
    expect(dueDate(byReference("PT-1001"))).toBe("2027-01-07");
    expect(dueDate(byReference("PT-1002"))).toBe("2027-01-11");
    expect(dueDate(byReference("PT-1006"))).toBe("2027-01-15"); // received on a Saturday
  });

  it("gives the expected due date for every sample order", () => {
    const dues = orders.map((o) => [o.reference, dueDate(o)]);
    expect(dues).toEqual([
      ["PT-1001", "2027-01-07"],
      ["PT-1002", "2027-01-11"],
      ["PT-1003", "2027-01-12"],
      ["PT-1004", "2027-01-18"],
      ["PT-1005", "2026-12-30"],
      ["PT-1006", "2027-01-15"],
      ["PT-1007", "2027-01-13"],
      ["PT-1008", "2027-01-13"],
      ["PT-1009", "2027-01-06"],
      ["PT-1010", "2027-01-08"],
      ["PT-1011", "2027-01-22"],
      ["PT-1012", "2027-01-08"],
    ]);
  });
});

describe("getStatus", () => {
  const referencesByStatus = (status: string) =>
    orders.filter((o) => getStatus(o) === status).map((o) => o.reference);

  it("marks the brief's late orders as late", () => {
    expect(referencesByStatus("late")).toEqual([
      "PT-1001",
      "PT-1009",
      "PT-1010",
      "PT-1012",
    ]);
  });

  it("marks the brief's at-risk orders as at-risk", () => {
    expect(referencesByStatus("at-risk")).toEqual([
      "PT-1002",
      "PT-1003",
      "PT-1007",
      "PT-1008",
    ]);
  });

  it("marks the rest delivered or on-track", () => {
    expect(referencesByStatus("delivered")).toEqual(["PT-1005"]);
    expect(referencesByStatus("on-track")).toEqual([
      "PT-1004",
      "PT-1006",
      "PT-1011",
    ]);
  });

  it("treats due 2027-01-13 as at-risk and due 2027-01-14 as not", () => {
    const due13 = fakeOrder({ receivedOn: "2027-01-08" }); // FINGERPRINT: Mon 1, Tue 2, Wed 3
    const due14 = fakeOrder({ receivedOn: "2027-01-11" }); // FINGERPRINT: Tue 1, Wed 2, Thu 3
    expect(dueDate(due13)).toBe("2027-01-13");
    expect(dueDate(due14)).toBe("2027-01-14");
    expect(getStatus(due13)).toBe("at-risk");
    expect(getStatus(due14)).toBe("on-track");
  });

  it("does not pause the clock for on-hold orders", () => {
    // PT-1009 is ON_HOLD but its due date (2027-01-06) is before TODAY.
    expect(byReference("PT-1009").stage).toBe("ON_HOLD");
    expect(getStatus(byReference("PT-1009"))).toBe("late");
  });

  it("never calls a delivered order late, even past its due date", () => {
    expect(getStatus(byReference("PT-1005"))).toBe("delivered");
  });
});

describe("applyTransition: advance", () => {
  it("moves exactly one step, never skipping a stage", () => {
    const result = unwrap(applyTransition(fakeOrder({ stage: "RECEIVED" }), { type: "advance" }));
    expect(result.fromStage).toBe("RECEIVED");
    expect(result.toStage).toBe("DOCS_CHECKED"); // not SUBMITTED
    expect(result.stageSince).toBe(TODAY);
  });

  it("can advance the last step into DELIVERED", () => {
    const result = unwrap(applyTransition(fakeOrder({ stage: "ISSUED" }), { type: "advance" }));
    expect(result.toStage).toBe("DELIVERED");
  });

  it("rejects advancing a delivered order", () => {
    const result = applyTransition(fakeOrder({ stage: "DELIVERED" }), { type: "advance" });
    expect(result.ok).toBe(false);
  });

  it("rejects advancing an on-hold order", () => {
    const result = applyTransition(
      fakeOrder({ stage: "ON_HOLD", heldFrom: "RECEIVED" }),
      { type: "advance" },
    );
    expect(result.ok).toBe(false);
  });
});

describe("applyTransition: hold", () => {
  it("puts the order on hold, remembers the stage, and trims the reason", () => {
    const result = unwrap(
      applyTransition(fakeOrder({ stage: "SUBMITTED" }), {
        type: "hold",
        reason: "  Waiting for a document  ",
      }),
    );
    expect(result.toStage).toBe("ON_HOLD");
    expect(result.heldFrom).toBe("SUBMITTED");
    expect(result.holdReason).toBe("Waiting for a document");
    expect(result.stageSince).toBe(TODAY);
  });

  it("rejects a blank hold reason", () => {
    expect(
      applyTransition(fakeOrder({}), { type: "hold", reason: "   " }).ok,
    ).toBe(false);
    expect(applyTransition(fakeOrder({}), { type: "hold" }).ok).toBe(false);
  });

  it("rejects holding a delivered order", () => {
    const result = applyTransition(fakeOrder({ stage: "DELIVERED" }), {
      type: "hold",
      reason: "Too late",
    });
    expect(result.ok).toBe(false);
  });

  it("rejects holding an order that is already on hold", () => {
    const result = applyTransition(
      fakeOrder({ stage: "ON_HOLD", heldFrom: "RECEIVED" }),
      { type: "hold", reason: "Again" },
    );
    expect(result.ok).toBe(false);
  });
});

describe("applyTransition: resume", () => {
  it("returns the order to the stage it was held from and clears the hold", () => {
    const result = unwrap(
      applyTransition(fakeOrder({ stage: "ON_HOLD", heldFrom: "DOCS_CHECKED" }), {
        type: "resume",
      }),
    );
    expect(result.toStage).toBe("DOCS_CHECKED");
    expect(result.heldFrom).toBeNull();
    expect(result.holdReason).toBeNull();
    expect(result.stageSince).toBe(TODAY);
  });

  it("rejects resuming an order that is not on hold", () => {
    expect(applyTransition(fakeOrder({ stage: "RECEIVED" }), { type: "resume" }).ok).toBe(false);
  });

  it("rejects resuming when the held-from stage is missing", () => {
    const result = applyTransition(fakeOrder({ stage: "ON_HOLD", heldFrom: null }), {
      type: "resume",
    });
    expect(result.ok).toBe(false);
  });
});
