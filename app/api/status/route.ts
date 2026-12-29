import { NextResponse, type NextRequest } from "next/server";
import {
  findCustomerStatus,
  STATUS_NOT_FOUND_MESSAGE,
} from "@/lib/customer-status";

// GET /api/status?reference=PT-1006&email=tom@example.com
//
// 200 — the customer-safe view (see lib/customer-status.ts for the fields)
// 404 — no match. The same body for a wrong reference, a wrong email, or a
//       missing parameter, so replies never reveal which part was wrong.

export async function GET(request: NextRequest) {
  const reference = request.nextUrl.searchParams.get("reference") ?? "";
  const email = request.nextUrl.searchParams.get("email") ?? "";

  try {
    const view = await findCustomerStatus(reference, email);
    if (view === null) {
      return NextResponse.json(
        { error: STATUS_NOT_FOUND_MESSAGE },
        { status: 404 },
      );
    }
    return NextResponse.json(view);
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: "Something went wrong." },
      { status: 500 },
    );
  }
}
