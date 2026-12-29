import { db } from "../lib/db";
import { normalizeEmail, normalizeReference } from "../lib/orders";
import orders from "../data/orders.json";

// Emails are stored trimmed and lowercased, references trimmed and
// uppercased (helpers live in lib/orders.ts so seed and lookups agree).

async function main() {
  const count = await db.order.count();
  if (count > 0) {
    console.log(`Database already has ${count} orders — skipping seed.`);
    return;
  }

  for (const row of orders) {
    await db.order.create({
      data: {
        reference: normalizeReference(row.reference),
        customerName: row.customerName.trim(),
        email: normalizeEmail(row.email),
        service: row.service,
        receivedOn: row.receivedOn,
        stage: row.stage,
        stageSince: row.stageSince,
        neededBy: row.neededBy,
        heldFrom: row.heldFrom,
        holdReason: row.holdReason,
      },
    });
  }

  console.log(`Seeded ${orders.length} orders.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
