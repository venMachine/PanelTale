import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import path from "node:path";
import { resolve } from "node:path";
import { BASE, EXE, toWebUrl, assertTestGenerationEnabled } from "./browser-config.mjs";
import { lastLoginUrl } from "./browser-mail.mjs";
const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
assertTestGenerationEnabled();
const EMAIL = `wizard-design-${Date.now()}@example.com`;
const TMP = path.resolve("tests/.tmp/figma-wizard");
const QUERY = "o=valentines&s=superhero&p=20&f=digital";
const results = [];

const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const approxEqual = (actual, expected, tolerance = 2) => Math.abs(actual - expected) <= tolerance;

await fs.mkdir(TMP, { recursive: true });

const browser = await chromium.launch({ headless: true, executablePath: EXE });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));

try {
  await page.goto(BASE, { waitUntil: "load" });
  await page.locator(".hero__actions a").first().click();
  await page.waitForURL(/login/, { timeout: 15000 });
  await page.waitForLoadState("networkidle");
  await page.waitForSelector("#login-email", { timeout: 10000 });
  await page.fill("#login-email", EMAIL);
  const loginRequestedAt = Date.now();
  await page.locator("button[type=submit]").click();
  await page.waitForSelector("text=/письмо|отправили/i", { timeout: 15000 });
  const loginUrl = await lastLoginUrl(EMAIL, loginRequestedAt);
  await page.goto(toWebUrl(loginUrl), { waitUntil: "domcontentloaded" });
  await page.waitForURL(/account/, { timeout: 20000 });
  check("auth: пользователь вошёл", page.url().includes("/account"));

  const steps = [
    { name: "occasion", path: `/create/occasion?${QUERY}`, selector: ".occasion-selector", critical: [".occasion-stage", ".occasion-options", ".occasion-selector__note"] },
    { name: "style", path: `/create/style?${QUERY}`, selector: ".style-panel", critical: [".style-panel", ".page-count select", ".style-summary"] },
    { name: "heroes", path: `/create/heroes?${QUERY}`, selector: ".hero-sheet", critical: [".hero-sheet", ".consent", ".consent input", ".add-hero", ".text-button"] },
    { name: "story", path: `/create/story?${QUERY}`, selector: ".story-manuscript", critical: [".story-manuscript", ".story-wishes__input", ".story-generate"] },
    { name: "preview", path: `/preview?${QUERY}`, selector: ".order-sheet", critical: [".book-stage", ".book-page", ".regen", ".order-sheet", ".pay", ".offer"] },
  ];

  const FIT_VIEWPORTS = [
    { width: 1920, height: 923 },
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
  ];
  const FIT_TMP = path.resolve("tests/.tmp/wizard-fit-final");
  await fs.mkdir(FIT_TMP, { recursive: true });
  const fitReport = [];

  const stabilize = async (target) => {
    await target.evaluate(async () => {
      await Promise.all(Array.from(document.images).map((img) => img.complete || new Promise((resolve) => {
        img.onload = img.onerror = resolve;
      })));
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await target.waitForTimeout(800);
  };

  for (const vp of FIT_VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const step of steps) {
      const label = `${step.name} ${vp.width}x${vp.height}`;
      await page.goto(`${BASE}${step.path}`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(step.selector, { timeout: 15000 });
      await stabilize(page);

      const fit = await page.evaluate(() => {
        const wizard = document.querySelector(".wizard");
        const main = document.querySelector(".wizard__main");
        const rect = wizard.getBoundingClientRect();
        return {
          docScroll: document.documentElement.scrollHeight,
          wizardBottom: rect.bottom,
          wizardClient: wizard.clientHeight,
          wizardScroll: wizard.scrollHeight,
          wizardOverflowY: getComputedStyle(wizard).overflowY,
          mainOverflowY: getComputedStyle(main).overflowY,
          mainClient: main.clientHeight,
          mainScroll: main.scrollHeight,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
        };
      });
      const detail = `wizard client=${fit.wizardClient} scroll=${fit.wizardScroll}, main client=${fit.mainClient} scroll=${fit.mainScroll}`;
      check(`${label}: wizard нет внутреннего overflow (scroll<=client)`, fit.wizardScroll <= fit.wizardClient + 1, detail);
      check(`${label}: main нет внутреннего overflow (scroll<=client)`, fit.mainScroll <= fit.mainClient + 1, `main scroll=${fit.mainScroll} client=${fit.mainClient}`);
      check(`${label}: overflowY не hidden на wizard/main (скролл не замаскирован)`, fit.wizardOverflowY !== "hidden" && fit.mainOverflowY !== "hidden", `wizard=${fit.wizardOverflowY}, main=${fit.mainOverflowY}`);
      check(`${label}: нет horizontal overflow`, fit.scrollWidth <= fit.innerWidth + 1, `scrollWidth=${fit.scrollWidth}, innerWidth=${fit.innerWidth}`);

      const critical = await page.evaluate((selectors) => {
        return selectors.map((sel) => {
          const el = document.querySelector(sel);
          if (!el) return { sel, found: false };
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          const visible = rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
          el.scrollIntoView({ block: "center", behavior: "instant" });
          const rect2 = el.getBoundingClientRect();
          const cx = rect2.x + rect2.width / 2;
          const cy = rect2.y + rect2.height / 2;
          const inViewport = cx >= 0 && cx <= window.innerWidth && cy >= 0 && cy <= window.innerHeight;
          const hit = inViewport ? document.elementFromPoint(cx, cy) : null;
          const hitOk = hit === el || (hit && el.contains(hit));
          return { sel, found: true, visible, hitOk, inViewport };
        });
      }, step.critical);
      for (const c of critical) {
        if (!c.found) {
          check(`${label}: ${c.sel} найден`, false);
          continue;
        }
        check(`${label}: ${c.sel} виден`, c.visible);
        check(`${label}: ${c.sel} scrollIntoView + hit-test в центре`, c.hitOk && c.inViewport);
      }
      fitReport.push({ step: step.name, vp: `${vp.width}x${vp.height}`, doc: fit.docScroll, innerH: fit.innerHeight, wizardClient: fit.wizardClient, wizardScroll: fit.wizardScroll, wizardBottom: +fit.wizardBottom.toFixed(1) });

      const stepsCount = await page.locator(".steps__item").count();
      check(`${label}: 5 steps`, stepsCount === 5);
      const h1Visible = await page.locator("h1").first().isVisible();
      check(`${label}: h1 виден`, h1Visible);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      check(`${label}: нет horizontal overflow`, overflow);

      const images = await page.locator("img").all();
      let allImagesLoaded = true;
      for (const img of images) {
        const naturalWidth = await img.evaluate((el) => el.naturalWidth);
        if (naturalWidth === 0) {
          allImagesLoaded = false;
          break;
        }
      }
      check(`${label}: все images загружены (naturalWidth > 0)`, allImagesLoaded);

      if (vp.width === 1440) {
        await page.screenshot({ path: path.join(TMP, `final-${step.name}.png`), fullPage: true });
        check(`${label}: screenshot сохранён`, await fs.access(path.join(TMP, `final-${step.name}.png`)).then(() => true, () => false));

        const box = await page.locator(step.selector).boundingBox();
        if (box) {
          check(`${label}: ${step.selector} положительная ширина`, box.width > 0, `width=${box.width.toFixed(1)}`);
          check(`${label}: ${step.selector} положительная высота`, box.height > 0, `height=${box.height.toFixed(1)}`);
          const vpWidth = await page.evaluate(() => window.innerWidth);
          check(`${label}: ${step.selector} в пределах viewport по горизонтали`, box.x >= -1 && box.x + box.width <= vpWidth + 1, `x=${box.x.toFixed(1)}, right=${(box.x + box.width).toFixed(1)}, vpWidth=${vpWidth}`);
        }
      }

      if (step.name === "preview") {
        const bookPageCount = await page.locator(".book-page").count();
        check(`${label}: одна .book-page`, bookPageCount === 1);

        const containment = await page.evaluate(() => {
          const r = (sel) => document.querySelector(sel)?.getBoundingClientRect();
          const stage = r(".book-stage");
          const page_ = r(".book-page");
          const sheet = r(".order-sheet");
          const offer = r(".offer");
          const pay = r(".pay");
          const regen = r(".regen");
          return {
            pageInStage: page_ && stage && page_.bottom <= stage.bottom + 1 && page_.top >= stage.top - 1,
            offerInSheet: offer && sheet && offer.bottom <= sheet.bottom + 1,
            payInSheet: pay && sheet && pay.bottom <= sheet.bottom + 1,
            regenInStage: regen && stage && regen.bottom <= stage.bottom + 1,
            aspect: page_ ? page_.width / page_.height : 0,
          };
        });
        check(`${label}: book-page целиком внутри book-stage (не обрезан)`, containment.pageInStage);
        check(`${label}: offer внутри order-sheet`, containment.offerInSheet);
        check(`${label}: pay внутри order-sheet`, containment.payInSheet);
        check(`${label}: regen внутри book-stage`, containment.regenInStage);
        check(`${label}: aspect ratio ≈ 2/3 (книжная обложка)`, approxEqual(containment.aspect, 2 / 3, 0.05), `actual=${containment.aspect.toFixed(3)}`);
      }

      if (vp.width === 1920 && (step.name === "occasion" || step.name === "preview")) {
        await page.screenshot({ path: path.join(FIT_TMP, `${step.name}-1920x923.png`), fullPage: false });
      }
      if (vp.width === 1366 && step.name === "heroes") {
        await page.screenshot({ path: path.join(FIT_TMP, "heroes-1366x768.png"), fullPage: false });
      }
    }
  }

  console.log("\n=== FIT TABLE ===");
  for (const row of fitReport) {
    console.log(`${row.step} ${row.vp}: doc=${row.doc}/${row.innerH} wizard client=${row.wizardClient} scroll=${row.wizardScroll} bottom=${row.wizardBottom}`);
  }

  // Multi-breakpoint header layout check with isolated contexts
  const headerBreakpoints = [
    { width: 1440, height: 900, label: "desktop-1440" },
    { width: 1024, height: 900, label: "desktop-1024" },
    { width: 768, height: 900, label: "tablet-768" },
    { width: 390, height: 844, label: "mobile-390" },
    { width: 320, height: 568, label: "mobile-320" },
  ];

  for (const bp of headerBreakpoints) {
    const bpContext = await browser.newContext({ viewport: { width: bp.width, height: bp.height } });
    const bpPage = await bpContext.newPage();
    await bpPage.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await bpPage.waitForTimeout(1500);

    const headerChildren = await bpPage.locator(".site-header__row > *").all();
    const visibleBoxes = [];
    for (const el of headerChildren) {
      const isVisible = await el.isVisible();
      if (!isVisible) continue;
      const cls = await el.getAttribute("class") || "";
      const box = await el.boundingBox();
      if (box) visibleBoxes.push({ cls, box });
    }

    // Check each visible element is within viewport
    const clientWidth = await bpPage.evaluate(() => document.documentElement.clientWidth);
    for (const item of visibleBoxes) {
      check(`${bp.label} header: ${item.cls} left >= 0`, item.box.x >= -1, `x=${item.box.x.toFixed(1)}`);
      check(`${bp.label} header: ${item.cls} right <= clientWidth`, item.box.x + item.box.width <= clientWidth + 1,
        `right=${(item.box.x+item.box.width).toFixed(1)}, clientWidth=${clientWidth}`);
    }

    // Check no overlap between visible elements
    let hasOverlap = false;
    for (let i = 0; i < visibleBoxes.length; i++) {
      for (let j = i + 1; j < visibleBoxes.length; j++) {
        const a = visibleBoxes[i];
        const b = visibleBoxes[j];
        const overlapX = a.box.x < b.box.x + b.box.width && a.box.x + a.box.width > b.box.x;
        if (overlapX) {
          hasOverlap = true;
          check(`${bp.label} header: нет перекрытия ${a.cls} / ${b.cls}`, false,
            `${a.cls}(x=${a.box.x.toFixed(0)},r=${(a.box.x+a.box.width).toFixed(0)}) vs ${b.cls}(x=${b.box.x.toFixed(0)},r=${(b.box.x+b.box.width).toFixed(0)})`);
        }
      }
    }
    if (!hasOverlap) {
      check(`${bp.label} header: нет перекрытий`, true);
    }

    // Check header elements don't cause overflow
    const headerRow = await bpPage.locator(".site-header__row").boundingBox();
    const headerOverflow = headerRow && (headerRow.x + headerRow.width) <= clientWidth + 1;
    check(`${bp.label} header: header row в пределах viewport`, headerOverflow,
      `header.right=${headerRow ? (headerRow.x+headerRow.width).toFixed(1) : 'N/A'}, clientWidth=${clientWidth}`);

    // Desktop: header order logo → nav → support → lang → auth
    if (bp.width >= 1024) {
      const orderOk = await bpPage.evaluate(() => {
        const logo = document.querySelector(".site-header .logo, .site-header__logo");
        const nav = document.querySelector(".site-header .nav");
        const support = document.querySelector(".site-header .support, .site-header__support");
        const lang = document.querySelector(".site-header .lang");
        const auth = document.querySelector(".site-header .auth-link");
        const els = [logo, nav, support, lang, auth].filter(Boolean);
        if (els.length < 2) return true;
        for (let i = 1; i < els.length; i++) {
          if (els[i - 1].getBoundingClientRect().right > els[i].getBoundingClientRect().x + 2) return false;
        }
        return true;
      });
      check(`${bp.label} header: порядок logo → nav → support → lang → auth`, orderOk);
    }

    // Mobile/tablet: auth-link скрыт, вход через .mobile-menu__auth
    if (bp.width <= 1023) {
      const authHidden = !(await bpPage.locator(".site-header .auth-link").isVisible());
      check(`${bp.label} header: auth-link скрыт (вход через меню)`, authHidden);
      const mobileMenuAuthExists = await bpPage.locator(".mobile-menu__auth").count() > 0;
      check(`${bp.label} header: .mobile-menu__auth существует в DOM`, mobileMenuAuthExists);
    }

    // Check lang links are single-line
    const langLinks = await bpPage.locator(".site-header .lang a").all();
    for (const link of langLinks) {
      const isVisible = await link.isVisible();
      if (!isVisible) continue;
      const text = await link.textContent();
      const isSingleLine = await link.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = range.getClientRects();
        if (rects.length === 0) return true;
        const firstHeight = rects[0].height;
        for (let i = 1; i < rects.length; i++) {
          if (Math.abs(rects[i].height - firstHeight) > 2) return false;
        }
        return rects.length <= 2;
      });
      check(`${bp.label} header: lang link "${text?.trim()}" на одной строке`, isSingleLine);
    }

    // Screenshot for evidence (only 1440 and 320)
    if (bp.width === 1440 || bp.width === 320) {
      await bpPage.screenshot({ path: path.join(TMP, `header-${bp.label}.png`), fullPage: false });
    }

    await bpContext.close();
  }

  check("desktop: нет JS page errors", errors.length === 0, errors.join(" | "));

  await page.setViewportSize({ width: 390, height: 844 });
  for (const step of steps) {
    await page.goto(`${BASE}${step.path}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(step.selector, { timeout: 15000 });
    await page.waitForTimeout(500);

    await page.screenshot({ path: path.join(TMP, `final-mobile-${step.name}.png`), fullPage: true });
    check(`mobile ${step.name}: screenshot сохранён`, await fs.access(path.join(TMP, `final-mobile-${step.name}.png`)).then(() => true, () => false));

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    check(`mobile ${step.name}: нет horizontal overflow`, overflow);

    const ctaVisible = await page.locator(".wizard-edge--next, .occasion-option, .style-option, .story-generate, .pay, .wizard-nav__next").evaluateAll((elements) => elements.some((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    }));
    check(`mobile ${step.name}: CTA/next виден`, ctaVisible);

    if (step.name === "occasion") {
      const authLinkVisible = await page.locator(".auth-link").isVisible();
      const mobileMenuAuthExists = await page.locator(".mobile-menu__auth").count() > 0;
      check(`mobile ${step.name}: вход в кабинет доступен`, authLinkVisible || mobileMenuAuthExists);
      const occasionStage = await page.locator(".occasion-stage").boundingBox();
      check(`mobile ${step.name}: occasion-stage width > 300`, occasionStage && occasionStage.width > 300, occasionStage ? `width=${occasionStage.width}` : "not found");
    }

    if (step.name === "heroes") {
      const photoSlots = await page.locator(".photo-slot").all();
      let allSlotsVisible = true;
      for (const slot of photoSlots) {
        const box = await slot.boundingBox();
        if (!box || box.width === 0) {
          allSlotsVisible = false;
          break;
        }
      }
      check(`mobile ${step.name}: photo slots width > 0`, allSlotsVisible);
    }

    if (step.name === "preview") {
      const cover = await page.locator(".book-page").boundingBox();
      check(`mobile ${step.name}: preview cover width > 0`, cover && cover.width > 0, cover ? `width=${cover.width}` : "not found");
    }
  }

  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const locale of ["en", "zh"]) {
    await page.goto(`${BASE}/${locale}/create/occasion?${QUERY}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".occasion-selector", { timeout: 15000 });
    await page.waitForTimeout(500);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    check(`${locale} occasion: нет horizontal overflow`, overflow);

    const h1Visible = await page.locator("h1").first().isVisible();
    check(`${locale} occasion: title виден`, h1Visible);

    const stepsCount = await page.locator(".steps__item").count();
    check(`${locale} occasion: 5 steps видны`, stepsCount === 5);

    await page.screenshot({ path: path.join(TMP, `final-${locale}-occasion.png`), fullPage: true });
    check(`${locale} occasion: screenshot сохранён`, await fs.access(path.join(TMP, `final-${locale}-occasion.png`)).then(() => true, () => false));

    await page.goto(`${BASE}/${locale}/preview?${QUERY}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".book-spread", { timeout: 15000 });
    await page.waitForTimeout(500);

    const previewOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    check(`${locale} preview: нет horizontal overflow`, previewOverflow);

    const previewH1 = await page.locator("h1").first().isVisible();
    check(`${locale} preview: title виден`, previewH1);

    const previewSteps = await page.locator(".steps__item").count();
    check(`${locale} preview: 5 steps видны`, previewSteps === 5);

    await page.screenshot({ path: path.join(TMP, `final-${locale}-preview.png`), fullPage: true });
    check(`${locale} preview: screenshot сохранён`, await fs.access(path.join(TMP, `final-${locale}-preview.png`)).then(() => true, () => false));
  }

  const reducedMotionContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
  const reducedMotionPage = await reducedMotionContext.newPage();
  const reducedMotionErrors = [];
  reducedMotionPage.on("pageerror", (error) => reducedMotionErrors.push(error.message));

  await reducedMotionPage.goto(`${BASE}/create/occasion?${QUERY}`, { waitUntil: "domcontentloaded" });
  await reducedMotionPage.waitForSelector(".occasion-selector", { timeout: 15000 });
  await reducedMotionPage.waitForTimeout(500);

  const stageVisible = await reducedMotionPage.locator(".occasion-stage").isVisible();
  check("reducedMotion: stage виден", stageVisible);

  const lenisCheck = await reducedMotionPage.evaluate(() => {
    return typeof window.lenis === "undefined" || window.lenis === null;
  });
  check("reducedMotion: Lenis не создаётся дополнительно", lenisCheck);

  check("reducedMotion: нет page errors", reducedMotionErrors.length === 0, reducedMotionErrors.join(" | "));

  await reducedMotionContext.close();
} finally {
  await browser.close();
  const { db } = await import("../src/lib/db.ts");
  await db.user.delete({ where: { email: EMAIL } }).catch(() => {});
  await db.$disconnect();
  const mailDir = path.resolve(".data/mail-outbox");
  const mailFiles = await fs.readdir(mailDir).catch(() => []);
  for (const file of mailFiles.filter((name) => name.startsWith("login-"))) {
    const data = JSON.parse(await fs.readFile(path.join(mailDir, file), "utf8"));
    if (data.to === EMAIL) {
      await fs.unlink(path.join(mailDir, file)).catch(() => {});
    }
  }
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n=== ${results.length - failed}/${results.length} PASS ===`);
if (failed > 0) process.exit(1);
