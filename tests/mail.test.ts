import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createMailer, OutboxMailer, SmtpMailer, type MailTransport } from "../src/lib/mail";

const tempDirs: string[] = [];
function tempDir() {
  const dir = mkdtempSync(path.join(tmpdir(), "pt-mail-"));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe("mail delivery", () => {
  it("writes login links and generic mail to the development outbox", async () => {
    const dir = tempDir();
    const mailer = new OutboxMailer(dir);
    await mailer.sendLoginLink("reader@example.test", "https://example.test/login?token=secret");
    await mailer.send({ to: "buyer@example.test", subject: "Заказ готов", text: "Ваш комикс готов." });

    const loginFile = readdirSync(dir).find((name) => name.startsWith("login-"));
    const mailFile = readdirSync(dir).find((name) => name.startsWith("mail-"));
    expect(loginFile).toBeTruthy();
    expect(mailFile).toBeTruthy();
    expect(JSON.parse(readFileSync(path.join(dir, loginFile!), "utf8"))).toMatchObject({
      to: "reader@example.test",
      url: "https://example.test/login?token=secret",
    });
    expect(JSON.parse(readFileSync(path.join(dir, mailFile!), "utf8"))).toMatchObject({
      to: "buyer@example.test",
      subject: "Заказ готов",
      text: "Ваш комикс готов.",
    });
  });

  it("sends SMTP mail through the configured transport", async () => {
    const sent: unknown[] = [];
    const transport: MailTransport = { async sendMail(message) { sent.push(message); } };
    const mailer = new SmtpMailer("PanelTale <no-reply@example.test>", transport);
    await mailer.sendLoginLink("reader@example.test", "https://example.test/login?token=secret");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      from: "PanelTale <no-reply@example.test>",
      to: "reader@example.test",
      subject: "Вход в PanelTale",
      text: expect.stringContaining("https://example.test/login?token=secret"),
    });
  });

  it("fails closed in production when SMTP is not configured", () => {
    expect(() => createMailer({ NODE_ENV: "production", SMTP_HOST: "", SMTP_PORT: 465, SMTP_USER: "", SMTP_PASSWORD: "", MAIL_FROM: "" }))
      .toThrow("SMTP is not configured");
  });

  it("uses the outbox outside production when SMTP is absent", () => {
    const mailer = createMailer({ NODE_ENV: "test", SMTP_HOST: "", SMTP_PORT: 465, SMTP_USER: "", SMTP_PASSWORD: "", MAIL_FROM: "" });
    expect(mailer).toBeInstanceOf(OutboxMailer);
  });
});
