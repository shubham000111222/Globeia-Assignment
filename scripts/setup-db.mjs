// Runs on `npm install` (postinstall) so a fresh clone is ready to go:
//   1. generate the Prisma client
//   2. create the SQLite tables
//   3. seed the sample orders, but only if the database is empty
import { execSync } from "node:child_process";

const steps = ["prisma generate", "prisma db push --skip-generate", "tsx prisma/seed.ts"];

for (const step of steps) {
  console.log(`\n> ${step}`);
  execSync(step, { stdio: "inherit" });
}
