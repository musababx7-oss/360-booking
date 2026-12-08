// Creates the database named in DATABASE_URL if it does not exist yet.
import "dotenv/config";
import { Client } from "pg";

const url = new URL(process.env.DATABASE_URL!);
const name = decodeURIComponent(url.pathname.slice(1));
if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Unexpected database name: ${name}`);
url.pathname = "/postgres";

const client = new Client({ connectionString: url.toString() });
await client.connect();
const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
if (rowCount) {
  console.log(`Database "${name}" already exists.`);
} else {
  await client.query(`CREATE DATABASE "${name}"`);
  console.log(`Database "${name}" created.`);
}
await client.end();
