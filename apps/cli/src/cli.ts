#!/usr/bin/env bun
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import type { Annotation, AnnotationListItem, AppCount } from "@kakioki/shared";
import { createClient } from "./api.ts";
import type { Client } from "./api.ts";
import { loadConfig } from "./config.ts";

const pad = (value: string, width: number) => value.padEnd(width);

const truncate = (value: string, width: number) =>
  value.length > width ? `${value.slice(0, width - 1)}…` : value;

const printTable = (rows: string[][]) => {
  if (rows.length === 0) return;
  const widths = rows[0]!.map((_, col) => Math.max(...rows.map((row) => row[col]!.length)));
  for (const row of rows) {
    console.log(
      row.map((cell, col) => (col === row.length - 1 ? cell : pad(cell, widths[col]!))).join("  "),
    );
  }
};

const listRow = (item: AnnotationListItem): string[] => [
  item.id,
  item.app,
  item.status,
  String(item.markCount),
  item.createdAt.slice(0, 16).replace("T", " "),
  truncate(item.title || item.url, 48),
];

const fail = (error: unknown): never => {
  console.error(`kakioki: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
};

const run = async (fn: () => Promise<void>) => {
  try {
    await fn();
  } catch (error) {
    fail(error);
  }
};

const program = new Command();
program
  .name("kakioki")
  .description("Read and resolve UI annotations captured by the kakioki extension")
  .version("0.0.0");

program
  .command("list")
  .description("List annotations (open by default)")
  .option("--app <name>", "filter by app name")
  .option("--status <status>", "open | resolved | all", "open")
  .option("--limit <n>", "max results", "50")
  .option("--json", "print JSON")
  .action((opts: { app?: string; status: string; limit: string; json?: boolean }) =>
    run(async () => {
      const client = createClient(loadConfig());
      const items = await client.list({
        ...(opts.app !== undefined ? { app: opts.app } : {}),
        status: opts.status as "open" | "resolved" | "all",
        limit: Number(opts.limit),
      });
      if (opts.json) {
        console.log(JSON.stringify(items, null, 2));
        return;
      }
      if (items.length === 0) {
        console.log("no annotations");
        return;
      }
      printTable([["ID", "APP", "STATUS", "MARKS", "CREATED", "TITLE/URL"], ...items.map(listRow)]);
    }),
  );

program
  .command("show")
  .description("Show one annotation and download its image")
  .argument("<id>", "annotation id")
  .option("--out <dir>", "directory for the image", "./kakioki")
  .option("--json", "print JSON including the image path")
  .action((id: string, opts: { out: string; json?: boolean }) =>
    run(async () => {
      const client = createClient(loadConfig());
      const annotation = await client.get(id);
      const imagePath = await saveImage(client, annotation, opts.out);
      if (opts.json) {
        console.log(JSON.stringify({ ...annotation, imagePath }, null, 2));
        return;
      }
      printAnnotation(annotation, imagePath);
    }),
  );

program
  .command("resolve")
  .description("Mark an annotation as resolved")
  .argument("<id>", "annotation id")
  .action((id: string) =>
    run(async () => {
      const client = createClient(loadConfig());
      await client.setStatus(id, "resolved");
      console.log(`resolved ${id}`);
    }),
  );

program
  .command("reopen")
  .description("Reopen a resolved annotation")
  .argument("<id>", "annotation id")
  .action((id: string) =>
    run(async () => {
      const client = createClient(loadConfig());
      await client.setStatus(id, "open");
      console.log(`reopened ${id}`);
    }),
  );

program
  .command("delete")
  .description("Delete an annotation and its image")
  .argument("<id>", "annotation id")
  .action((id: string) =>
    run(async () => {
      const client = createClient(loadConfig());
      await client.remove(id);
      console.log(`deleted ${id}`);
    }),
  );

program
  .command("apps")
  .description("List apps that have annotations")
  .option("--json", "print JSON")
  .action((opts: { json?: boolean }) =>
    run(async () => {
      const client = createClient(loadConfig());
      const apps = await client.apps();
      if (opts.json) {
        console.log(JSON.stringify(apps, null, 2));
        return;
      }
      if (apps.length === 0) {
        console.log("no annotations");
        return;
      }
      printTable([["APP", "OPEN", "RESOLVED"], ...apps.map(appRow)]);
    }),
  );

const saveImage = async (
  client: Client,
  annotation: Annotation,
  outDir: string,
): Promise<string> => {
  const bytes = await client.image(annotation.id);
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, `${annotation.id}.png`);
  writeFileSync(path, bytes);
  return path;
};

const printAnnotation = (annotation: Annotation, imagePath: string) => {
  console.log(`id:       ${annotation.id}`);
  console.log(`app:      ${annotation.app}`);
  console.log(`status:   ${annotation.status}`);
  console.log(`url:      ${annotation.url}`);
  console.log(`title:    ${annotation.title}`);
  console.log(`created:  ${annotation.createdAt}`);
  if (annotation.resolvedAt !== null) console.log(`resolved: ${annotation.resolvedAt}`);
  console.log(
    `size:     ${annotation.imageWidth}x${annotation.imageHeight} @${annotation.devicePixelRatio}x`,
  );
  console.log(`viewport: ${annotation.viewport.width}x${annotation.viewport.height}`);
  console.log(`marks:    ${annotation.marks.length}`);
  console.log(`image:    ${imagePath}`);
  for (const [index, mark] of annotation.marks.entries()) {
    console.log(`  [${index}] ${describeMark(mark)}`);
  }
};

const describeMark = (mark: Annotation["marks"][number]): string => {
  switch (mark.type) {
    case "pen":
      return `pen ${mark.color} x${mark.points.length}pts`;
    case "rect":
      return `rect ${mark.color} ${Math.round(mark.rect.w)}x${Math.round(mark.rect.h)}`;
    case "arrow":
      return `arrow ${mark.color}`;
    case "text":
      return `text "${truncate(mark.text, 60)}"`;
    case "pin":
      return `pin "${truncate(mark.text, 60)}"`;
    default: {
      const _exhaustive: never = mark;
      return String(_exhaustive);
    }
  }
};

const appRow = (app: AppCount): string[] => [app.app, String(app.open), String(app.resolved)];

await program.parseAsync(process.argv);
