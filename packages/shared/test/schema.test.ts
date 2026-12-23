import { expect, test } from "bun:test";
import { AnnotationCreateSchema, MarkSchema } from "../src/index.ts";

const PNG = "aGVsbG8=";

const validCreate = {
  app: "fuda",
  url: "http://localhost:5173/",
  imageWidth: 800,
  imageHeight: 600,
  devicePixelRatio: 2,
  viewport: { width: 400, height: 300 },
  marks: [{ type: "pin", at: [10, 20], text: "check this" }],
  image: { mime: "image/png", data: PNG },
};

test("AnnotationCreateSchema accepts a minimal valid payload", () => {
  const parsed = AnnotationCreateSchema.parse(validCreate);
  expect(parsed.title).toBe("");
  expect(parsed.marks.length).toBe(1);
});

test("AnnotationCreateSchema rejects an empty app name", () => {
  const result = AnnotationCreateSchema.safeParse({ ...validCreate, app: "" });
  expect(result.success).toBe(false);
});

test("AnnotationCreateSchema rejects a non-http url", () => {
  const result = AnnotationCreateSchema.safeParse({ ...validCreate, url: "not-a-url" });
  expect(result.success).toBe(false);
});

test("MarkSchema rejects a pen stroke with fewer than two points", () => {
  const result = MarkSchema.safeParse({
    type: "pen",
    color: "#fff",
    size: 3,
    points: [[1, 2]],
  });
  expect(result.success).toBe(false);
});

test("MarkSchema rejects a pin without text", () => {
  const result = MarkSchema.safeParse({ type: "pin", at: [1, 2], text: "" });
  expect(result.success).toBe(false);
});

test("AnnotationCreateSchema rejects more than 500 marks", () => {
  const marks = Array.from({ length: 501 }, (_, i) => ({
    type: "pin",
    at: [i, i],
    text: `m${i}`,
  }));
  const result = AnnotationCreateSchema.safeParse({ ...validCreate, marks });
  expect(result.success).toBe(false);
});

test("MarkSchema accepts every mark variant", () => {
  const marks = [
    {
      type: "pen",
      color: "#fff",
      size: 3,
      points: [
        [0, 0],
        [1, 1],
      ],
    },
    { type: "rect", color: "#fff", size: 3, rect: { x: 0, y: 0, w: 10, h: 10 } },
    { type: "arrow", color: "#fff", size: 3, from: [0, 0], to: [5, 5] },
    { type: "text", color: "#fff", size: 16, at: [0, 0], text: "hi" },
    { type: "pin", at: [0, 0], text: "note" },
  ];
  for (const mark of marks) {
    expect(MarkSchema.safeParse(mark).success).toBe(true);
  }
});
