import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApp, openDatabase } from "./app.ts";

const token = process.env["KAKIOKI_TOKEN"];
if (token === undefined || token.length === 0) {
  console.error("KAKIOKI_TOKEN is required");
  process.exit(1);
}

const port = Number(process.env["PORT"] ?? 3000);
const dataDir = process.env["KAKIOKI_DATA_DIR"] ?? "./data";
mkdirSync(join(dataDir, "images"), { recursive: true });

const db = openDatabase(dataDir);
const app = createApp(db, { token, dataDir });

Bun.serve({
  port,
  hostname: "0.0.0.0",
  fetch: app.fetch,
});

console.log(`kakioki server listening on :${port} (data: ${dataDir})`);
