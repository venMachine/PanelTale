import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import path from "node:path";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
const sharp = require("sharp");

const BASE = "http://localhost:3000";
const EXE = chromium.executablePath();
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63000100000500010d0a2db40000000049454e44ae426082", "hex");
const EMAIL = `flow2-full-${Date.now()}@example.com`;
const TMP = path.resolve("tests/.tmp");
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

async function pixelHash(filePath) {
  const { data, info } = await sharp(filePath).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return createHash("sha256")
    .update(`${info.width}x${info.height}x${info.channels}:`)
    .update(data)
    .digest("hex");
}

async function lastLoginUrl(email) {
  const dir = path.resolve(".data/mail-outbox");
  for (const file of (await fs.readdir(dir)).filter((name) => name.startsWith("login-")).sort().reverse()) {
    const data = JSON.parse(await fs.readFile(path.join(dir, file), "utf8"));
    if (data.to === email) {
      const url = new URL(data.url);
      return `${BASE}${url.pathname}${url.search}`;
    }
  }
  throw new Error("no login email");
}

await fs.mkdir(TMP, { recursive: true });

const browser = await chromium.launch({ headless: true, executablePath: EXE });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("response", async (response) => {
  if (response.request().method() === "POST" && response.url().includes("/preview")) {
    console.log("preview start response", response.status(), await response.text().catch(() => ""));
  }
});
page.on("request", (request) => {
  if (request.url().includes("/checkout")) console.log("checkout header names", Object.keys(request.headers()));
});
let orderId = "";

