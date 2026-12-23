import { browser } from "wxt/browser";
import type { AnnotationCreate } from "@kakioki/shared";
import { loadExtensionConfig } from "../../lib/config.ts";
import { takePending } from "../../lib/idb.ts";
import type { ExtensionConfig, PendingCapture } from "../../lib/types.ts";
import { AnnotateEditor } from "./editor.ts";
import type { TextRequest, Tool } from "./editor.ts";

const TOOLS: readonly Tool[] = ["pen", "rect", "arrow", "text", "pin"];

const isTool = (value: string | undefined): value is Tool =>
  value !== undefined && (TOOLS as readonly string[]).includes(value);

const must = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`#${id} missing from annotate page`);
  return el as T;
};

const base = must<HTMLCanvasElement>("base");
const overlay = must<HTMLCanvasElement>("overlay");
const appInput = must<HTMLInputElement>("app");
const sizeSelect = must<HTMLSelectElement>("size");
const statusEl = must<HTMLSpanElement>("status");
const metaEl = must<HTMLElement>("meta");
const textInput = must<HTMLInputElement>("textInput");
const saveBtn = must<HTMLButtonElement>("save");
const undoBtn = must<HTMLButtonElement>("undo");
const clearBtn = must<HTMLButtonElement>("clear");
const closeBtn = must<HTMLButtonElement>("close");

const setStatus = (message: string, isError = false) => {
  statusEl.textContent = message;
  statusEl.className = isError ? "error" : "muted";
};

const hostnameOf = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("FileReader returned non-string result"));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

const showTextInput = (request: TextRequest) => {
  const scaleX = overlay.getBoundingClientRect().width / overlay.width;
  const scaleY = overlay.getBoundingClientRect().height / overlay.height;
  textInput.hidden = false;
  textInput.value = "";
  textInput.placeholder = request.kind === "pin" ? "comment…" : "text…";
  textInput.style.left = `${request.at[0] * scaleX}px`;
  textInput.style.top = `${request.at[1] * scaleY - 12}px`;
  textInput.focus();

  const finish = (submit: boolean) => {
    textInput.hidden = true;
    textInput.onkeydown = null;
    textInput.onblur = null;
    if (submit) request.commit(textInput.value);
  };

  textInput.onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      finish(false);
    }
  };
  textInput.onblur = () => finish(false);
};

const init = async () => {
  const pending = await takePending();
  if (pending === null) {
    setStatus("no pending capture — click the extension icon on a page first", true);
    saveBtn.disabled = true;
    return;
  }
  const config = await loadExtensionConfig();

  const img = new Image();
  img.src = pending.dataUrl;
  await img.decode();

  const baseCtx = base.getContext("2d");
  if (baseCtx === null) throw new Error("base canvas 2d context unavailable");
  base.width = img.naturalWidth;
  base.height = img.naturalHeight;
  baseCtx.drawImage(img, 0, 0);

  overlay.width = img.naturalWidth;
  overlay.height = img.naturalHeight;

  const editor = new AnnotateEditor(base, overlay, {
    devicePixelRatio: pending.devicePixelRatio,
    onTextRequest: (request) => showTextInput(request),
  });

  appInput.value = hostnameOf(pending.url);
  metaEl.textContent =
    `${pending.url} — ${pending.title} — ${editor.imageWidth}x${editor.imageHeight} ` +
    `@${pending.devicePixelRatio}x — captured ${new Date(pending.capturedAt).toLocaleTimeString()}`;

  for (const button of document.querySelectorAll<HTMLButtonElement>("#tools button")) {
    button.addEventListener("click", () => {
      const tool = button.dataset["tool"];
      if (!isTool(tool)) return;
      for (const other of document.querySelectorAll("#tools button"))
        other.classList.remove("active");
      button.classList.add("active");
      editor.setTool(tool);
    });
  }

  for (const swatch of document.querySelectorAll<HTMLButtonElement>(".swatch")) {
    swatch.addEventListener("click", () => {
      const color = swatch.dataset["color"];
      if (color === undefined) return;
      for (const other of document.querySelectorAll(".swatch")) other.classList.remove("active");
      swatch.classList.add("active");
      editor.setColor(color);
    });
  }

  sizeSelect.addEventListener("change", () => {
    editor.strokeSizeCss = Number(sizeSelect.value);
  });

  undoBtn.addEventListener("click", () => editor.undo());
  clearBtn.addEventListener("click", () => {
    if (window.confirm("clear all marks?")) editor.clear();
  });
  closeBtn.addEventListener("click", () => {
    void browser.tabs.getCurrent().then((tab) => {
      if (tab?.id !== undefined) void browser.tabs.remove(tab.id);
    });
  });

  saveBtn.addEventListener("click", () => {
    void save(editor, pending, config);
  });
};

const save = async (
  editor: AnnotateEditor,
  pending: PendingCapture,
  config: ExtensionConfig | null,
) => {
  if (config === null) {
    setStatus("not configured — open the extension Options page", true);
    return;
  }
  saveBtn.disabled = true;
  setStatus("saving…");
  try {
    const canvas = editor.composite();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (blob === null) throw new Error("could not encode the image as PNG");
    const dataUrl = await blobToDataUrl(blob);
    const body: AnnotationCreate = {
      app: appInput.value.trim() || hostnameOf(pending.url),
      url: pending.url,
      title: pending.title,
      imageWidth: editor.imageWidth,
      imageHeight: editor.imageHeight,
      devicePixelRatio: pending.devicePixelRatio,
      viewport: pending.viewport,
      marks: editor.marks,
      image: { mime: "image/png", data: dataUrl.slice(dataUrl.indexOf(",") + 1) },
    };
    const res = await fetch(`${config.serverUrl}/api/annotations`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config["token"]}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 200);
      throw new Error(`${res.status} ${detail}`);
    }
    const created = (await res.json()) as { id: string };
    editor.marks = [];
    editor.redraw();
    setStatus(`saved ${created.id}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setStatus(`save failed: ${message} — check server URL and token in Options`, true);
  } finally {
    saveBtn.disabled = false;
  }
};

void init();
