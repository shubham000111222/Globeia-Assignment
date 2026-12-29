import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { applyOrderAction } from "@/lib/orders";
import { ACTIONS, STAGES } from "@/lib/types";

// POST /api/orders/[reference]/actions
// Body: { type: "advance" | "hold" | "resume", actor, reason?, expectedStage }
//
// 400 — the body is not valid input (bad JSON, unknown type/stage, no actor)
// 404 — no order with that reference
// 409 — the move breaks a rule, or expectedStage is stale
//
// Zod checks the shape here; lib/rules.ts (via lib/orders.ts) enforces the
// business rules. The client only hides buttons it thinks are invalid —
// this route is the actual guard.

const actionSchema = z
  .object({
    type: z.enum(ACTIONS, { message: "type must be advance, hold or resume" }),
    actor: z.string().trim().min(1, "actor is required"),
    reason: z.string().trim().optional(),
    expectedStage: z.enum(STAGES, { message: "expectedStage must be a stage" }),
  })
  .strict(); // reject unexpected fields rather than silently ignoring them

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ reference: string }> },
) {
  const { reference } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid input.",
        details: parsed.error.issues.map((issue) => issue.message),
      },
      { status: 400 },
    );
  }

  try {
    const result = await applyOrderAction(reference, parsed.data);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({
      ok: true,
      fromStage: result.fromStage,
      toStage: result.toStage,
      order: result.order,
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: "Something went wrong." },
      { status: 500 },
    );
  }
}
