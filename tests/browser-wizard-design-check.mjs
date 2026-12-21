import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import path from "node:path";
import { resolve } from "node:path";
const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");

const BASE = process.env.BASE_URL || "http://localhost:3000";
const EXE = `${process.env.USERPROFILE}/AppData/Local/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-win64/chrome-headless-shell.exe`;
const EMAIL = `wizard-design-${Date.now()}@example.com`;
const TMP = path.resolve("tests/.tmp/figma-wizard");
const QUERY = "o=valentines&s=superhero&p=20&f=digital";
const results = [];

const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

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
  await page.locator("button[type=submit]").click();
  await page.waitForSelector("text=/письмо|отправили/i", { timeout: 15000 });
  const loginUrl = await lastLoginUrl(EMAIL);
  await page.goto(loginUrl, { waitUntil: "domcontentloaded" });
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
          innerH: window.innerHeight,
          docScroll: document.documentElement.scrollHeight,
          wizardBottom: rect.bottom,
          wizardClient: wizard.clientHeight,
          wizardScroll: wizard.scrollHeight,
          wizardOverflowY: getComputedStyle(wizard).overflowY,
          mainOverflowY: getComputedStyle(main).overflowY,
          mainClient: main.clientHeight,
          mainScroll: main.scrollHeight,
        };
      });
      const detail = `doc=${fit.docScroll}/${fit.innerH}, wizard bottom=${fit.wizardBottom.toFixed(1)} client=${fit.wizardClient} scroll=${fit.wizardScroll}`;
      check(`${label}: document.scrollHeight <= innerHeight+1`, fit.docScroll <= fit.innerH + 1, detail);
      check(`${label}: wizard.bottom <= innerHeight+1`, fit.wizardBottom <= fit.innerH + 1, detail);
      check(`${label}: wizard.clientHeight <= innerHeight+1`, fit.wizardClient <= fit.innerH + 1, detail);
      check(`${label}: wizard.scrollHeight <= clientHeight+1 (нет внутреннего scroll)`, fit.wizardScroll <= fit.wizardClient + 1, detail);
      check(`${label}: main.scrollHeight <= clientHeight+1`, fit.mainScroll <= fit.mainClient + 1, `main scroll=${fit.mainScroll} client=${fit.mainClient}`);
      check(`${label}: overflowY visible на wizard/main (без маскировки)`, fit.wizardOverflowY === "visible" && fit.mainOverflowY === "visible", `wizard=${fit.wizardOverflowY}, main=${fit.mainOverflowY}`);

      const critical = await page.evaluate((selectors) => {
        const innerH = window.innerHeight;
        return selectors.map((sel) => {
          const el = document.querySelector(sel);
          if (!el) return { sel, found: false };
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          const visible = rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
          const x = Math.min(Math.max(rect.x + rect.width / 2, 1), window.innerWidth - 1);
          const y = Math.min(rect.bottom - 3, innerH - 1);
          const hit = y >= 0 ? document.elementFromPoint(x, y) : null;
          const hitOk = hit === el || (hit && el.contains(hit));
          return { sel, found: true, visible, bottom: rect.bottom, top: rect.top, hitOk, limit: innerH - 8 };
        });
      }, step.critical);
      let maxBottom = 0;
      for (const c of critical) {
        if (!c.found) {
          check(`${label}: ${c.sel} найден`, false);
          continue;
        }
        maxBottom = Math.max(maxBottom, c.bottom);
        check(`${label}: ${c.sel} виден`, c.visible);
        check(`${label}: ${c.sel} bottom <= innerHeight-8`, c.bottom <= c.limit, `bottom=${c.bottom.toFixed(1)}, limit=${c.limit}`);
        check(`${label}: ${c.sel} доступен внизу (hit-test, не обрезан)`, c.hitOk, `bottom=${c.bottom.toFixed(1)}`);
      }
      fitReport.push({ step: step.name, vp: `${vp.width}x${vp.height}`, doc: fit.docScroll, innerH: fit.innerH, wizardClient: fit.wizardClient, wizardScroll: fit.wizardScroll, wizardBottom: +fit.wizardBottom.toFixed(1), criticalBottom: +maxBottom.toFixed(1), slack: +(fit.innerH - 8 - maxBottom).toFixed(1) });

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
          let expectedX, expectedWidth;
          switch (step.name) {
            case "occasion":
              expectedX = 872;
              expectedWidth = 504;
              break;
            case "style":
              expectedX = 608;
              expectedWidth = 768;
              break;
            case "heroes":
              expectedX = 572;
              expectedWidth = 804;
              break;
            case "story":
              expectedX = 608;
              expectedWidth = 768;
              break;
            case "preview":
              expectedX = 896;
              expectedWidth = 480;
              break;
          }
          check(`${label}: x ≈ ${expectedX} (±2)`, approxEqual(box.x, expectedX), `actual=${box.x.toFixed(1)}`);
          check(`${label}: width ≈ ${expectedWidth} (±2)`, approxEqual(box.width, expectedWidth), `actual=${box.width.toFixed(1)}`);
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
        check(`${label}: aspect ratio ≈ 3/2`, approxEqual(containment.aspect, 3 / 2, 0.05), `actual=${containment.aspect.toFixed(3)}`);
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
    console.log(`${row.step} ${row.vp}: doc=${row.doc}/${row.innerH} wizard client=${row.wizardClient} scroll=${row.wizardScroll} bottom=${row.wizardBottom} criticalBottom=${row.criticalBottom} slack=${row.slack}`);
  }
  const worst = fitReport.filter((r) => r.vp === "1366x768").sort((a, b) => a.slack - b.slack)[0];
  console.log(`tightest 1366x768 step: ${worst.step} (slack=${worst.slack})`);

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

    // Desktop: auth-link left of nav (only if nav is visible)
    if (bp.width >= 1024) {
      const authBox = await bpPage.locator(".site-header .auth-link").boundingBox();
      const navBox = await bpPage.locator(".site-header .nav").boundingBox();
      if (authBox && navBox) {
        check(`${bp.label} header: auth-link слева от nav`, authBox.x + authBox.width < navBox.x + 2,
          `auth.right=${(authBox.x+authBox.width).toFixed(1)}, nav.x=${navBox.x.toFixed(1)}`);
      } else if (authBox && !navBox) {
        check(`${bp.label} header: nav скрыт (mobile layout)`, true);
      }
    }

    // Mobile: auth-link visible
    if (bp.width <= 768) {
      const authVisible = await bpPage.locator(".site-header .auth-link").isVisible();
      check(`${bp.label} header: auth-link виден`, authVisible);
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
      check(`mobile ${step.name}: .auth-link visible (auth user)`, authLinkVisible);
      const authText = await page.locator(".auth-link").textContent();
      check(`mobile ${step.name}: .auth-link text is "Кабинет"`, authText?.trim() === "Кабинет", `actual="${authText?.trim()}"`);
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
