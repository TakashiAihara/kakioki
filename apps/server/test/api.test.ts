import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { createApp, openDatabase } from "../src/app.ts";

const TOKEN = "test-token-0123456789";
const AUTH = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };
const FIXED_NOW = new Date("2026-01-02T03:04:05.000Z");
const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

let dir: string;
let app: ReturnType<typeof createApp>;

const payload = () => ({
  app: "fuda",
  url: "http://localhost:5173/",
  title: "Fuda",
  imageWidth: 800,
  imageHeight: 600,
  devicePixelRatio: 2,
  viewport: { width: 400, height: 300 },
  marks: [
    {
      type: "pen",
      color: "#ff0000",
      size: 6,
      points: [
        [10, 20],
        [30, 40],
      ],
    },
    { type: "pin", at: [100, 200], text: "this spacing feels off" },
  ],
  image: { mime: "image/png", data: PNG_1PX },
});

const postAnnotation = (body: unknown = payload(), token = TOKEN) =>
  app.request("/api/annotations", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const createOne = async (overrides: Record<string, unknown> = {}) => {
  const res = await postAnnotation({ ...payload(), ...overrides });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string };
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "kakioki-test-"));
  const db: Database = openDatabase(dir);
  app = createApp(db, { token: TOKEN, dataDir: dir, now: () => FIXED_NOW });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

