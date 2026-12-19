import { createRequire } from "node:module";
import { resolve } from "node:path";
const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");

const BASE = "http://localhost:3000";
const EXE = `${process.env.USERPROFILE}/AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe`;
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63000100000500010d0a2db40000000049454e44ae426082", "hex");
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const browser = await chromium.launch({ headless: true, executablePath: EXE });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
let orderId = "";

try {
  await page.goto(`${BASE}/create/heroes?o=birthday&s=superhero&p=20&f=digital`, { waitUntil: "networkidle" });
  await page.fill("input[id$='-name'] >> nth=0", "Джесика");
  check("heroes: поле «Кто это для вас» отсутствует", await page.locator("input[id$='-relation']").count() === 0);
  await page.locator("input[type=file]").nth(0).setInputFiles({ name: "hero.png", mimeType: "image/png", buffer: PNG });
  await page.waitForSelector(".photo-slot__preview", { timeout: 15000 });
  await page.check("#photo-consent");
  await page.locator(".wizard-edge--next").click();
  await page.waitForURL(/create\/story/, { timeout: 15000 });

  check("story: вопросы и старая раскадровка удалены", await page.locator(".story-question, .storyboard").count() === 0);
  await page.fill("#story-wishes", "Городская супергероиня спасает канатную кабину и успевает на свидание 14 февраля");
  await page.locator(".story-generate").click();
  await page.waitForSelector(".story-result__title", { timeout: 60000 });
  check("story: краткая история показана", await page.locator(".story-result__title").isVisible());
  check("story: logline показан", await page.locator(".story-result__logline").isVisible());
  check("story: прогресс завершён", await page.locator(".story-progress__step--done").count() >= 3);

  await page.locator(".wizard-edge--next").click();
  await page.waitForURL(/preview/, { timeout: 15000 });
  await page.waitForSelector(".real-preview", { timeout: 60000 });
  check("preview: обложка создана и видна", await page.locator(".real-preview").first().isVisible());
  check("preview: нет старой первой страницы-заглушки", await page.locator(".comic-page__grid").count() === 0);

  const ref = await page.evaluate(() => JSON.parse(localStorage.getItem("pt_draft_ref") ?? "{}"));
  orderId = ref.id ?? "";
  check("browser: нет JS page errors", errors.length === 0, errors.join(" | "));
} finally {
  await browser.close();
  if (orderId) {
    const { db } = await import("../src/lib/db.ts");
    await db.$executeRaw`DELETE FROM pgboss.job WHERE name IN (${"book.story"}, ${"book.cover"}) AND data->>${"orderId"} = ${orderId}`;
    await db.comicRevision.deleteMany({ where: { orderId } });
    await db.order.delete({ where: { id: orderId } }).catch(() => {});
    await db.$disconnect();
  }
}

if (results.some((result) => !result.ok)) process.exit(1);
