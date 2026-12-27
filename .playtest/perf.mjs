import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const fileUrl = pathToFileURL(path.resolve(here, '..', 'index.html')).href;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const snap = page => page.evaluate(() => window.__emberwake.snapshot);

async function measureFps(page, ms) {
  return await page.evaluate(ms => new Promise(resolve => {
    let frames = 0;
    const t0 = performance.now();
    function loop(t) {
      frames++;
      if (t - t0 < ms) requestAnimationFrame(loop);
      else resolve({ fps: +(frames / ((t - t0) / 1000)).toFixed(1), frames, ms: Math.round(t - t0) });
    }
    requestAnimationFrame(loop);
  }), ms);
}

const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'zh-CN' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

await page.goto(fileUrl);
await page.waitForFunction(() => window.__emberwake && window.__emberwake.snapshot, null, { timeout: 10000 });
await page.click('#start-btn');
await sleep(900);

const fpsIdle = await measureFps(page, 3000);
console.log('1280x720 light play fps:', JSON.stringify(fpsIdle));

// busy play: steer toward matching motes for 10s while counting rAF
await page.evaluate(() => {
  window.__frameCount = 0;
  (function loop() { window.__frameCount++; requestAnimationFrame(loop); })();
});
const t0 = Date.now();
let lastToggle = 0;
while (Date.now() - t0 < 10000) {
  const s = await snap(page);
  if (s.state !== 'playing') break;
  const cur = s.phase === 0 ? 'warm' : 'cool';
  const good = s.motes.filter(m => m.age > 0.22 && (m.kind === 'prism' || m.kind === cur)).sort((a, b) => dist(a, s.player) - dist(b, s.player));
  let target = good[0];
  if (!target && s.motes.length && Date.now() - lastToggle > 400) {
    const rest = s.motes.slice().sort((a, b) => dist(a, s.player) - dist(b, s.player));
    if (rest[0] && rest[0].kind !== cur && rest[0].kind !== 'prism') {
      await page.keyboard.press('Space');
      lastToggle = Date.now();
    }
    target = rest[0];
  }
  if (target) await page.mouse.move(Math.max(2, Math.min(s.view.w - 3, target.x)), Math.max(2, Math.min(s.view.h - 3, target.y)));
  await sleep(32);
}
const frames = await page.evaluate(() => window.__frameCount);
const sAfter = await snap(page);
console.log('1280x720 busy 10s fps:', (frames / 10).toFixed(1), 'state:', sAfter.state, 'score:', sAfter.score, 'motes:', sAfter.motes.length, 'particles:', sAfter.particles);

await page.setViewportSize({ width: 1920, height: 1080 });
await sleep(500);
const fpsBig = await measureFps(page, 3000);
console.log('1920x1080 light play fps:', JSON.stringify(fpsBig));

const mem = await page.evaluate(() => (performance.memory ? { usedMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) } : null));
console.log('js heap:', JSON.stringify(mem));
console.log('errors:', JSON.stringify(errors));
await browser.close();
if (errors.length) process.exit(1);