test("health endpoint answers without auth", async () => {
  const res = await app.request("/api/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});

test("annotation endpoints reject missing and wrong tokens", async () => {
  const noAuth = await app.request("/api/annotations");
  expect(noAuth.status).toBe(401);

  const wrong = await app.request("/api/annotations", {
    headers: { authorization: "Bearer wrong-token" },
  });
  expect(wrong.status).toBe(401);

  const badPost = await postAnnotation(payload(), "wrong-token");
  expect(badPost.status).toBe(401);
});

test("creates an annotation and serves back its metadata and image", async () => {
  const res = await postAnnotation();
  expect(res.status).toBe(201);
  const created = (await res.json()) as Record<string, unknown>;

  expect(created.id).toMatch(/^[0-9a-f]{12}$/);
  expect(created.status).toBe("open");
  expect(created.app).toBe("fuda");
  expect((created.marks as unknown[]).length).toBe(2);
  expect(created.createdAt).toBe("2026-01-02T03:04:05.000Z");
  expect(created.resolvedAt).toBeNull();
  expect(created.imageUrl).toBe(`/api/annotations/${created.id}/image`);

  const detail = await app.request(`/api/annotations/${created.id}`, { headers: AUTH });
  expect(detail.status).toBe(200);
  const full = (await detail.json()) as { marks: { type: string }[] };
  expect(full.marks.map((m) => m.type)).toEqual(["pen", "pin"]);

  const image = await app.request(`/api/annotations/${created.id}/image`, { headers: AUTH });
  expect(image.status).toBe(200);
  expect(image.headers.get("content-type")).toBe("image/png");
  const roundTrip = Buffer.from(await image.arrayBuffer()).toString("base64");
  expect(roundTrip).toBe(PNG_1PX);
});

test("rejects a body that is not a PNG", async () => {
  const res = await postAnnotation({
    ...payload(),
    image: { mime: "image/png", data: Buffer.from("definitely not a png").toString("base64") },
  });
  expect(res.status).toBe(400);
  const body = (await res.json()) as { error: string };
  expect(body.error).toContain("not a valid PNG");
});

test("rejects a mark that does not match the schema", async () => {
  const res = await postAnnotation({
    ...payload(),
    marks: [{ type: "pen", color: "#fff", size: 3, points: "not-an-array" }],
  });
  expect(res.status).toBe(400);
});

test("rejects a missing required field", async () => {
  const body = payload() as Record<string, unknown>;
  delete body.app;
  const res = await postAnnotation(body);
  expect(res.status).toBe(400);
});

test("lists open annotations by default and filters by app and status", async () => {
  const fuda = await createOne();
  const kiwame = await createOne({ app: "kiwame", url: "https://kiwame.example.com/" });

  const all = await app.request("/api/annotations?status=all", { headers: AUTH });
  expect(((await all.json()) as unknown[]).length).toBe(2);

  const openOnly = await app.request("/api/annotations", { headers: AUTH });
  const openList = (await openOnly.json()) as { id: string }[];
  expect(openList.map((a) => a.id).sort()).toEqual([fuda.id, kiwame.id].sort());

  const fudaOnly = await app.request("/api/annotations?app=fuda", { headers: AUTH });
  const fudaList = (await fudaOnly.json()) as { id: string; markCount: number }[];
  expect(fudaList.length).toBe(1);
  expect(fudaList[0]?.id).toBe(fuda.id);
  expect(fudaList[0]?.markCount).toBe(2);

  const limited = await app.request("/api/annotations?limit=1", { headers: AUTH });
  expect(((await limited.json()) as unknown[]).length).toBe(1);

  const resolved = await app.request(`/api/annotations/${fuda.id}/status`, {
    method: "POST",
    headers: AUTH,
    body: JSON.stringify({ status: "resolved" }),
  });
  expect(resolved.status).toBe(200);

  const afterResolve = await app.request("/api/annotations", { headers: AUTH });
  const remaining = (await afterResolve.json()) as { id: string }[];
  expect(remaining.map((a) => a.id)).toEqual([kiwame.id]);

  const resolvedList = await app.request("/api/annotations?status=resolved", { headers: AUTH });
  const resolvedItems = (await resolvedList.json()) as { id: string; resolvedAt: string | null }[];
  expect(resolvedItems.length).toBe(1);
  expect(resolvedItems[0]?.id).toBe(fuda.id);
  expect(resolvedItems[0]?.resolvedAt).toBe("2026-01-02T03:04:05.000Z");
});

test("rejects malformed requests", async () => {
  const badJson = await app.request("/api/annotations", {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: "not json",
  });
  expect(badJson.status).toBe(400);

  const badStatusQuery = await app.request("/api/annotations?status=bogus", { headers: AUTH });
  expect(badStatusQuery.status).toBe(400);

  const created = await createOne();
  const badStatusBody = await app.request(`/api/annotations/${created.id}/status`, {
    method: "POST",
    headers: AUTH,
    body: JSON.stringify({ status: "bogus" }),
  });
  expect(badStatusBody.status).toBe(400);
});

test("reopen clears resolvedAt", async () => {
  const created = await createOne();
  await app.request(`/api/annotations/${created.id}/status`, {
    method: "POST",
    headers: AUTH,
    body: JSON.stringify({ status: "resolved" }),
  });
  const res = await app.request(`/api/annotations/${created.id}/status`, {
    method: "POST",
    headers: AUTH,
    body: JSON.stringify({ status: "open" }),
  });
  const body = (await res.json()) as { status: string; resolvedAt: string | null };
  expect(body.status).toBe("open");
  expect(body.resolvedAt).toBeNull();
});

test("returns 404 for unknown ids on every route", async () => {
  const missing = "0123456789ab";
  for (const path of [`/api/annotations/${missing}`, `/api/annotations/${missing}/image`]) {
    const res = await app.request(path, { headers: AUTH });
    expect(res.status).toBe(404);
  }
  const statusRes = await app.request(`/api/annotations/${missing}/status`, {
    method: "POST",
    headers: AUTH,
    body: JSON.stringify({ status: "resolved" }),
  });
  expect(statusRes.status).toBe(404);
  const del = await app.request(`/api/annotations/${missing}`, { method: "DELETE", headers: AUTH });
  expect(del.status).toBe(404);
});

test("delete removes the annotation", async () => {
  const created = await createOne();
  const del = await app.request(`/api/annotations/${created.id}`, {
    method: "DELETE",
    headers: AUTH,
  });
  expect(del.status).toBe(204);
  const after = await app.request(`/api/annotations/${created.id}`, { headers: AUTH });
  expect(after.status).toBe(404);
  expect(existsSync(join(dir, "images", `${created.id}.png`))).toBe(false);
});

test("apps endpoint counts open and resolved per app", async () => {
  const a = await createOne();
  await createOne({ app: "kiwame" });
  await app.request(`/api/annotations/${a.id}/status`, {
    method: "POST",
    headers: AUTH,
    body: JSON.stringify({ status: "resolved" }),
  });
  const res = await app.request("/api/apps", { headers: AUTH });
  expect(res.status).toBe(200);
  const apps = (await res.json()) as { app: string; open: number; resolved: number }[];
  expect(apps).toEqual([
    { app: "fuda", open: 0, resolved: 1 },
    { app: "kiwame", open: 1, resolved: 0 },
  ]);
});
