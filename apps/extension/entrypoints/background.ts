import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { putPending } from "../lib/idb.ts";
import type { PendingCapture } from "../lib/types.ts";

type CaptureMessage = { type: "kakioki:capture" };
type CaptureResponse = { ok: true } | { ok: false; error: string };

const isCaptureMessage = (value: unknown): value is CaptureMessage =>
  typeof value === "object" &&
  value !== null &&
  (value as { type?: unknown }).type === "kakioki:capture";

const handleCapture = async (): Promise<CaptureResponse> => {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined || tab.url === undefined || !/^https?:\/\//.test(tab.url)) {
      return { ok: false, error: "no annotatable tab (open an http(s) page first)" };
    }

    const dataUrl = await browser.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    const results = await browser.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({
        width: window.innerWidth,
        height: window.innerHeight,
        dpr: window.devicePixelRatio,
      }),
    });
    const viewport = results[0]?.result;
    if (viewport === undefined) {
      return { ok: false, error: "could not read the viewport size" };
    }

    const pending: PendingCapture = {
      dataUrl,
      url: tab.url,
      title: tab.title ?? "",
      viewport: { width: viewport.width, height: viewport.height },
      devicePixelRatio: viewport.dpr,
      capturedAt: Date.now(),
    };
    await putPending(pending);
    await browser.tabs.create({ url: browser.runtime.getURL("/annotate.html") });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
};

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!isCaptureMessage(message)) return false;
    void handleCapture().then(sendResponse);
    return true;
  });
});
