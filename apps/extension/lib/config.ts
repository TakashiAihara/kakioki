import { browser } from "wxt/browser";
import type { ExtensionConfig } from "./types.ts";

export const loadExtensionConfig = async (): Promise<ExtensionConfig | null> => {
  const stored = await browser.storage.local.get(["serverUrl", "token"]);
  const url = stored["serverUrl"];
  const secret = stored["token"];
  if (typeof url !== "string" || url.length === 0) return null;
  if (typeof secret !== "string" || secret.length === 0) return null;
  return { serverUrl: url, token: secret };
};
