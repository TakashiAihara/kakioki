import { browser } from "wxt/browser";

const TOKEN_KEY = "token";

const form = document.getElementById("form") as HTMLFormElement;
const serverUrlInput = document.getElementById("serverUrl") as HTMLInputElement;
const tokenInput = document.getElementById("token") as HTMLInputElement;
const statusEl = document.getElementById("status");
const permissionEl = document.getElementById("permission");

const originPattern = (serverUrl: string): string | null => {
  try {
    const url = new URL(serverUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.origin}/*`;
  } catch {
    return null;
  }
};

const setStatus = (message: string, isError = false) => {
  if (statusEl === null) return;
  statusEl.textContent = message;
  statusEl.className = isError ? "error" : "muted";
};

const refreshPermissionNote = async () => {
  const pattern = originPattern(serverUrlInput.value.trim());
  if (permissionEl === null) return;
  if (pattern === null) {
    permissionEl.textContent = "";
    return;
  }
  const granted = await browser.permissions.contains({ origins: [pattern] });
  permissionEl.textContent = granted
    ? `host permission granted for ${pattern}`
    : `host permission NOT granted for ${pattern} — saving will request it`;
};

void (async () => {
  const stored = await browser.storage.local.get(["serverUrl", TOKEN_KEY]);
  if (typeof stored["serverUrl"] === "string") serverUrlInput.value = stored["serverUrl"];
  const savedToken = stored[TOKEN_KEY];
  if (typeof savedToken === "string") tokenInput["value"] = savedToken;
  await refreshPermissionNote();
})();

serverUrlInput.addEventListener("input", () => void refreshPermissionNote());

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void (async () => {
    const serverUrl = serverUrlInput.value.trim().replace(/\/+$/, "");
    const pattern = originPattern(serverUrl);
    if (pattern === null) {
      setStatus("server URL must be a valid http(s) URL", true);
      return;
    }
    const granted = await browser.permissions.request({ origins: [pattern] });
    if (!granted) {
      setStatus("host permission denied — the extension cannot reach the server", true);
      return;
    }
    await browser.storage.local.set({ serverUrl, [TOKEN_KEY]: tokenInput["value"] });
    setStatus("saved");
    await refreshPermissionNote();
  })();
});
