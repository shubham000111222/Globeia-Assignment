// Production start (`npm start`, also the Render start command).
//
//   1. Make sure the SQLite tables exist and match the schema
//      (`prisma db push` without --force-reset never deletes data).
//   2. Seed the sample orders IF the database is empty
//      (prisma/seed.ts checks the count first, so restarts and redeploys
//      with an existing database are left untouched).
//   3. Serve the production build with `next start`, which listens on
//      the PORT environment variable when one is provided (Render sets
//      it; locally it defaults to 3000).
//
// Step 1 is allowed to fail (e.g. Prisma CLI unavailable) because step 2
// is the real gate: seeding queries the tables and throws if they are
// missing, so the app never starts against a broken database silently.
import { execFileSync, spawn } from "node:child_process";

function run(command, args, { allowFailure = false } = {}) {
  try {
    execFileSync(command, args, { stdio: "inherit" });
  } catch (error) {
    if (!allowFailure) {
      throw error;
    }
    console.warn(
      `[start] "${command} ${args.join(" ")}" failed; continuing — ` +
        "the seed step below will fail loudly if the tables are missing.",
    );
  }
}

run("prisma", ["db", "push", "--skip-generate"], { allowFailure: true });
run("tsx", ["prisma/seed.ts"]);

const child = spawn("npx", ["next", "start"], { stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 0);
  }
});
