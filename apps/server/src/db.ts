import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Database } from "bun:sqlite";
import type { AnnotationStatus, Mark, Viewport } from "@kakioki/shared";

export type AnnotationRecord = {
  id: string;
  app: string;
  url: string;
  title: string;
  status: AnnotationStatus;
  imageWidth: number;
  imageHeight: number;
  devicePixelRatio: number;
  viewport: Viewport;
  marks: Mark[];
  createdAt: string;
  resolvedAt: string | null;
};

export type AnnotationListFilter = {
  app?: string;
  status?: AnnotationStatus | "all";
  limit: number;
  offset: number;
};

type Row = {
  id: string;
  app: string;
  url: string;
  title: string;
  status: string;
  image_width: number;
  image_height: number;
  device_pixel_ratio: number;
  viewport_width: number;
  viewport_height: number;
  marks_json: string;
  created_at: string;
  resolved_at: string | null;
};

const toRecord = (row: Row): AnnotationRecord => ({
  id: row.id,
  app: row.app,
  url: row.url,
  title: row.title,
  status: row.status as AnnotationStatus,
  imageWidth: row.image_width,
  imageHeight: row.image_height,
  devicePixelRatio: row.device_pixel_ratio,
  viewport: { width: row.viewport_width, height: row.viewport_height },
  marks: JSON.parse(row.marks_json) as Mark[],
  createdAt: row.created_at,
  resolvedAt: row.resolved_at,
});

export function openDb(path: string): Database {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS annotations (
      id TEXT PRIMARY KEY,
      app TEXT NOT NULL,
      url TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
      image_path TEXT NOT NULL,
      image_width INTEGER NOT NULL,
      image_height INTEGER NOT NULL,
      device_pixel_ratio REAL NOT NULL,
      viewport_width REAL NOT NULL,
      viewport_height REAL NOT NULL,
      marks_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_annotations_app_status
      ON annotations (app, status, created_at);
  `);
  return db;
}

export function insertAnnotation(db: Database, record: AnnotationRecord, imagePath: string): void {
  db.prepare(
    `INSERT INTO annotations (
      id, app, url, title, status, image_path,
      image_width, image_height, device_pixel_ratio,
      viewport_width, viewport_height, marks_json,
      created_at, resolved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    record.id,
    record.app,
    record.url,
    record.title,
    record.status,
    imagePath,
    record.imageWidth,
    record.imageHeight,
    record.devicePixelRatio,
    record.viewport.width,
    record.viewport.height,
    JSON.stringify(record.marks),
    record.createdAt,
    record.resolvedAt,
  );
}

export function listAnnotations(db: Database, filter: AnnotationListFilter): AnnotationRecord[] {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (filter.app !== undefined) {
    where.push("app = ?");
    params.push(filter.app);
  }
  if (filter.status !== undefined && filter.status !== "all") {
    where.push("status = ?");
    params.push(filter.status);
  }
  const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const rows = db
    .prepare(
      `SELECT id, app, url, title, status, image_width, image_height,
              device_pixel_ratio, viewport_width, viewport_height,
              marks_json, created_at, resolved_at
       FROM annotations ${clause}
       ORDER BY created_at DESC, rowid DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, filter.limit, filter.offset) as Row[];
  return rows.map(toRecord);
}

export function countAnnotations(db: Database): { app: string; open: number; resolved: number }[] {
  const rows = db
    .prepare(
      `SELECT app,
              SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open,
              SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) AS resolved
       FROM annotations GROUP BY app ORDER BY app`,
    )
    .all() as { app: string; open: number; resolved: number }[];
  return rows;
}

export function getAnnotation(
  db: Database,
  id: string,
): { record: AnnotationRecord; imagePath: string } | null {
  const row = db
    .prepare(
      `SELECT id, app, url, title, status, image_path, image_width, image_height,
              device_pixel_ratio, viewport_width, viewport_height,
              marks_json, created_at, resolved_at
       FROM annotations WHERE id = ?`,
    )
    .get(id) as (Row & { image_path: string }) | null;
  if (row === null) return null;
  return { record: toRecord(row), imagePath: row.image_path };
}

export function updateStatus(
  db: Database,
  id: string,
  status: AnnotationStatus,
  resolvedAt: string | null,
): boolean {
  const result = db
    .prepare(`UPDATE annotations SET status = ?, resolved_at = ? WHERE id = ?`)
    .run(status, resolvedAt, id);
  return result.changes > 0;
}

export function deleteAnnotation(db: Database, id: string): { imagePath: string } | null {
  const row = db.prepare(`SELECT image_path FROM annotations WHERE id = ?`).get(id) as {
    image_path: string;
  } | null;
  if (row === null) return null;
  db.prepare(`DELETE FROM annotations WHERE id = ?`).run(id);
  return { imagePath: row.image_path };
}
