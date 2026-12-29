import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getOrder,
  listHistory,
  listOrders,
  STATUS_LABELS,
  warningsFor,
} from "@/lib/orders";
import { dueDate, getStatus } from "@/lib/rules";
import OrderActions from "./OrderActions";

// Stages and history change when staff act — always read fresh data.
export const dynamic = "force-dynamic";

export default async function OrderDetailPage({
  params,
}: {
  params: Promise<{ reference: string }>;
}) {
  const { reference } = await params;
  const order = await getOrder(reference);
  if (order === null) {
    notFound();
  }

  // listOrders is only needed for the duplicate check inside warningsFor;
  // at this scale one extra small query is fine and keeps the code plain.
  const [allOrders, history] = await Promise.all([
    listOrders(),
    listHistory(order.reference),
  ]);
  const due = dueDate(order);
  const status = getStatus(order);
  const warnings = warningsFor(order, allOrders);

  return (
    <main>
      <p>
        <Link href="/">← All orders</Link>
      </p>
      <h1>{order.reference}</h1>
      <p className={`status-${status}`}>{STATUS_LABELS[status]}</p>

      {warnings.length > 0 && (
        <ul className="warning">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}

      <table>
        <tbody>
          <tr>
            <th>Customer</th>
            <td>{order.customerName}</td>
          </tr>
          <tr>
            <th>Email</th>
            <td>{order.email}</td>
          </tr>
          <tr>
            <th>Service</th>
            <td>{order.service}</td>
          </tr>
          <tr>
            <th>Received on</th>
            <td>{order.receivedOn}</td>
          </tr>
          <tr>
            <th>Stage</th>
            <td>{order.stage}</td>
          </tr>
          <tr>
            <th>In stage since</th>
            <td>{order.stageSince}</td>
          </tr>
          <tr>
            <th>Due date</th>
            <td>{due}</td>
          </tr>
          <tr>
            <th>Needed by</th>
            <td>{order.neededBy ?? "—"}</td>
          </tr>
          {order.stage === "ON_HOLD" && (
            <>
              <tr>
                <th>Held from</th>
                <td>{order.heldFrom ?? "—"}</td>
              </tr>
              <tr>
                <th>Hold reason</th>
                <td>{order.holdReason ?? "(missing reason)"}</td>
              </tr>
            </>
          )}
        </tbody>
      </table>

      <h2>Actions</h2>
      <OrderActions order={order} />

      <h2>History</h2>
      {history.length === 0 ? (
        <p>No history yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>When (UTC)</th>
              <th>Business date</th>
              <th>Action</th>
              <th>From</th>
              <th>To</th>
              <th>Reason</th>
              <th>Actor</th>
            </tr>
          </thead>
          <tbody>
            {history.map((entry) => (
              <tr key={entry.id}>
                <td>{entry.at.toISOString().slice(0, 19).replace("T", " ")}</td>
                <td>{entry.businessDate}</td>
                <td>{entry.action}</td>
                <td>{entry.fromStage}</td>
                <td>{entry.toStage}</td>
                <td>{entry.reason ?? "—"}</td>
                <td>{entry.actor}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
