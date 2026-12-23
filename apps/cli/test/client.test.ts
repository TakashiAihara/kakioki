import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { createApp, openDatabase } from "@kakioki/server/src/app.ts";
import { createClient } from "../src/api.ts";
import { ApiError } from "../src/api.ts";

const TOKEN = "cli-test-token-0001";
const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

let dir: string;
let db: Database;
let baseUrl: string;
let server: ReturnType<typeof Bun.serve>;

const payload = (app: string, url: string) => ({
  app,
  url,
  title: `title for ${app}`,
  imageWidth: 800,
  imageHeight: 600,
  devicePixelRatio: 2,
  viewport: { width: 400, height: 300 },
  marks: [{ type: "pin", at: [50, 60], text: "check this" }],
  image: { mime: "image/png", data: PNG_1PX },
});

const postRaw = (body: unknown) =>
  fetch(`${baseUrl}/api/annotations`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const createAnnotation = async (app: string, url: string) => {
  const res = await postRaw(payload(app, url));
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string };
};

const client = () => createClient({ url: baseUrl, token: TOKEN });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "kakioki-cli-test-"));
  db = openDatabase(dir);
  const app = createApp(db, { token: TOKEN, dataDir: dir });
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: app.fetch });
  baseUrl = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server.stop();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test("client lists annotations with default open filter and app filter", async () => {
  const fuda = await createAnnotation("fuda", "http://localhost:5173/");
  const kiwame = await createAnnotation("kiwame", "https://kiwame.example.com/");

  const c = client();
  const all = await c.list({ status: "all" });
  expect(all.length).toBe(2);

  const open = await c.list();
  expect(open.map((a) => a.id).sort()).toEqual([fuda.id, kiwame.id].sort());

  const onlyKiwame = await c.list({ app: "kiwame" });
  expect(onlyKiwame.length).toBe(1);
  expect(onlyKiwame[0]?.app).toBe("kiwame");
});

test("client get returns marks and image round-trips the posted PNG", async () => {
  const created = await createAnnotation("fuda", "http://localhost:5173/detail");
  const c = client();

  const detail = await c.get(created.id);
  expect(detail.marks.length).toBe(1);
  expect(detail.marks[0]?.type).toBe("pin");
  expect(detail.imageUrl).toBe(`/api/annotations/${created.id}/image`);

  const bytes = await c.image(created.id);
  expect(Buffer.from(bytes).toString("base64")).toBe(PNG_1PX);
});

test("client setStatus resolves and reopens", async () => {
  const created = await createAnnotation("eda", "http://localhost:3000/");
  const c = client();

  const resolved = await c.setStatus(created.id, "resolved");
  expect(resolved.status).toBe("resolved");
  expect(resolved.resolvedAt).not.toBeNull();

  const resolvedList = await c.list({ status: "resolved" });
  expect(resolvedList.map((a) => a.id)).toContain(created.id);

  const reopened = await c.setStatus(created.id, "open");
  expect(reopened.status).toBe("open");
  expect(reopened.resolvedAt).toBeNull();
});

test("client remove deletes and get then reports 404", async () => {
  const created = await createAnnotation("taba", "http://localhost:8080/");
  const c = client();

  await c.remove(created.id);
  const error = await c.get(created.id).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(404);
});

test("client apps counts open and resolved per app", async () => {
  const c = client();
  const apps = await c.apps();
  expect(apps).toEqual([
    { app: "eda", open: 1, resolved: 0 },
    { app: "fuda", open: 2, resolved: 0 },
    { app: "kiwame", open: 1, resolved: 0 },
  ]);
});

const runCli = async (args: string[], cwd: string) => {
  const proc = Bun.spawn([process.execPath, "src/cli.ts", ...args], {
    cwd,
    env: {
      PATH: process.env.PATH ?? "",
      HOME: dir,
      KAKIOKI_URL: baseUrl,
      KAKIOKI_TOKEN: TOKEN,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exitCode };
};

const cliDir = join(import.meta.dir, "..");

test("kakioki apps --json prints the app counts as JSON", async () => {
  const { stdout, stderr, exitCode } = await runCli(["apps", "--json"], cliDir);
  expect(stderr).toBe("");
  expect(exitCode).toBe(0);
  const apps = JSON.parse(stdout) as { app: string; open: number; resolved: number }[];
  expect(apps.find((a) => a.app === "fuda")?.open).toBe(2);
});

test("kakioki list prints a table by default", async () => {
  const { stdout, exitCode } = await runCli(["list", "--status", "all"], cliDir);
  expect(exitCode).toBe(0);
  expect(stdout).toContain("ID");
  expect(stdout).toContain("eda");
});

test("kakioki resolve flips the status seen by list", async () => {
  const created = await createAnnotation("resolve-me", "http://localhost:9999/");
  const resolved = await runCli(["resolve", created.id], cliDir);
  expect(resolved.exitCode).toBe(0);

  const { stdout } = await runCli(["list", "--status", "resolved", "--json"], cliDir);
  const items = JSON.parse(stdout) as { id: string; status: string }[];
  expect(items.find((a) => a.id === created.id)?.status).toBe("resolved");

  const { stdout: openOut } = await runCli(["list", "--json"], cliDir);
  const openItems = JSON.parse(openOut) as { id: string }[];
  expect(openItems.map((a) => a.id)).not.toContain(created.id);
});

test("kakioki show prints every mark kind", async () => {
  const body = {
    app: "fuda",
    url: "http://localhost:5173/marks",
    title: "",
    imageWidth: 800,
    imageHeight: 600,
    devicePixelRatio: 1,
    viewport: { width: 800, height: 600 },
    marks: [
      {
        type: "pen",
        color: "#ff0000",
        size: 3,
        points: [
          [0, 0],
          [5, 5],
        ],
      },
      { type: "rect", color: "#00ff00", size: 2, rect: { x: 1, y: 2, w: 10, h: 20 } },
      { type: "arrow", color: "#0000ff", size: 2, from: [0, 0], to: [9, 9] },
      { type: "text", color: "#123456", size: 14, at: [3, 4], text: "hello" },
      { type: "pin", at: [8, 8], text: "check this" },
    ],
    image: { mime: "image/png", data: PNG_1PX },
  };
  const res = await postRaw(body);
  expect(res.status).toBe(201);
  const created = (await res.json()) as { id: string };

  const { stdout, exitCode } = await runCli(
    ["show", created.id, "--out", join(dir, "marks-out")],
    cliDir,
  );
  expect(exitCode).toBe(0);
  expect(stdout).toContain("pen #ff0000 x2pts");
  expect(stdout).toContain("rect #00ff00 10x20");
  expect(stdout).toContain("arrow #0000ff");
  expect(stdout).toContain('text "hello"');
  expect(stdout).toContain('pin "check this"');
});

test("kakioki show --json downloads the image and prints its path", async () => {
  const created = await createAnnotation("fuda", "http://localhost:5173/show");
  const outDir = join(dir, "cli-out");
  const { stdout, exitCode } = await runCli(
    ["show", created.id, "--json", "--out", outDir],
    cliDir,
  );
  expect(exitCode).toBe(0);
  const shown = JSON.parse(stdout) as { id: string; imagePath: string; marks: unknown[] };
  expect(shown.id).toBe(created.id);
  expect(shown.marks.length).toBe(1);
  expect(existsSync(shown.imagePath)).toBe(true);
  expect(shown.imagePath).toBe(join(outDir, `${created.id}.png`));
});
