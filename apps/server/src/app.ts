import { createHash, timingSafeEqual } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  AnnotationCreateSchema,
  AnnotationListItemSchema,
  AnnotationSchema,
  HealthSchema,
  StatusUpdateSchema,
} from "@kakioki/shared";
import type { Annotation, AnnotationListItem, AnnotationStatus } from "@kakioki/shared";
import type { Database } from "bun:sqlite";
import {
  countAnnotations,
  deleteAnnotation,
  getAnnotation,
  insertAnnotation,
  listAnnotations,
  openDb,
  updateStatus,
} from "./db.ts";
import type { AnnotationRecord } from "./db.ts";

const MAX_IMAGE_BASE64_LENGTH = 48_000_000;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const StatusQuerySchema = z.enum(["open", "resolved", "all"]);

const digest = (value: string) => createHash("sha256").update(value).digest();

const toListItem = (record: AnnotationRecord): AnnotationListItem => ({
  id: record.id,
  app: record.app,
  url: record.url,
  title: record.title,
  status: record.status,
  imageWidth: record.imageWidth,
  imageHeight: record.imageHeight,
  devicePixelRatio: record.devicePixelRatio,
  viewport: record.viewport,
  imageUrl: `/api/annotations/${record.id}/image`,
  markCount: record.marks.length,
  createdAt: record.createdAt,
  resolvedAt: record.resolvedAt,
});

const toAnnotation = (record: AnnotationRecord): Annotation => {
  const { markCount: _markCount, ...base } = toListItem(record);
  return { ...base, marks: record.marks };
};

const newId = () => crypto.randomUUID().replaceAll("-", "").slice(0, 12);

export type AppOptions = {
  token: string;
  dataDir: string;
  now?: () => Date;
};

export function createApp(db: Database, options: AppOptions): Hono {
  const now = options.now ?? (() => new Date());
  const imagesDir = join(options.dataDir, "images");
  const expectedDigest = digest(`Bearer ${options.token}`);

  const app = new Hono();

  app.get("/api/health", (c) => c.json(HealthSchema.parse({ ok: true })));

  app.use("/api/*", async (c, next) => {
    const header = c.req.header("authorization");
    if (header === undefined || !timingSafeEqual(digest(header), expectedDigest)) {
      return c.json({ error: "unauthorized" }, 401);
    }
    return next();
  });

  app.post(
    "/api/annotations",
    bodyLimit({
      maxSize: MAX_IMAGE_BASE64_LENGTH + 1024 * 1024,
      onError: (c) => c.json({ error: "payload too large" }, 413),
    }),
    async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: "invalid JSON body" }, 400);
      }
      const parsed = AnnotationCreateSchema.safeParse(body);
      if (!parsed.success) {
        return c.json({ error: "invalid annotation", issues: parsed.error.issues }, 400);
      }
      const input = parsed.data;
      if (input.image.data.length > MAX_IMAGE_BASE64_LENGTH) {
        return c.json({ error: "image too large" }, 413);
      }

      const bytes = Buffer.from(input.image.data, "base64");
      if (bytes.length === 0 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
        return c.json({ error: "image is not a valid PNG" }, 400);
      }

      const record: AnnotationRecord = {
        id: newId(),
        app: input.app,
        url: input.url,
        title: input.title,
        status: "open",
        imageWidth: input.imageWidth,
        imageHeight: input.imageHeight,
        devicePixelRatio: input.devicePixelRatio,
        viewport: input.viewport,
        marks: input.marks,
        createdAt: now().toISOString(),
        resolvedAt: null,
      };

      try {
        await mkdir(imagesDir, { recursive: true });
        await Bun.write(join(imagesDir, `${record.id}.png`), bytes);
        insertAnnotation(db, record, join(imagesDir, `${record.id}.png`));
      } catch (error) {
        return c.json({ error: `failed to store annotation: ${String(error)}` }, 500);
      }
      return c.json(AnnotationSchema.parse(toAnnotation(record)), 201);
    },
  );

  app.get("/api/annotations", (c) => {
    const statusParsed = StatusQuerySchema.safeParse(c.req.query("status") ?? "open");
    if (!statusParsed.success) {
      return c.json({ error: "status must be open, resolved, or all" }, 400);
    }
    const status: AnnotationStatus | "all" = statusParsed.data;

    const limitRaw = Number(c.req.query("limit") ?? DEFAULT_LIMIT);
    const offsetRaw = Number(c.req.query("offset") ?? 0);
    const limit =
      Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, MAX_LIMIT) : DEFAULT_LIMIT;
    const offset = Number.isInteger(offsetRaw) && offsetRaw >= 0 ? offsetRaw : 0;

    const appFilter = c.req.query("app");
    const records = listAnnotations(db, {
      ...(appFilter !== undefined ? { app: appFilter } : {}),
      status,
      limit,
      offset,
    });
    return c.json(records.map((record) => AnnotationListItemSchema.parse(toListItem(record))));
  });

  app.get("/api/annotations/:id", (c) => {
    const found = getAnnotation(db, c.req.param("id"));
    if (found === null) return c.json({ error: "not found" }, 404);
    return c.json(AnnotationSchema.parse(toAnnotation(found.record)));
  });

  app.get("/api/annotations/:id/image", async (c) => {
    const found = getAnnotation(db, c.req.param("id"));
    if (found === null) return c.json({ error: "not found" }, 404);
    const file = Bun.file(found.imagePath);
    if (!(await file.exists())) return c.json({ error: "image missing" }, 404);
    return new Response(file, {
      headers: {
        "content-type": "image/png",
        "cache-control": "private, max-age=31536000, immutable",
      },
    });
  });

  app.post("/api/annotations/:id/status", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid JSON body" }, 400);
    }
    const parsed = StatusUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "invalid status update", issues: parsed.error.issues }, 400);
    }
    const resolvedAt = parsed.data.status === "resolved" ? now().toISOString() : null;
    if (!updateStatus(db, c.req.param("id"), parsed.data.status, resolvedAt)) {
      return c.json({ error: "not found" }, 404);
    }
    const found = getAnnotation(db, c.req.param("id"));
    if (found === null) return c.json({ error: "not found" }, 404);
    return c.json(AnnotationSchema.parse(toAnnotation(found.record)));
  });

  app.delete("/api/annotations/:id", async (c) => {
    const deleted = deleteAnnotation(db, c.req.param("id"));
    if (deleted === null) return c.json({ error: "not found" }, 404);
    await Bun.file(deleted.imagePath)
      .delete()
      .catch(() => {});
    return c.body(null, 204);
  });

  app.get("/api/apps", (c) => c.json(countAnnotations(db)));

  return app;
}

export function openDatabase(dataDir: string): Database {
  return openDb(join(dataDir, "kakioki.db"));
}
