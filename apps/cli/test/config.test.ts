import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.ts";

const ENV_KEYS = ["KAKIOKI_URL", "KAKIOKI_TOKEN", "KAKIOKI_CONFIG"] as const;

const savedEnv = new Map<string, string | undefined>();

const setEnv = (key: (typeof ENV_KEYS)[number], value: string | undefined) => {
  if (!savedEnv.has(key)) savedEnv.set(key, process.env[key]);
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
};

let dir = "";

beforeEach(() => {
  for (const key of ENV_KEYS) setEnv(key, undefined);
});

const writeConfig = (contents: string) => {
  dir = mkdtempSync(join(tmpdir(), "kakioki-config-"));
  const path = join(dir, "config.json");
  writeFileSync(path, contents);
  return path;
};

afterEach(() => {
  for (const key of ENV_KEYS) {
    const saved = savedEnv.get(key);
    if (saved === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = saved;
    }
  }
  savedEnv.clear();
  if (dir !== "") rmSync(dir, { recursive: true, force: true });
  dir = "";
});

test("environment variables win over the config file", () => {
  const path = writeConfig(
    JSON.stringify({ url: "http://file.example.com/", token: "file-token" }),
  );
  setEnv("KAKIOKI_CONFIG", path);
  setEnv("KAKIOKI_URL", "http://env.example.com/");
  setEnv("KAKIOKI_TOKEN", "env-token");

  const config = loadConfig();
  expect(config.url).toBe("http://env.example.com");
  expect(config.token).toBe("env-token");
});

test("falls back to the config file and strips trailing slashes", () => {
  const path = writeConfig(
    JSON.stringify({ url: "https://file.example.com:8080///", token: "file-token" }),
  );
  setEnv("KAKIOKI_CONFIG", path);

  const config = loadConfig();
  expect(config.url).toBe("https://file.example.com:8080");
  expect(config.token).toBe("file-token");
});

test("env url alone still needs the token from the file", () => {
  const path = writeConfig(
    JSON.stringify({ url: "http://file.example.com/", token: "file-token" }),
  );
  setEnv("KAKIOKI_CONFIG", path);
  setEnv("KAKIOKI_URL", "http://env.example.com/");

  const config = loadConfig();
  expect(config.url).toBe("http://env.example.com");
  expect(config.token).toBe("file-token");
});

test("missing url or token fails with a configuration error", () => {
  const path = writeConfig(JSON.stringify({ url: "http://file.example.com/" }));
  setEnv("KAKIOKI_CONFIG", path);

  expect(() => loadConfig()).toThrow("not configured");
});

test("a non-http url is rejected", () => {
  const path = writeConfig(JSON.stringify({ url: "ftp://files.example.com/", token: "t" }));
  setEnv("KAKIOKI_CONFIG", path);

  expect(() => loadConfig()).toThrow("http(s)");
});

test("an unreadable config file fails instead of being ignored", () => {
  const path = writeConfig("{not json");
  setEnv("KAKIOKI_CONFIG", path);

  expect(() => loadConfig()).toThrow("cannot parse");
});
