import Link from "next/link";
import { TODAY } from "@/lib/config";
import { listOrders } from "@/lib/orders";
import { getTopOrders, PAST_RESERVE, TOP_LIMIT } from "@/lib/priority";

// Always computed from the current stages — never a cached snapshot.
export const dynamic = "force-dynamic";

// Part 2 page: the orders to work on today, in display order (see
// lib/priority.ts for how the list is chosen and ordered).
export default async function TodayPage() {
  const orders = await listOrders();
  const openCount = orders.filter((o) => o.stage !== "DELIVERED").length;
  const picks = getTopOrders(orders);

  return (
    <main>
      <h1>Today&apos;s top {TOP_LIMIT}</h1>
      <p>
        {picks.length} orders to work on first, chosen from {openCount} open
        orders. The deadline is the earlier of the due date and the
        customer&apos;s needed-by date, and days left counts working days
        from today ({TODAY}). Up to {PAST_RESERVE} past-due orders are always
        included so late orders are not starved.
      </p>

      {picks.length === 0 ? (
        <p>No open orders.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Reference</th>
              <th>Customer</th>
              <th>Stage</th>
              <th>Due date</th>
              <th>Needed by</th>
              <th>Deadline</th>
              <th>Days left</th>
              <th>Reason — next action</th>
            </tr>
          </thead>
          <tbody>
            {picks.map((pick, index) => (
              <tr key={pick.order.reference}>
                <td>{index + 1}</td>
                <td>
                  <Link href={`/orders/${pick.order.reference}`}>
                    {pick.order.reference}
                  </Link>
                </td>
                <td>{pick.order.customerName}</td>
                <td>{pick.order.stage}</td>
                <td>{pick.due}</td>
                <td>{pick.order.neededBy ?? "—"}</td>
                <td>{pick.deadline}</td>
                <td>{pick.daysLeft}</td>
                <td>
                  {pick.reason}: {pick.nextAction}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
