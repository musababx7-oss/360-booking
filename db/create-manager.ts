// pnpm db:manager: reads MANAGER_EMAIL, MANAGER_NAME and MANAGER_PASSWORD from the environment (or .env), never from arguments,
// so the password stays out of shell history and process lists.
import { db, pool } from "./client";
import { createManager } from "./manager";

async function main() {
  const { MANAGER_EMAIL, MANAGER_NAME, MANAGER_PASSWORD } = process.env;
  if (!MANAGER_EMAIL || !MANAGER_PASSWORD) throw new Error("Set MANAGER_EMAIL and MANAGER_PASSWORD (12+ characters) first.");
  const r = await createManager(db, { email: MANAGER_EMAIL, name: MANAGER_NAME || "Manager", password: MANAGER_PASSWORD });
  console.log(`${r.created ? "Created" : "Updated the password of"} the manager ${r.email}.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
