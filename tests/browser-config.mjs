export const BASE = process.env.PANELTALE_WEB_URL || "http://localhost:3000";
export const API = process.env.PANELTALE_API_URL || "http://localhost:3101";
export const EXE = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;

export function assertTestGenerationEnabled() {
  if (process.env.PANELTALE_TEST_GENERATION !== "1") {
    throw new Error(
      "Browser generation is disabled. Use an isolated stack with GENERATION_PROVIDER=test and AITUNNEL_LIVE=0, then set PANELTALE_TEST_GENERATION=1.",
    );
  }
}

export function toWebUrl(value, webUrl = BASE) {
  const target = new URL(webUrl);
  const url = new URL(value);
  url.protocol = target.protocol;
  url.host = target.host;
  return url.toString();
}
