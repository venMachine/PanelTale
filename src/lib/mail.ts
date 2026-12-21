import { promises as fs } from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";
import { env, type Env } from "./env";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
  sendLoginLink(email: string, url: string): Promise<void>;
}

export interface MailTransport {
  sendMail(message: MailMessage & { from: string }): Promise<unknown>;
}

/** Development/test adapter. Login URLs are written only to the private local outbox. */
export class OutboxMailer implements Mailer {
  constructor(private readonly dir = path.resolve(".data/mail-outbox")) {}

  private async write(prefix: string, payload: object) {
    await fs.mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`);
    await fs.writeFile(file, JSON.stringify({ ...payload, createdAt: new Date().toISOString() }), "utf8");
  }

  async send(message: MailMessage) {
    await this.write("mail", message);
  }

  async sendLoginLink(email: string, url: string) {
    // Keep the existing outbox contract used by the local login flow and E2E tests.
    await this.write("login", { to: email, url });
  }
}

export class SmtpMailer implements Mailer {
  constructor(private readonly from: string, private readonly transport: MailTransport) {}

  async send(message: MailMessage) {
    await this.transport.sendMail({ from: this.from, ...message });
  }

  async sendLoginLink(email: string, url: string) {
    await this.send({
      to: email,
      subject: "Вход в PanelTale",
      text: `Для входа в PanelTale откройте эту одноразовую ссылку:\n\n${url}\n\nЕсли вы не запрашивали вход, проигнорируйте письмо.`,
    });
  }
}

export type MailConfig = Pick<Env, "NODE_ENV" | "SMTP_HOST" | "SMTP_PORT" | "SMTP_USER" | "SMTP_PASSWORD" | "MAIL_FROM">;

export function createMailer(config: MailConfig, transport?: MailTransport): Mailer {
  if (config.SMTP_HOST) {
    if (!config.MAIL_FROM) throw new Error("MAIL_FROM is required when SMTP is configured");
    const smtpTransport = transport ?? nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_PORT === 465,
      ...(config.SMTP_USER ? { auth: { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } } : {}),
    });
    return new SmtpMailer(config.MAIL_FROM, smtpTransport);
  }
  if (config.NODE_ENV === "production") throw new Error("SMTP is not configured");
  return new OutboxMailer();
}

let mailer: Mailer | null = null;

export function getMailer(): Mailer {
  if (!mailer) mailer = createMailer(env());
  return mailer;
}
