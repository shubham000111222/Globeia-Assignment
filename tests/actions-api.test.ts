import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import type { POST } from "@/app/api/orders/[reference]/actions/route";
import { createTestDb, removeTestDbFiles } from "./helpers/test-db";

// These tests run the real API route against a throwaway database
// (prisma/test.db — see tests/helpers/test-db.ts), never the development one.

let db: PrismaClient;
let post: typeof POST;
let NextRequestCtor: typeof import("next/server").NextRequest;

beforeAll(async () => {
  db = await createTestDb("test-actions.db");
  const [routeModule, nextServer] = await Promise.all([
    import("@/app/api/orders/[reference]/actions/route"),
    import("next/server"),
  ]);
  post = routeModule.POST;
  NextRequestCtor = nextServer.NextRequest;
});

afterAll(async () => {
  await db.$disconnect();
  removeTestDbFiles();
});

interface SeedOrder {
  reference: string;
  stage?: string;
  heldFrom?: string | null;
  holdReason?: string | null;
}

async function seedOrder({ reference, stage = "RECEIVED", heldFrom = null, holdReason = null }: SeedOrder) {
  await db.order.create({
    data: {
      reference,
      customerName: "Test Customer",
      email: `${reference.toLowerCase()}@example.com`,
      service: "FINGERPRINT",
      receivedOn: "2027-01-08",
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
  await seedOrder({ reference: "PT-9001" }); // RECEIVED
  await seedOrder({ reference: "PT-9002", stage: "ON_HOLD", heldFrom: "DOCS_CHECKED", holdReason: "Waiting" });
  await seedOrder({ reference: "PT-9003", stage: "DELIVERED" });
});

async function postAction(reference: string, body: unknown) {
  const request = new NextRequestCtor(
    `http://localhost/api/orders/${reference}/actions`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return post(request, { params: Promise.resolve({ reference }) });
}

async function historyFor(reference: string) {
  return db.history.findMany({
    where: { orderReference: reference },
    orderBy: { id: "asc" },
  });
}

describe("POST /api/orders/[reference]/actions", () => {
  it("advances one stage and writes a history row", async () => {
    const res = await postAction("PT-9001", {
      type: "advance",
      actor: "Sam",
      expectedStage: "RECEIVED",
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.toStage).toBe("DOCS_CHECKED");
    expect(body.order.stage).toBe("DOCS_CHECKED");

    const saved = await db.order.findUniqueOrThrow({
      where: { reference: "PT-9001" },
    });
    expect(saved.stage).toBe("DOCS_CHECKED");
    expect(saved.stageSince).toBe("2027-01-11"); // TODAY

    const history = await historyFor("PT-9001");
    expect(history).toHaveLength(1);
    expect(history[0].action).toBe("advance");
    expect(history[0].fromStage).toBe("RECEIVED");
    expect(history[0].toStage).toBe("DOCS_CHECKED");
    expect(history[0].actor).toBe("Sam");
    expect(history[0].businessDate).toBe("2027-01-11");
    expect(history[0].at).toBeInstanceOf(Date);
  });

  it("rejects a stale expectedStage and writes no history", async () => {
    const res = await postAction("PT-9001", {
      type: "advance",
      actor: "Sam",
      expectedStage: "DOCS_CHECKED", // the order is actually RECEIVED
    });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain("RECEIVED");

    const saved = await db.order.findUniqueOrThrow({
      where: { reference: "PT-9001" },
    });
    expect(saved.stage).toBe("RECEIVED");
    expect(await historyFor("PT-9001")).toHaveLength(0);
  });

  it("returns 404 for an unknown order", async () => {
    const res = await postAction("PT-9999", {
      type: "advance",
      actor: "Sam",
      expectedStage: "RECEIVED",
    });
    expect(res.status).toBe(404);
    expect(await db.history.count()).toBe(0);
  });

  it("returns 400 for bad input and changes nothing", async () => {
    const missingActor = await postAction("PT-9001", {
      type: "advance",
      expectedStage: "RECEIVED",
    });
    expect(missingActor.status).toBe(400);

    const unknownType = await postAction("PT-9001", {
      type: "teleport",
      actor: "Sam",
      expectedStage: "RECEIVED",
    });
    expect(unknownType.status).toBe(400);

    const unknownStage = await postAction("PT-9001", {
      type: "advance",
      actor: "Sam",
      expectedStage: "DONE",
    });
    expect(unknownStage.status).toBe(400);

    const saved = await db.order.findUniqueOrThrow({
      where: { reference: "PT-9001" },
    });
    expect(saved.stage).toBe("RECEIVED");
    expect(await historyFor("PT-9001")).toHaveLength(0);
  });

  it("returns 400 for a non-JSON body", async () => {
    const request = new NextRequestCtor(
      "http://localhost/api/orders/PT-9001/actions",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "not json{",
      },
    );
    const res = await post(request, {
      params: Promise.resolve({ reference: "PT-9001" }),
    });
    expect(res.status).toBe(400);
  });

  it("returns 409 for a hold with a blank reason and writes no history", async () => {
    const res = await postAction("PT-9001", {
      type: "hold",
      actor: "Sam",
      reason: "   ",
      expectedStage: "RECEIVED",
    });
    expect(res.status).toBe(409);
    const saved = await db.order.findUniqueOrThrow({
      where: { reference: "PT-9001" },
    });
    expect(saved.stage).toBe("RECEIVED");
    expect(await historyFor("PT-9001")).toHaveLength(0);
  });

  it("holds, remembers the stage, then resumes back to it", async () => {
    const holdRes = await postAction("PT-9001", {
      type: "hold",
      actor: "Sam",
      reason: "Waiting for a document",
      expectedStage: "RECEIVED",
    });
    expect(holdRes.status).toBe(200);
    const holdBody = await holdRes.json();
    expect(holdBody.order.stage).toBe("ON_HOLD");
    expect(holdBody.order.heldFrom).toBe("RECEIVED");
    expect(holdBody.order.holdReason).toBe("Waiting for a document");

    const resumeRes = await postAction("PT-9001", {
      type: "resume",
      actor: "Sam",
      expectedStage: "ON_HOLD",
    });
    expect(resumeRes.status).toBe(200);
    const resumeBody = await resumeRes.json();
    expect(resumeBody.order.stage).toBe("RECEIVED");
    expect(resumeBody.order.heldFrom).toBeNull();
    expect(resumeBody.order.holdReason).toBeNull();

    const history = await historyFor("PT-9001");
    expect(history.map((h) => h.action)).toEqual(["hold", "resume"]);
  });

  it("returns 409 when advancing a delivered order", async () => {
    const res = await postAction("PT-9003", {
      type: "advance",
      actor: "Sam",
      expectedStage: "DELIVERED",
    });
    expect(res.status).toBe(409);
    expect(await historyFor("PT-9003")).toHaveLength(0);
  });

  it("finds the order when the reference case differs", async () => {
    const res = await postAction("pt-9001", {
      type: "advance",
      actor: "Sam",
      expectedStage: "RECEIVED",
    });
    expect(res.status).toBe(200);
  });
});
