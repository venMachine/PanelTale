import { promises as fs } from "node:fs";
import path from "node:path";
import { env } from "./env";

/**
 * Отправка писем. Сейчас реализован dev/test-адаптер: письмо складывается
 * в .data/mail-outbox/*.json, откуда его читают проверки.
 * Для production интерфейс тот же — нужен SMTP-канал (SMTP_* в env) с
 * реальной доставкой; ссылки и токены в логи не пишем ни в одном режиме.
 */
export interface Mailer {
  sendLoginLink(email: string, url: string): Promise<void>;
}

class OutboxMailer implements Mailer {
  private dir = path.resolve(".data/mail-outbox");

  async sendLoginLink(email: string, url: string) {
    await fs.mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, `login-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`);
    await fs.writeFile(file, JSON.stringify({ to: email, url, createdAt: new Date().toISOString() }), "utf8");
  }
}

let mailer: Mailer | null = null;

export function getMailer(): Mailer {
  if (!mailer) {
    // SMTP-адаптер появится при настройке канала; пока — outbox для dev/test.
    void env().SMTP_HOST;
    mailer = new OutboxMailer();
  }
  return mailer;
}
