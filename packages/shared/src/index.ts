import { z } from "zod";

export const Vec2Schema = z.tuple([z.number(), z.number()]);
export type Vec2 = z.infer<typeof Vec2Schema>;

export const RectSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
});
export type Rect = z.infer<typeof RectSchema>;

export const MarkSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("pen"),
    color: z.string(),
    size: z.number().positive(),
    points: z.array(Vec2Schema).min(2),
  }),
  z.object({
    type: z.literal("rect"),
    color: z.string(),
    size: z.number().positive(),
    rect: RectSchema,
  }),
  z.object({
    type: z.literal("arrow"),
    color: z.string(),
    size: z.number().positive(),
    from: Vec2Schema,
    to: Vec2Schema,
  }),
  z.object({
    type: z.literal("text"),
    color: z.string(),
    size: z.number().positive(),
    at: Vec2Schema,
    text: z.string().min(1).max(2000),
  }),
  z.object({
    type: z.literal("pin"),
    at: Vec2Schema,
    text: z.string().min(1).max(2000),
  }),
]);
export type Mark = z.infer<typeof MarkSchema>;

export const ViewportSchema = z.object({
  width: z.number().positive(),
  height: z.number().positive(),
});
export type Viewport = z.infer<typeof ViewportSchema>;

export const AnnotationStatusSchema = z.enum(["open", "resolved"]);
export type AnnotationStatus = z.infer<typeof AnnotationStatusSchema>;

const AnnotationBaseSchema = z.object({
  id: z.string(),
  app: z.string(),
  url: z.string(),
  title: z.string(),
  status: AnnotationStatusSchema,
  imageWidth: z.number().int(),
  imageHeight: z.number().int(),
  devicePixelRatio: z.number(),
  viewport: ViewportSchema,
  imageUrl: z.string(),
  createdAt: z.string(),
  resolvedAt: z.string().nullable(),
});

export const AnnotationCreateSchema = z.object({
  app: z.string().min(1).max(64),
  url: z.string().url().max(2048),
  title: z.string().max(512).default(""),
  imageWidth: z.number().int().positive(),
  imageHeight: z.number().int().positive(),
  devicePixelRatio: z.number().positive(),
  viewport: ViewportSchema,
  marks: z.array(MarkSchema).max(500),
  image: z.object({
    mime: z.literal("image/png"),
    data: z.string().min(1),
  }),
});
export type AnnotationCreate = z.infer<typeof AnnotationCreateSchema>;

export const AnnotationListItemSchema = AnnotationBaseSchema.extend({
  markCount: z.number().int().nonnegative(),
});
export type AnnotationListItem = z.infer<typeof AnnotationListItemSchema>;

export const AnnotationSchema = AnnotationBaseSchema.extend({
  marks: z.array(MarkSchema),
});
export type Annotation = z.infer<typeof AnnotationSchema>;

export const StatusUpdateSchema = z.object({
  status: AnnotationStatusSchema,
});
export type StatusUpdate = z.infer<typeof StatusUpdateSchema>;

export const HealthSchema = z.object({
  ok: z.literal(true),
});
export type Health = z.infer<typeof HealthSchema>;

export const AppCountSchema = z.object({
  app: z.string(),
  open: z.number().int().nonnegative(),
  resolved: z.number().int().nonnegative(),
});
export type AppCount = z.infer<typeof AppCountSchema>;

export const AppsResponseSchema = z.array(AppCountSchema);
export type AppsResponse = z.infer<typeof AppsResponseSchema>;
