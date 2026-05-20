import fs from "fs";
import path from "path";

const SETTINGS_PATH = path.join(process.cwd(), "data", "settings.json");

interface AppSettings {
  anthropicApiKey?: string;
}

function readSettings(): AppSettings {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf-8"));
  } catch {
    return {};
  }
}

function writeSettings(patch: Partial<AppSettings>) {
  const next = { ...readSettings(), ...patch };
  fs.mkdirSync(path.dirname(SETTINGS_PATH), { recursive: true });
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(next, null, 2));
}

export function getApiKey(): string | null {
  const envKey = process.env.ANTHROPIC_API_KEY;
  if (envKey && envKey !== "your-anthropic-api-key-here" && envKey.startsWith("sk-")) {
    return envKey;
  }
  return readSettings().anthropicApiKey ?? null;
}

export function saveApiKey(key: string) {
  writeSettings({ anthropicApiKey: key });
}

export function deleteApiKey() {
  writeSettings({ anthropicApiKey: undefined });
}
