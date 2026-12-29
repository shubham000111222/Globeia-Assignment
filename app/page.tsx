import Link from "next/link";
import { listOrders, STATUS_LABELS, warningsFor } from "@/lib/orders";
import { dueDate, getStatus } from "@/lib/rules";
import { STAGES, type OrderStatus, type Stage } from "@/lib/types";

// Always read fresh data: stages change when staff act, so never serve a
// build-time snapshot of this page.
export const dynamic = "force-dynamic";

const STATUS_OPTIONS: { value: OrderStatus | ""; label: string }[] = [
  { value: "", label: "All statuses" },
  { value: "late", label: "Late" },
  { value: "at-risk", label: "At risk" },
  { value: "on-track", label: "On track" },
  { value: "delivered", label: "Delivered" },
];

function isStageValue(value: string): value is Stage {
  return (STAGES as readonly string[]).includes(value);
}

function isStatusValue(value: string): value is OrderStatus {
  return (STATUS_OPTIONS as { value: string }[]).some((o) => o.value === value && value !== "");
}

// Filters come from the URL (?stage=RECEIVED&status=late) so a filtered
// view can be bookmarked or shared. Unknown values are ignored (no filter).
export default async function OrderListPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const stageParam = typeof params.stage === "string" ? params.stage : "";
  const statusParam = typeof params.status === "string" ? params.status : "";
  const stageFilter = isStageValue(stageParam) ? stageParam : null;
  const statusFilter = isStatusValue(statusParam) ? statusParam : null;

  const allOrders = await listOrders();
  const rows = allOrders
    .map((order) => ({
      order,
      due: dueDate(order),
      status: getStatus(order),
      warnings: warningsFor(order, allOrders),
    }))
    .filter((row) => stageFilter === null || row.order.stage === stageFilter)
    .filter((row) => statusFilter === null || row.status === statusFilter);

  return (
    <main>
      <h1>Orders</h1>

      <form method="get" className="filters">
        <label>
          Stage
          <select name="stage" defaultValue={stageFilter ?? ""}>
            <option value="">All stages</option>
            {STAGES.map((stage) => (
              <option key={stage} value={stage}>
                {stage}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select name="status" defaultValue={statusFilter ?? ""}>
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value || "all"} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">Filter</button>
        <Link href="/">Clear</Link>
      </form>

      <p>
        Showing {rows.length} of {allOrders.length} orders
      </p>

      <table>
        <thead>
          <tr>
            <th>Reference</th>
            <th>Customer</th>
            <th>Service</th>
            <th>Stage</th>
            <th>Due date</th>
            <th>Needed by</th>
            <th>Status</th>
            <th>Warnings</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.order.reference}>
              <td>
                <Link href={`/orders/${row.order.reference}`}>
                  {row.order.reference}
                </Link>
              </td>
              <td>{row.order.customerName}</td>
              <td>{row.order.service}</td>
              <td>{row.order.stage}</td>
              <td>{row.due}</td>
              <td>{row.order.neededBy ?? "—"}</td>
              <td className={`status-${row.status}`}>
                {STATUS_LABELS[row.status]}
              </td>
              <td className="warning">
                {row.warnings.length > 0 ? row.warnings.join("; ") : "—"}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={8}>No orders match these filters.</td>
            </tr>
          )}
        </tbody>
      </table>
    </main>
  );
}
