import { chromium } from 'playwright';

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet',  width: 768,  height: 1024 },
  { name: 'mobile',  width: 390,  height: 844 },
];

const cssContent = `
.pt-account-page { min-height: 100vh; overflow: clip; background: #141a30; color: #f3eadb; font-family: sans-serif; }
.pt-account-header { position: relative; height: 88px; padding: 0 64px; border-bottom: 1px solid rgb(243 234 219 / 0.18); background: #141a30; color: #f3eadb; display: flex; align-items: center; justify-content: space-between; }
@media (max-width: 767px) { .pt-account-header { height: 64px; padding: 0 20px; } }
.pt-account-empty { min-height: calc(100dvh - 88px); display: grid; place-items: center; overflow: hidden; background: #141a30; color: #f3eadb; }
@media (max-width: 767px) { .pt-account-empty { min-height: calc(100dvh - 64px); } }
.pt-account-empty__content { max-width: 960px; padding: 64px 24px; text-align: center; }
.pt-account-empty__title { margin-top: 24px; font: 400 72px/1.05 serif; letter-spacing: 0; }
.pt-account-empty__text { margin: 24px auto 0; color: rgb(243 234 219 / 0.76); font-size: 16px; }
.pt-account-overline { margin: 0; font-size: 13px; letter-spacing: 0.12em; text-transform: uppercase; }
.pt-account-create { display: flex; align-items: center; justify-content: center; gap: 16px; width: 209px; min-height: 64px; margin: 40px auto 0; padding: 16px 28px; background: #e0522d; color: #f3eadb; font-size: 15px; text-decoration: none; border-radius: 0; cursor: pointer; border: none; }
`;

const html = `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${cssContent}</style></head><body><div class="page" style="min-height:100vh;display:flex;flex-direction:column;"><div class="pt-account-page"><header class="pt-account-header"><a class="pt-account-logo" href="/" style="color:inherit;font:400 26px/32px serif;text-decoration:none;">PanelTale</a><div style="display:flex;gap:32px;align-items:center;"><a href="/account" style="color:rgb(243 234 219 / 0.6);font-size:13px;text-decoration:none;">RU</a><button type="button" class="btn btn--on-ink pt-account-logout" style="min-width:82px;min-height:46px;padding:10px 20px;border:1px solid #f3eadb;background:transparent;color:inherit;font-size:13px;cursor:pointer;border-radius:0;">Выйти</button></div></header><main class="pt-account-empty"><img class="pt-account-empty__image" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1600' height='1000'%3E%3Crect fill='%23141a30' width='1600' height='1000'/%3E%3C/svg%3E" alt="" width="1600" height="1000"/><div class="pt-account-empty__content"><p class="pt-account-overline">Ваши заказы</p><h1 class="pt-account-empty__title">Здесь появятся ваши комиксы</h1><a class="pt-account-create" href="/create/occasion"><span aria-hidden="true">+</span>Создать комикс</a></div></main></div></div></body></html>`;

async function checkViewport(name, vp) {
  const ctx = await chromium.launch({ args: ['--disable-gpu'] });
  const pg = await ctx.newPage();
  
  // Load page with custom HTML simulating the account empty state
  await pg.setContent(html, { waitUntil: 'networkidle' });
  await pg.setViewportSize(vp);
  await pg.waitForTimeout(300);
  
  const result = await pg.evaluate(() => {
    const pageEl = document.querySelector('.pt-account-page');
    const header = document.querySelector('.pt-account-header');
    const empty = document.querySelector('.pt-account-empty');
    
    const pageStyles = getComputedStyle(pageEl);
    const headerStyles = getComputedStyle(header);
    const emptyStyles = getComputedStyle(empty);
    
    const scrollHeight = document.documentElement.scrollHeight;
    const clientHeight = document.documentElement.clientHeight;
    const bodyScrollHeight = document.body.scrollHeight;
    const bodyClientHeight = document.body.clientHeight;
    
    return {
      viewportWidth: vp.width,
      viewportHeight: vp.height,
      dvh: vp.height,
      headerHeight: parseFloat(headerStyles.height),
      emptyMinHeightComputed: emptyStyles.minHeight,
      emptyMinHeightPixels: parseFloat(emptyStyles.minHeight),
      docScrollHeight: scrollHeight,
      docClientHeight: clientHeight,
      bodyScrollHeight,
      bodyClientHeight,
      noScroll: scrollHeight <= clientHeight + 2, // small tolerance for rounding
      bodyNoScroll: bodyScrollHeight <= bodyClientHeight + 2,
    };
  });
  
  await ctx.close();
  console.log(`\n=== ${name} (${vp.width}x${vp.height}) ===`);
  console.log(`  Header height:        ${result.headerHeight}px`);
  console.log(`  Empty min-height:     ${result.emptyMinHeightComputed} (${result.emptyMinHeightPixels.toFixed(1)}px)`);
  console.log(`  doc.scrollHeight:     ${result.docScrollHeight}px`);
  console.log(`  doc.clientHeight:     ${result.docClientHeight}px`);
  console.log(`  BODY.scrollHeight:    ${result.bodyScrollHeight}px`);
  console.log(`  BODY.clientHeight:    ${result.bodyClientHeight}px`);
  console.log(`  No vertical scroll:   ${result.noScroll ? 'YES ✓' : 'NO ✗'}`);
  console.log(`  Body no scroll:       ${result.bodyNoScroll ? 'YES ✓' : 'NO ✗'}`);
  console.log(`  Total (header+empty): ${(result.headerHeight + result.emptyMinHeightPixels).toFixed(1)}px`);
  
  return result;
}

(async () => {
  console.log('Checking /account empty state layout at three viewports...');
  console.log('CSS changes: vh → dvh, fixed 936px → calc(100dvh - headerHeight)');
  
  for (const vp of VIEWPORTS) {
    try {
      await checkViewport(vp.name, vp);
    } catch (err) {
      console.error(`FAIL ${vp.name}:`, err.message);
    }
  }
  
  console.log('\nDone.');
})();
