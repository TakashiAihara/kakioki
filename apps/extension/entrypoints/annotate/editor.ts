import type { Mark, Vec2 } from "@kakioki/shared";

export type Tool = "pen" | "rect" | "arrow" | "text" | "pin";

export type TextRequest = {
  at: Vec2;
  kind: "text" | "pin";
  commit: (text: string) => void;
};

export type EditorOptions = {
  devicePixelRatio: number;
  onTextRequest: (request: TextRequest) => void;
};

const PIN_COLOR = "#fa5252";
const TEXT_SIZE_CSS = 16;
const PIN_RADIUS_CSS = 12;
const PIN_FONT_CSS = 13;
const ARROW_HEAD_RATIO = 4;

const drawMark = (
  ctx: CanvasRenderingContext2D,
  mark: Mark,
  dpr: number,
  pinNumber: number,
): void => {
  ctx.save();
  switch (mark.type) {
    case "pen": {
      ctx.strokeStyle = mark.color;
      ctx.lineWidth = mark.size;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      const [first, ...rest] = mark.points;
      if (first === undefined) break;
      ctx.moveTo(first[0], first[1]);
      for (const point of rest) ctx.lineTo(point[0], point[1]);
      ctx.stroke();
      break;
    }
    case "rect": {
      ctx.strokeStyle = mark.color;
      ctx.lineWidth = mark.size;
      ctx.strokeRect(mark.rect.x, mark.rect.y, mark.rect.w, mark.rect.h);
      break;
    }
    case "arrow": {
      ctx.strokeStyle = mark.color;
      ctx.lineWidth = mark.size;
      ctx.lineCap = "round";
      const [x1, y1] = mark.from;
      const [x2, y2] = mark.to;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const head = mark.size * ARROW_HEAD_RATIO;
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - head * Math.cos(angle - Math.PI / 6),
        y2 - head * Math.sin(angle - Math.PI / 6),
      );
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - head * Math.cos(angle + Math.PI / 6),
        y2 - head * Math.sin(angle + Math.PI / 6),
      );
      ctx.stroke();
      break;
    }
    case "text": {
      ctx.fillStyle = mark.color;
      ctx.font = `${mark.size}px system-ui, sans-serif`;
      ctx.textBaseline = "top";
      ctx.fillText(mark.text, mark.at[0], mark.at[1]);
      break;
    }
    case "pin": {
      const [x, y] = mark.at;
      const radius = PIN_RADIUS_CSS * dpr;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = PIN_COLOR;
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2 * dpr;
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${PIN_FONT_CSS * dpr}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(pinNumber), x, y + dpr);
      const label = mark.text.length > 48 ? `${mark.text.slice(0, 47)}…` : mark.text;
      ctx.font = `${TEXT_SIZE_CSS * dpr}px system-ui, sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.lineWidth = 4 * dpr;
      ctx.strokeStyle = "#000000";
      ctx.strokeText(label, x + radius + 6 * dpr, y - TEXT_SIZE_CSS * dpr);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, x + radius + 6 * dpr, y - TEXT_SIZE_CSS * dpr);
      break;
    }
    default: {
      const _exhaustive: never = mark;
      throw new Error(`unknown mark: ${JSON.stringify(_exhaustive)}`);
    }
  }
  ctx.restore();
};

export const renderMarks = (
  ctx: CanvasRenderingContext2D,
  marks: readonly Mark[],
  dpr: number,
): void => {
  let pinNumber = 0;
  for (const mark of marks) {
    if (mark.type === "pin") pinNumber += 1;
    drawMark(ctx, mark, dpr, pinNumber);
  }
};

export class AnnotateEditor {
  marks: Mark[] = [];
  tool: Tool = "pen";
  color = "#e03131";
  strokeSizeCss = 4;

  private readonly base: HTMLCanvasElement;
  private readonly overlay: HTMLCanvasElement;
  private readonly octx: CanvasRenderingContext2D;
  private readonly dpr: number;
  private readonly onTextRequest: (request: TextRequest) => void;
  private stroke: Vec2[] | null = null;
  private drag: { start: Vec2; current: Vec2 } | null = null;
  private lastStrokePoint: Vec2 | null = null;

  constructor(base: HTMLCanvasElement, overlay: HTMLCanvasElement, options: EditorOptions) {
    const baseCtx = base.getContext("2d");
    const octx = overlay.getContext("2d");
    if (baseCtx === null || octx === null) throw new Error("canvas 2d context unavailable");
    this.base = base;
    this.overlay = overlay;
    this.octx = octx;
    this.dpr = options.devicePixelRatio;
    this.onTextRequest = options.onTextRequest;

    overlay.addEventListener("pointerdown", (event) => this.onPointerDown(event));
    overlay.addEventListener("pointermove", (event) => this.onPointerMove(event));
    overlay.addEventListener("pointerup", (event) => this.onPointerUp(event));
    overlay.addEventListener("pointercancel", () => this.cancelStroke());
  }

  get imageWidth(): number {
    return this.base.width;
  }

  get imageHeight(): number {
    return this.base.height;
  }

  setTool(tool: Tool): void {
    this.cancelStroke();
    this.tool = tool;
  }

  setColor(color: string): void {
    this.color = color;
  }

  undo(): void {
    this.marks.pop();
    this.redraw();
  }

  clear(): void {
    this.marks = [];
    this.redraw();
  }

  composite(): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = this.base.width;
    canvas.height = this.base.height;
    const ctx = canvas.getContext("2d");
    if (ctx === null) throw new Error("canvas 2d context unavailable");
    ctx.drawImage(this.base, 0, 0);
    renderMarks(ctx, this.marks, this.dpr);
    return canvas;
  }

  redraw(): void {
    const { width, height } = this.overlay;
    this.octx.clearRect(0, 0, width, height);
    renderMarks(this.octx, this.marks, this.dpr);
    if (this.drag !== null) {
      const preview = this.previewMark();
      if (preview !== null) drawMark(this.octx, preview, this.dpr, 0);
    }
  }

  private toImageSpace(event: PointerEvent): Vec2 {
    const rect = this.overlay.getBoundingClientRect();
    return [
      ((event.clientX - rect.left) * this.overlay.width) / rect.width,
      ((event.clientY - rect.top) * this.overlay.height) / rect.height,
    ];
  }

  private strokeSize(): number {
    return this.strokeSizeCss * this.dpr;
  }

  private textSize(): number {
    return TEXT_SIZE_CSS * this.dpr;
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    const at = this.toImageSpace(event);
    this.overlay.setPointerCapture(event.pointerId);

    if (this.tool === "pen") {
      this.stroke = [at];
      this.lastStrokePoint = at;
      return;
    }
    if (this.tool === "rect" || this.tool === "arrow") {
      this.drag = { start: at, current: at };
      return;
    }
    const kind = this.tool;
    this.onTextRequest({
      at,
      kind,
      commit: (text) => {
        const trimmed = text.trim();
        if (trimmed.length === 0) return;
        if (kind === "text") {
          this.marks.push({
            type: "text",
            color: this.color,
            size: this.textSize(),
            at,
            text: trimmed,
          });
        } else {
          this.marks.push({ type: "pin", at, text: trimmed });
        }
        this.redraw();
      },
    });
  }

  private onPointerMove(event: PointerEvent): void {
    const at = this.toImageSpace(event);
    if (this.stroke !== null) {
      this.stroke.push(at);
      this.drawStrokeSegment(this.lastStrokePoint ?? at, at);
      this.lastStrokePoint = at;
      return;
    }
    if (this.drag !== null) {
      this.drag.current = at;
      this.redraw();
    }
  }

  private onPointerUp(event: PointerEvent): void {
    const at = this.toImageSpace(event);
    if (this.stroke !== null) {
      this.stroke.push(at);
      if (this.stroke.length >= 2) {
        this.marks.push({
          type: "pen",
          color: this.color,
          size: this.strokeSize(),
          points: this.stroke,
        });
      }
      this.stroke = null;
      this.lastStrokePoint = null;
      this.redraw();
      return;
    }
    if (this.drag !== null) {
      const mark = this.previewMark();
      if (mark !== null) this.marks.push(mark);
      this.drag = null;
      this.redraw();
    }
  }

  private cancelStroke(): void {
    this.stroke = null;
    this.lastStrokePoint = null;
    this.drag = null;
    this.redraw();
  }

  private drawStrokeSegment(from: Vec2, to: Vec2): void {
    this.octx.save();
    this.octx.strokeStyle = this.color;
    this.octx.lineWidth = this.strokeSize();
    this.octx.lineCap = "round";
    this.octx.lineJoin = "round";
    this.octx.beginPath();
    this.octx.moveTo(from[0], from[1]);
    this.octx.lineTo(to[0], to[1]);
    this.octx.stroke();
    this.octx.restore();
  }

  private previewMark(): Mark | null {
    if (this.drag === null) return null;
    const { start, current } = this.drag;
    if (this.tool === "rect") {
      const x = Math.min(start[0], current[0]);
      const y = Math.min(start[1], current[1]);
      const w = Math.abs(current[0] - start[0]);
      const h = Math.abs(current[1] - start[1]);
      if (w < 1 || h < 1) return null;
      return { type: "rect", color: this.color, size: this.strokeSize(), rect: { x, y, w, h } };
    }
    if (this.tool === "arrow") {
      const length = Math.hypot(current[0] - start[0], current[1] - start[1]);
      if (length < 4) return null;
      return {
        type: "arrow",
        color: this.color,
        size: this.strokeSize(),
        from: start,
        to: current,
      };
    }
    return null;
  }
}
