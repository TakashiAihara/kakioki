import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

export type ClientConfig = {
  url: string;
  token: string;
};

const FileConfigSchema = z.object({
  url: z.string().optional(),
  token: z.string().optional(),
});
type FileConfig = z.infer<typeof FileConfigSchema>;

export function configPath(): string {
  return process.env["KAKIOKI_CONFIG"] ?? join(homedir(), ".config", "kakioki", "config.json");
}

const normalizeUrl = (raw: string): string => {
  const trimmed = raw.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`invalid server URL: ${raw}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`server URL must be http(s): ${raw}`);
  }
  return trimmed;
};

const readFileConfig = (): FileConfig => {
  const path = configPath();
  if (!existsSync(path)) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`cannot parse ${path}: ${String(error)}`);
  }
  const parsed = FileConfigSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`${path} must be a JSON object with optional string fields "url" and "token"`);
  }
  return parsed.data;
};

export function loadConfig(): ClientConfig {
  const file = readFileConfig();
  const url = process.env["KAKIOKI_URL"] ?? file.url;
  const accessToken = process.env["KAKIOKI_TOKEN"] ?? file["token"];
  if (url === undefined || accessToken === undefined) {
    throw new Error(
      "kakioki is not configured. Set KAKIOKI_URL and KAKIOKI_TOKEN, " +
        `or write {"url": "...", "token": "..."} to ${configPath()}`,
    );
  }
  return { url: normalizeUrl(url), token: accessToken };
}