try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.locator(".hero__actions a").first().click();
  await page.waitForURL(/login/, { timeout: 15000 });
  await page.fill("#login-email", EMAIL);
  await page.locator("button[type=submit]").click();
  await page.waitForSelector("text=/письмо|отправили/i", { timeout: 15000 });
  const loginUrl = await lastLoginUrl(EMAIL);
  await page.goto(loginUrl, { waitUntil: "networkidle" });
  await page.waitForURL(/account/, { timeout: 20000 });
  check("auth: пользователь вошёл в кабинет", page.url().includes("/account"));

  await page.locator(".pt-account-create").click();
  await page.waitForURL(/create\/occasion/);
  await page.locator(".occasion-option").filter({ hasText: "14 февраля" }).click();
  await page.locator(".steps__arrow--next").click();
  await page.waitForURL(/create\/style/);
  check("occasion: 14 февраля выбрано", page.url().includes("o=valentines") || page.url().includes("valentines"));

  await page.locator(".style-option").filter({ hasText: "Супергерои" }).click();
  await page.selectOption("#page-count-select", "20");
  await page.locator(".steps__arrow--next").click();
  await page.waitForURL(/create\/heroes/);
  check("style: superhero и 20 страниц", page.url().includes("s=superhero") && page.url().includes("p=20"));

  await page.fill("input[id$='-name'] >> nth=0", "Джесика");
  check("heroes: поле «Кто это для вас» отсутствует", await page.locator("input[id$='-relation']").count() === 0);
  await page.locator("input[type=file]").nth(0).setInputFiles({ name: "jessica.png", mimeType: "image/png", buffer: PNG });
  await page.waitForSelector(".photo-slot__preview", { timeout: 15000 });
  await page.check("#photo-consent");
  await page.locator(".steps__arrow--next").click();
  await page.waitForURL(/create\/story/);

  await page.fill("#story-wishes", "Джесика — городской инженер и тайная супергероиня Аврора. Она спасает канатную кабину 14 февраля и приходит на свидание к Даниилу.");
  await page.locator(".story-generate").click();
  await page.waitForSelector(".story-result__title", { timeout: 60000 });
  check("story: сюжет и logline созданы", await page.locator(".story-result__logline").isVisible());
  await page.locator(".steps__arrow--next").click();
  await page.waitForURL(/preview/);
  await page.waitForSelector(".book-page", { timeout: 15000 });
  const bookPageCount = await page.locator(".book-page").count();
  check("preview: ровно одна .book-page (только обложка)", bookPageCount === 1);
  const coverPictureCount = await page.locator(".cover__picture").count();
  check("preview: до генерации видна .cover__picture со stylecover-superhero", coverPictureCount === 1);
  const coverPictureSrc = await page.locator(".cover__picture img").first().getAttribute("src");
  check("preview: до генерации задано исходное изображение обложки", Boolean(coverPictureSrc), coverPictureSrc ?? "");

  const initialDraftRef = await page.evaluate(() => JSON.parse(localStorage.getItem("pt_draft_ref") ?? "{}"));
  orderId = initialDraftRef.id ?? "";
  await page.locator(".regen").click();
  check("preview: обложка запущена только ручной кнопкой", await page.locator(".regen").isDisabled());
  await page.waitForFunction(() => !document.querySelector(".pay")?.disabled, undefined, { timeout: 120000 });
  await page.waitForSelector(".real-preview", { timeout: 60000 });
  const realPreviewCount = await page.locator(".real-preview").count();
  check("preview: после генерации одна .real-preview", realPreviewCount === 1);

  console.log("session cookies", (await context.cookies()).map((cookie) => cookie.name));
  const meResponse = await page.request.get(`${BASE}/api/account/me`);
  console.log("me before checkout", meResponse.status());
  const ref = await page.evaluate(() => JSON.parse(localStorage.getItem("pt_draft_ref") ?? "{}"));
  orderId = ref.id ?? "";
  let checkout;
  let checkoutStatus = 0;
  await page.route("**/api/orders/*/checkout", async (route) => {
    const response = await route.fetch();
    checkoutStatus = response.status();
    checkout = await response.json();
    await route.fulfill({ json: checkout });
  });
  await Promise.all([
    page.waitForResponse((response) => response.url().includes("/checkout") && response.request().method() === "POST", { timeout: 20000 }),
    page.locator(".pay").click(),
  ]);
  console.log("checkout response status", checkoutStatus);
  expectCheckout(checkoutStatus);
  const confirmationUrl = checkout.confirmationUrl;
  check("checkout: confirmationUrl содержит fake-complete endpoint", confirmationUrl.includes("/api/payments/yookassa/fake-complete"));
  const externalId = new URL(confirmationUrl).searchParams.get("externalId");
  check("checkout: externalId передан в confirmationUrl", Boolean(externalId));

  await page.waitForURL((url) => url.pathname === "/account", { timeout: 120000 });
  check("account: fake-complete редиректит на /account", page.url().includes("/account"));

  const { db } = await import("../src/lib/db.ts");
  const readyDeadline = Date.now() + 60000;
  let order;
  do {
    order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    if (order.status === "READY") break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  } while (Date.now() < readyDeadline);
  check("full-comic: заказ READY", order.status === "READY");

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".pt-account-order", { timeout: 15000 });

  if (process.env.FLOW2_MVP_ONLY === "1") {
    const pdfLink = page.locator(".pt-account-order-download");
    const pdfHref = await pdfLink.getAttribute("href");
    check("account: PDF link виден", Boolean(pdfHref));
    const pdfResponse = await page.request.get(new URL(pdfHref, BASE).href);
    const pdfBuffer = Buffer.from(await pdfResponse.body());
    await fs.writeFile(path.join(TMP, "account-reader-download.pdf"), pdfBuffer);
    const pdfText = pdfBuffer.toString("latin1");
    check("pdf: начинается с %PDF", pdfText.startsWith("%PDF"));
    check("pdf: содержит /Count 21", pdfText.includes("/Count 21"));
    const imageObjectCount = (pdfText.match(/\/Subtype\s*\/Image/g) || []).length;
    check("pdf: 21 image object", imageObjectCount === 21, String(imageObjectCount));
  }

  if (process.env.FLOW2_MVP_ONLY !== "1") {
  const coverImg = page.locator(".pt-account-order__cover img").first();
  await coverImg.waitFor({ state: "visible", timeout: 15000 });
  const coverSrc = await coverImg.getAttribute("src");
  check("account: обложка в списке src=/fake-comic/cover.png", coverSrc === "/fake-comic/cover.png");
  const coverNaturalWidth = await coverImg.evaluate((img) => img.naturalWidth);
  check("account: обложка загружена (naturalWidth > 0)", coverNaturalWidth > 0);

  await coverImg.click();
  await page.waitForSelector('[role="dialog"]', { timeout: 10000 });
  const dialogImg = page.locator('[role="dialog"] .pt-reader__image');
  const dialogSrc = await dialogImg.getAttribute("src");
  check("reader: открыт dialog с cover", dialogSrc === "/fake-comic/cover.png");
  await page.locator(".pt-reader__close").click();
  await page.waitForSelector('[role="dialog"]', { state: "detached", timeout: 10000 });
  check("reader: close закрывает dialog", await page.locator('[role="dialog"]').count() === 0);

  await page.locator(".pt-account-order__title-btn").click();
  await page.waitForSelector('[role="dialog"]', { timeout: 10000 });
  check("reader: повторное открытие по названию", await page.locator('[role="dialog"]').count() === 1);

  const indicator = page.locator(".pt-reader__indicator");
  await page.waitForSelector(".pt-reader__image", { timeout: 5000 });
  const initialIndicator = await indicator.textContent();
  check("reader: начальная страница 1 / 2", initialIndicator?.trim() === "1 / 2");

  await page.locator(".pt-reader__arrow--next").click();
  await page.waitForFunction(() => document.querySelector(".pt-reader__image")?.getAttribute("src")?.includes("page-1.png"), undefined, { timeout: 5000 });
  const afterNextSrc = await dialogImg.getAttribute("src");
  check("reader: next показывает page-1.png", afterNextSrc === "/fake-comic/page-1.png");
  const afterNextIndicator = await indicator.textContent();
  check("reader: индикатор 2 / 2", afterNextIndicator?.trim() === "2 / 2");

  await page.locator(".pt-reader__arrow--prev").click();
  await page.waitForFunction(() => document.querySelector(".pt-reader__image")?.getAttribute("src")?.includes("cover.png"), undefined, { timeout: 5000 });
  const afterPrevSrc = await dialogImg.getAttribute("src");
  check("reader: prev возвращает cover", afterPrevSrc === "/fake-comic/cover.png");

  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.querySelector(".pt-reader__image")?.getAttribute("src")?.includes("page-1.png"), undefined, { timeout: 5000 });
  check("reader: ArrowRight переключает на page-1.png", (await dialogImg.getAttribute("src")) === "/fake-comic/page-1.png");

  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => document.querySelector(".pt-reader__image")?.getAttribute("src")?.includes("cover.png"), undefined, { timeout: 5000 });
  check("reader: ArrowLeft возвращает cover", (await dialogImg.getAttribute("src")) === "/fake-comic/cover.png");

  await page.screenshot({ path: path.join(TMP, "account-reader-desktop.png"), fullPage: false });
  check("screenshot: desktop сохранён", await fs.access(path.join(TMP, "account-reader-desktop.png")).then(() => true, () => false));
  const readerPageBackground = await page.locator(".pt-reader__page").evaluate((element) => getComputedStyle(element).backgroundColor);
  check("reader: .pt-reader__page имеет бумажный фон rgb(240,231,216)", readerPageBackground === "rgb(240, 231, 216)", readerPageBackground);

  await page.keyboard.press("Escape");
  await page.waitForSelector('[role="dialog"]', { state: "detached", timeout: 5000 });
  check("reader: Escape закрывает dialog", await page.locator('[role="dialog"]').count() === 0);

  const pdfLink = page.locator(".pt-account-order-download");
  const pdfHref = await pdfLink.getAttribute("href");
  check("account: PDF link виден", pdfHref === "/fake-comic/paneltale-demo.pdf");
  const pdfResponse = await page.request.get(`${BASE}${pdfHref}`);
  const pdfBuffer = Buffer.from(await pdfResponse.body());
  await fs.writeFile(path.join(TMP, "account-reader-download.pdf"), pdfBuffer);
  const pdfText = pdfBuffer.toString("latin1");
  check("pdf: начинается с %PDF", pdfText.startsWith("%PDF"));
  check("pdf: содержит /Count 2", pdfText.includes("/Count 2"));
  const imageObjectCount = (pdfText.match(/\/Subtype\s*\/Image/g) || []).length;
  check("pdf: два image objects", imageObjectCount === 2, String(imageObjectCount));

  await page.setViewportSize({ width: 820, height: 1180 });
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".pt-account-order", { timeout: 15000 });
  await page.locator(".pt-account-order__cover-btn").first().click();
  await page.waitForSelector('[role="dialog"]', { timeout: 10000 });
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".pt-reader")).opacity === "1");
  const tabletDialog = page.locator(".pt-reader__body");
  const tabletFullscreen = await tabletDialog.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { width: rect.width, height: rect.height, windowWidth: window.innerWidth, windowHeight: window.innerHeight };
  });
  check("reader tablet: fullscreen", tabletFullscreen.width >= tabletFullscreen.windowWidth * 0.9 && tabletFullscreen.height >= tabletFullscreen.windowHeight * 0.9);
  const tabletArrows = await page.locator(".pt-reader__arrow").count();
  check("reader tablet: стрелки видимы", tabletArrows === 2);
  await page.screenshot({ path: path.join(TMP, "account-reader-tablet.png"), fullPage: false });
  check("screenshot: tablet сохранён", await fs.access(path.join(TMP, "account-reader-tablet.png")).then(() => true, () => false));
  await page.keyboard.press("Escape");
  await page.waitForSelector('[role="dialog"]', { state: "detached", timeout: 5000 });

  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const phonePage = await phoneContext.newPage();
  const phoneCookies = await context.cookies();
  await phoneContext.addCookies(phoneCookies);
  await phonePage.goto(`${BASE}/account`, { waitUntil: "networkidle" });
  await phonePage.waitForSelector(".pt-account-order", { timeout: 15000 });
  const phoneOverflow = await phonePage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check("phone: нет горизонтального overflow", !phoneOverflow);
  await phonePage.locator(".pt-account-order__cover-btn").first().click();
  await phonePage.waitForSelector('[role="dialog"]', { timeout: 10000 });

  const phoneImgCount = await phonePage.locator(".pt-reader__image").count();
  check("reader phone: ровно одна .pt-reader__image", phoneImgCount === 1);
  const phoneImg = phonePage.locator(".pt-reader__image").first();
  const phoneImgSrc = await phoneImg.getAttribute("src");
  check("reader phone: .pt-reader__image src=/fake-comic/cover.png", phoneImgSrc === "/fake-comic/cover.png");

  const phoneClose = phonePage.locator(".pt-reader__close");
  check("reader phone: close видна", await phoneClose.isVisible());

  const phonePrevArrow = phonePage.locator(".pt-reader__arrow--prev");
  const phoneNextArrow = phonePage.locator(".pt-reader__arrow--next");
  check("reader phone: обе стрелки видимы", await phonePrevArrow.isVisible() && await phoneNextArrow.isVisible());
  const prevLabel = await phonePage.locator(".pt-reader__arrow--prev .pt-reader__arrow-label").textContent();
  const nextLabel = await phonePage.locator(".pt-reader__arrow--next .pt-reader__arrow-label").textContent();
  check("reader phone: короткая подпись prev-arrow", typeof prevLabel === "string" && prevLabel.trim().length > 0 && prevLabel.trim().length <= 20);
  check("reader phone: короткая подпись next-arrow", typeof nextLabel === "string" && nextLabel.trim().length > 0 && nextLabel.trim().length <= 20);

  const phoneIndicator = phonePage.locator(".pt-reader__indicator");
  const phoneInitIdx = await phoneIndicator.textContent();
  check("reader phone: индикатор 1 / 2", phoneInitIdx?.trim() === "1 / 2", phoneInitIdx);

  const phoneTitle = phonePage.locator(".pt-reader__mobile-title");
  check("reader phone: .pt-reader__mobile-title виден", await phoneTitle.isVisible());

  await phoneNextArrow.click();
  await phonePage.waitForFunction(() => document.querySelector(".pt-reader__image")?.getAttribute("src")?.includes("page-1.png"), undefined, { timeout: 5000 });
  const phoneAfterNextSrc = await phoneImg.getAttribute("src");
  check("reader phone: next переключает на page-1.png", phoneAfterNextSrc === "/fake-comic/page-1.png");
  const phoneAfterNextInd = await phoneIndicator.textContent();
  check("reader phone: индикатор 2 / 2", phoneAfterNextInd?.trim() === "2 / 2", phoneAfterNextInd);

  await phonePrevArrow.click();
  await phonePage.waitForFunction(() => document.querySelector(".pt-reader__image")?.getAttribute("src")?.includes("cover.png"), undefined, { timeout: 5000 });
  check("reader phone: prev возвращает cover", (await phoneImg.getAttribute("src")) === "/fake-comic/cover.png");

  await phonePage.screenshot({ path: path.join(TMP, "account-reader-phone.png"), fullPage: false });
  check("screenshot: phone сохранён", await fs.access(path.join(TMP, "account-reader-phone.png")).then(() => true, () => false));
  await phoneContext.close();

  const directOrderResponse = await page.request.get(`${BASE}/account/orders/${orderId}`);
  check("account: прямой GET /account/orders/{orderId} возвращает 404", directOrderResponse.status() === 404);
  }

  const storageRoot = path.resolve(".data/storage");
  const coverPath = path.resolve("src/assets/fake-comic/cover.png");
  const pagePath = path.resolve("src/assets/fake-comic/page-1.png");
  const coverExpected = await pixelHash(coverPath);
  const pageExpected = await pixelHash(pagePath);
  const storedPages = await db.page.findMany({
    where: { orderId },
    select: { number: true, renderKey: true },
    orderBy: { number: "asc" },
  });
  check("storage: 21 сохранённых файлов", storedPages.length === 21);

  for (const storedPage of storedPages) {
    const actual = await pixelHash(path.join(storageRoot, storedPage.renderKey));
    const expected = storedPage.number === 0 ? coverExpected : pageExpected;
    const fixtureName = storedPage.number === 0 ? "cover.png" : "page-1.png";
    check(`storage: page ${storedPage.number} попиксельно равен ${fixtureName}`, actual === expected);
  }

  const characters = await db.character.findMany({ where: { orderId } });
  check("privacy: исходные фото удалены", characters.every((character) => character.photoKeys.length === 0 && character.photosDeletedAt !== null));
  check("browser: нет JS page errors", errors.length === 0, errors.join(" | "));
  await db.$disconnect();
} finally {
  await browser.close();
  if (orderId) {
    const { db } = await import("../src/lib/db.ts");
    await db.$executeRaw`DELETE FROM pgboss.job WHERE name IN (${"book.story"}, ${"book.cover"}, ${"book.full"}) AND data->>${"orderId"} = ${orderId}`;
    await db.comicRevision.deleteMany({ where: { orderId } });
    await db.order.delete({ where: { id: orderId } }).catch(() => {});
    await db.user.delete({ where: { email: EMAIL } }).catch(() => {});
    await db.$disconnect();
    await fs.rm(path.resolve(".data/storage/orders", orderId), { recursive: true, force: true }).catch(() => {});
    const mailDir = path.resolve(".data/mail-outbox");
    const mailFiles = await fs.readdir(mailDir).catch(() => []);
    for (const file of mailFiles.filter((name) => name.startsWith("login-"))) {
      const data = JSON.parse(await fs.readFile(path.join(mailDir, file), "utf8"));
      if (data.to === EMAIL) {
        await fs.unlink(path.join(mailDir, file)).catch(() => {});
      }
    }
  }
}

function expectCheckout(status) {
  if (status !== 200) throw new Error(`checkout HTTP ${status}`);
}

if (results.some((result) => !result.ok)) process.exit(1);
