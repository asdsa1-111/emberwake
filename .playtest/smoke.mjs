import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const gameFile = path.resolve(here, '..', 'index.html');
const shots = path.join(here, 'shots');
fs.mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'zh-CN' });
const page = await context.newPage();
const errors = [];
const reqs = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('request', r => reqs.push(r.url()));

await page.goto(pathToFileURL(gameFile).href);
await page.waitForTimeout(1000);
console.log('menu snapshot:', JSON.stringify(await page.evaluate(() => {
  const s = window.__emberwake.snapshot;
  return { state: s.state, view: s.view, best: s.best, hint: s.hint };
})));
await page.screenshot({ path: path.join(shots, 'smoke-menu.png') });
console.log('errors after menu:', errors);
console.log('requests:', reqs);

await page.click('#start-btn');
await page.waitForTimeout(1200);
console.log('playing snapshot:', JSON.stringify(await page.evaluate(() => {
  const s = window.__emberwake.snapshot;
  return { state: s.state, score: s.score, lives: s.lives, player: s.player, motes: s.motes.length, hint: s.hint };
})));
await page.screenshot({ path: path.join(shots, 'smoke-playing.png') });
console.log('errors after start:', errors);
await browser.close();
