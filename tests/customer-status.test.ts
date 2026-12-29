import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import ordersJson from "@/data/orders.json";
// NOTE: lib/customer-status is imported dynamically in beforeAll (after
// createTestDb sets DATABASE_URL to the throwaway test database). A static
// import would evaluate lib/db.ts at file-load time — with the dev
// DATABASE_URL — and this suite would silently write its fixtures into
// prisma/dev.db. Only the TYPE is imported statically (erased at runtime).
import type * as customerStatusModule from "@/lib/customer-status";
import type { OrderRecord } from "@/lib/orders";
import { createTestDb, removeTestDbFiles } from "./helpers/test-db";
import type { PrismaClient } from "@prisma/client";
import type { GET } from "@/app/api/status/route";

// The sample JSON stores fields as plain strings; cast it once to the typed
// record shape the builder works with (buildCustomerStatus is pure).
const sampleOrders = ordersJson as unknown as OrderRecord[];

function byReference(reference: string): OrderRecord {
  const order = sampleOrders.find((o) => o.reference === reference);
  if (!order) {
    throw new Error(`No sample order ${reference}`);
  }
  return order;
}

describe("buildCustomerStatus", () => {
  it("returns only the customer-safe fields, with an expected date", () => {
    const view = buildCustomerStatus(byReference("PT-1006"));
    expect(view).toEqual({
      reference: "PT-1006",
      service: "Police certificate",
      stage: "Submitted. We are waiting for the authority.",
      expectedDate: "2027-01-15",
      message: null,
    });
    expect(Object.keys(view).sort()).toEqual([
      "expectedDate",
      "message",
      "reference",
      "service",
      "stage",
    ]);
  });

  it("says taking longer instead of quoting a past due date when late", () => {
    const view = buildCustomerStatus(byReference("PT-1001")); // due 2027-01-07
    expect(view.expectedDate).toBeNull();
    expect(view.message).toBe(TAKING_LONGER_MESSAGE);
    expect(view.message?.toLowerCase()).toContain("taking longer than expected");
  });

  it("uses words for the service", () => {
    expect(buildCustomerStatus(byReference("PT-1002")).service).toBe("Apostille");
    expect(buildCustomerStatus(byReference("PT-1003")).service).toBe("Fingerprinting");
  });

  it("gives a delivered order neither a date nor an apology", () => {
    const view = buildCustomerStatus(byReference("PT-1005"));
    expect(view.stage).toBe("Delivered.");
    expect(view.expectedDate).toBeNull();
    expect(view.message).toBeNull();
  });

  it("never leaks the hold reason or other internal fields", () => {
    // PT-1004 is on hold with reason "Passport scan unreadable".
    const view = buildCustomerStatus(byReference("PT-1004"));
    expect(view.stage).toBe(
      "Paused. Our team will contact you if we need anything.",
    );
    const text = JSON.stringify(view);
    expect(text).not.toContain("Passport scan unreadable");
    expect(text).not.toContain("ON_HOLD");
    expect(text).not.toContain("RECEIVED"); // heldFrom stays internal
    expect(text).not.toContain("Lucas Pereira");
    expect(text).not.toContain("lucas.pereira@example.com");
  });

  it("reads paused (not the internal missing-reason warning) for PT-1009", () => {
    const view = buildCustomerStatus(byReference("PT-1009"));
    expect(view.stage).toBe(
      "Paused. Our team will contact you if we need anything.",
    );
    expect(JSON.stringify(view)).not.toContain("missing reason");
    // PT-1009 is also past its due date, hold or not.
    expect(view.message).toBe(TAKING_LONGER_MESSAGE);
  });
});

// --- API route, against a throwaway test database -------------------------

let db: PrismaClient;
let get: typeof GET;
let NextRequestCtor: typeof import("next/server").NextRequest;
let buildCustomerStatus: typeof customerStatusModule.buildCustomerStatus;
let STATUS_NOT_FOUND_MESSAGE: typeof customerStatusModule.STATUS_NOT_FOUND_MESSAGE;
let TAKING_LONGER_MESSAGE: typeof customerStatusModule.TAKING_LONGER_MESSAGE;

