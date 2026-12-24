import { promises as fs } from "node:fs";
import path from "node:path";

export async function lastLoginUrl(email, notBefore = 0, timeoutMs = 15000) {
  const dir = path.resolve(process.env.PANELTALE_MAIL_OUTBOX_DIR || ".data/mail-outbox");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let files = [];
    try {
      files = await fs.readdir(dir);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    for (const name of files.filter((file) => file.startsWith("login-") && file.endsWith(".json")).sort().reverse()) {
      let data;
      try {
        data = JSON.parse(await fs.readFile(path.join(dir, name), "utf8"));
      } catch (error) {
        // The writer may be between rename/write steps; retry on the next poll.
        if (error instanceof SyntaxError || error?.code === "ENOENT") continue;
        throw error;
      }
      if (data.to === email && new Date(data.createdAt).getTime() >= notBefore) return data.url;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no login email for ${email}; check that the test API uses OutboxMailer`);
}
