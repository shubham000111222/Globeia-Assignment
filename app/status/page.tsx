import {
  findCustomerStatus,
  STATUS_NOT_FOUND_MESSAGE,
} from "@/lib/customer-status";

// Always query on demand: the form submits as a GET to this same page, so
// the lookup runs per request and the result is never cached.
export const dynamic = "force-dynamic";

// "2027-01-15" -> "15 January 2027" (UTC, so the day never shifts).
function formatDateLong(isoDate: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

// Customer order-status lookup. Submitting the form reloads this page with
// ?reference=...&email=...; the shared findCustomerStatus() decides the
// answer, and a miss always shows the same generic message.
export default async function CustomerStatusPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const reference = typeof params.reference === "string" ? params.reference : "";
  const email = typeof params.email === "string" ? params.email : "";
  const submitted =
    typeof params.reference === "string" || typeof params.email === "string";

  const view = submitted ? await findCustomerStatus(reference, email) : null;

  return (
    <main>
      <h1>Check your order status</h1>
      <p>
        Enter the reference from your emails and the email address you
        ordered with.
      </p>

      <form method="get" className="status-form">
        <label>
          Reference
          <input
            name="reference"
            defaultValue={reference}
            placeholder="e.g. PT-1006"
            required
          />
        </label>
        <label>
          Email
          <input
            name="email"
            type="email"
            defaultValue={email}
            placeholder="you@example.com"
            required
          />
        </label>
        <button type="submit">Check status</button>
      </form>

      {submitted && view === null && (
        <p className="error">{STATUS_NOT_FOUND_MESSAGE}</p>
      )}

      {view !== null && (
        <div className="customer-status">
          <p>
            <strong>Reference:</strong> {view.reference}
          </p>
          <p>
            <strong>Service:</strong> {view.service}
          </p>
          <p>
            <strong>Status:</strong> {view.stage}
          </p>
          {view.expectedDate !== null && (
            <p>
              <strong>Expected by:</strong> {formatDateLong(view.expectedDate)}
            </p>
          )}
          {view.message !== null && <p>{view.message}</p>}
        </div>
      )}
    </main>
  );
}