beforeAll(async () => {
  db = await createTestDb("test-status.db");
  const customerStatus = await import("@/lib/customer-status");
  buildCustomerStatus = customerStatus.buildCustomerStatus;
  STATUS_NOT_FOUND_MESSAGE = customerStatus.STATUS_NOT_FOUND_MESSAGE;
  TAKING_LONGER_MESSAGE = customerStatus.TAKING_LONGER_MESSAGE;
  const [routeModule, nextServer] = await Promise.all([
    import("@/app/api/status/route"),
    import("next/server"),
  ]);
  get = routeModule.GET;
  NextRequestCtor = nextServer.NextRequest;
});

afterAll(async () => {
  await db.$disconnect();
  removeTestDbFiles();
});

interface SeedOrder {
  reference: string;
  email: string;
  service?: string;
  receivedOn?: string;
  stage?: string;
  heldFrom?: string | null;
  holdReason?: string | null;
}

async function seedOrder({
  reference,
  email,
  service = "FINGERPRINT",
  receivedOn = "2027-01-08",
  stage = "RECEIVED",
  heldFrom = null,
  holdReason = null,
}: SeedOrder) {
  await db.order.create({
    data: {
      reference,
      customerName: "Test Customer",
      email,
      service,
      receivedOn,
      stage,
      stageSince: "2027-01-08",
      neededBy: null,
      heldFrom,
      holdReason,
    },
  });
}

beforeEach(async () => {
  await db.history.deleteMany({});
  await db.order.deleteMany({});
  await seedOrder({ reference: "PT-9001", email: "sam@example.com" });
  await seedOrder({
    reference: "PT-9002",
    email: "lucas@example.com",
    service: "POLICE_CERT",
    receivedOn: "2027-01-04",
    stage: "ON_HOLD",
    heldFrom: "RECEIVED",
    holdReason: "Passport scan unreadable",
  });
});

async function getStatus(reference: string, email: string) {
  const query = new URLSearchParams({ reference, email });
  const request = new NextRequestCtor(`http://localhost/api/status?${query}`);
  return get(request);
}

describe("GET /api/status", () => {
  it("returns the safe view for the right reference and email", async () => {
    const res = await getStatus("PT-9001", "sam@example.com");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      reference: "PT-9001",
      service: "Fingerprinting",
      stage: "Received. We are checking your documents.",
      expectedDate: "2027-01-13",
      message: null,
    });
  });

  it("matches reference and email case-insensitively", async () => {
    const res = await getStatus("pt-9001", " Sam@Example.com ");
    expect(res.status).toBe(200);
  });

  it("does not leak the hold reason of an on-hold order", async () => {
    const res = await getStatus("PT-9002", "lucas@example.com");
    expect(res.status).toBe(200);
    const text = JSON.stringify(await res.json());
    expect(text).toContain(
      "Paused. Our team will contact you if we need anything.",
    );
    expect(text).not.toContain("Passport scan unreadable");
    expect(text).not.toContain("RECEIVED");
  });

  it("gives identical replies for a wrong email and a wrong reference", async () => {
    const wrongEmail = await getStatus("PT-9001", "wrong@example.com");
    const wrongReference = await getStatus("PT-9999", "sam@example.com");

    expect(wrongEmail.status).toBe(404);
    expect(wrongReference.status).toBe(404);
    const expectedBody = {
      error: "We could not find an order matching that reference and email.",
    };
    expect(await wrongEmail.json()).toEqual(expectedBody);
    expect(await wrongReference.json()).toEqual(expectedBody);
    expect(STATUS_NOT_FOUND_MESSAGE).toBe(expectedBody.error);
  });

  it("gives the same reply when a parameter is missing", async () => {
    const request = new NextRequestCtor(
      "http://localhost/api/status?reference=PT-9001",
    );
    const res = await get(request);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: STATUS_NOT_FOUND_MESSAGE });
  });
});
