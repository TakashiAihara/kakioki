import { browser } from "wxt/browser";
import { loadExtensionConfig } from "../../lib/config.ts";
import type { ExtensionConfig } from "../../lib/types.ts";

const serverEl = document.getElementById("server");
const captureBtn = document.getElementById("capture") as HTMLButtonElement;
const errorEl = document.getElementById("error");
const optionsLink = document.getElementById("options") as HTMLAnchorElement;

const showError = (message: string) => {
  if (errorEl === null) return;
  errorEl.textContent = message;
  errorEl.hidden = false;
};

void (async () => {
  const config: ExtensionConfig | null = await loadExtensionConfig();
  if (serverEl !== null) {
    serverEl.textContent =
      config === null ? "not configured — open Options" : `server: ${config.serverUrl}`;
  }
})();

captureBtn.addEventListener("click", () => {
  captureBtn.disabled = true;
  errorEl?.setAttribute("hidden", "");
  void (async () => {
    try {
      const response = (await browser.runtime.sendMessage({ type: "kakioki:capture" })) as
        | { ok: true }
        | { ok: false; error: string };
      if (response.ok) {
        window.close();
        return;
      }
      showError(response.error);
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    } finally {
      captureBtn.disabled = false;
    }
  })();
});

optionsLink.addEventListener("click", (event) => {
  event.preventDefault();
  void browser.runtime.openOptionsPage();
});
