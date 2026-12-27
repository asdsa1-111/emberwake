import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const gameFile = path.resolve(here, '..', 'index.html');
const shots = path.join(here, 'shots');
fs.mkdirSync(shots, { recursive: true });
const fileUrl = pathToFileURL(gameFile).href;

const results = [];
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail: String(detail) });
  console.log((cond ? 'PASS' : 'FAIL') + ' | ' + name + (detail !== '' ? ' | ' + detail : ''));
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'zh-CN' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const snap = () => page.evaluate(() => window.__emberwake.snapshot);

await page.goto(fileUrl);
await page.waitForFunction(() => window.__emberwake && window.__emberwake.snapshot, null, { timeout: 10000 });
await page.click('#start-btn');
// let the tutorial warm mote arrive
await page.waitForFunction(() => window.__emberwake.snapshot.score > 0, null, { timeout: 9000 });

function segmentClearance(s, tx, ty, cur) {
  const px = s.player.x, py = s.player.y;
  const vx = tx - px, vy = ty - py;
  const len2 = vx * vx + vy * vy || 1;
  let minD = Infinity;
  for (const m of s.motes) {
    if (m.kind === 'prism' || m.kind === cur || m.age < 0.15) continue;
    const t = Math.max(0, Math.min(1, ((m.x - px) * vx + (m.y - py) * vy) / len2));
    const d = Math.hypot(m.x - (px + vx * t), m.y - (py + vy * t));
    if (d < minD) minD = d;
  }
  return minD;
}

const runStart = Date.now();
const DURATION = 56000;
let prevWake = 0, prevTide = '', prevHits = 0, prevScore = 0;
let gotWakeShot = false, gotTideShot = false, gotPrismShot = false, gotCoolShot = false;
let lastToggle = 0;
let survived = true;
let endSnap = null;
let maxComboSeen = 0;
const events = [];

while (Date.now() - runStart < DURATION) {
  const s = await snap();
  if (s.state !== 'playing') { survived = false; endSnap = s; break; }
  maxComboSeen = Math.max(maxComboSeen, s.combo);
  const S = s.view.s, w = s.view.w, h = s.view.h;
  const cur = s.phase === 0 ? 'warm' : 'cool';

  if (s.stats.wakes > prevWake) {
    prevWake = s.stats.wakes;
    events.push({ t: ((Date.now() - runStart) / 1000).toFixed(1), type: 'wake', combo: s.combo });
    if (!gotWakeShot) {
      await sleep(70);
      await page.screenshot({ path: path.join(shots, '20-wake.png') });
      gotWakeShot = true;
    }
  }
  if (s.tide !== prevTide) {
    if (prevTide !== '') {
      events.push({ t: ((Date.now() - runStart) / 1000).toFixed(1), type: 'tide', tide: s.tide });
      if (!gotTideShot) {
        await sleep(180);
        await page.screenshot({ path: path.join(shots, '21-tide.png') });
        gotTideShot = true;
      }
    }
    prevTide = s.tide;
  }
  if (s.stats.hits > prevHits) {
    events.push({ t: ((Date.now() - runStart) / 1000).toFixed(1), type: 'hit', lives: s.lives });
    prevHits = s.stats.hits;
  }
  if (s.score !== prevScore) prevScore = s.score;
  const prism = s.motes.find(m => m.kind === 'prism' && m.age > 0.5 && m.x > 0 && m.x < w && m.y > 0 && m.y < h);
  if (prism && !gotPrismShot) {
    await page.screenshot({ path: path.join(shots, '22-prism.png') });
    gotPrismShot = true;
    events.push({ t: ((Date.now() - runStart) / 1000).toFixed(1), type: 'prism-on-screen' });
  }
  if (s.phase === 1 && !gotCoolShot && s.motes.length > 5) {
    await page.screenshot({ path: path.join(shots, '23-cool-busy.png') });
    gotCoolShot = true;
  }

  // --- decide input ---
  const hazards = s.motes.filter(m => m.kind !== 'prism' && m.kind !== cur && m.age > 0.15);
  // 1) local evasion: nearest hazard too close
  let near = null, nd = Infinity;
  for (const m of hazards) {
    const d = dist(m, s.player);
    if (d < nd) { nd = d; near = m; }
  }
  let tx = null, ty = null;
  if (near && nd < 86 * S) {
    let rx = 0, ry = 0;
    for (const m of hazards) {
      const dx = s.player.x - m.x, dy = s.player.y - m.y;
      const d = Math.hypot(dx, dy) || 1;
      const wgt = Math.max(0, 1 - d / (150 * S));
      rx += dx / d * wgt; ry += dy / d * wgt;
    }
    // bias away from walls a bit
    rx += (w - 2 * s.player.x) / w * 0.4;
    ry += (h - 2 * s.player.y) / h * 0.4;
    const l = Math.hypot(rx, ry) || 1;
    tx = s.player.x + rx / l * 220; ty = s.player.y + ry / l * 220;
  } else {
    const good = s.motes
      .filter(m => m.kind === 'prism' || m.kind === cur)
      .filter(m => m.age > 0.22 && m.x > -10 && m.x < w + 10 && m.y > -10 && m.y < h + 10)
      .map(m => ({ m, d: dist(m, s.player), cl: segmentClearance(s, m.x, m.y, cur) }));
    good.sort((a, b) => {
      const safeA = a.cl > 52 * S ? 0 : 1, safeB = b.cl > 52 * S ? 0 : 1;
      if (safeA !== safeB) return safeA - safeB;
      return a.d - b.d;
    });
    if (good.length) {
      tx = good[0].m.x; ty = good[0].m.y;
    } else {
      // look for any mote and switch if it is safe to do so
      const rest = s.motes
        .filter(m => m.age > 0.25 && m.x > -10 && m.x < w + 10 && m.y > -10 && m.y < h + 10)
        .sort((a, b) => dist(a, s.player) - dist(b, s.player));
      const t = rest[0];
      if (t) {
        if (t.kind !== 'prism' && t.kind !== cur && Date.now() - lastToggle > 500) {
          // toggling turns all current-color motes within the near field into hazards
          let currentNear = 0;
          for (const m of s.motes) {
            if ((m.kind === cur) && m.age > 0.15 && dist(m, s.player) < 78 * S) currentNear++;
          }
          if (currentNear === 0) {
            await page.keyboard.press('Space');
            lastToggle = Date.now();
            await sleep(30);
            continue;
          }
        }
        tx = t.x; ty = t.y;
      }
    }
  }

  if (tx !== null) {
    // keep the cursor out of the DOM button zones
    if (tx > w - 110 && ty < 105) ty = 112;
    if (tx > w - 115 && ty > h - 115) tx = w - 125;
    tx = Math.max(2, Math.min(w - 3, tx));
    ty = Math.max(2, Math.min(h - 3, ty));
    await page.mouse.move(tx, ty);
  }
  await sleep(30);
}

endSnap = endSnap || await snap();
console.log('\nlong run events:', JSON.stringify(events));
console.log('end snapshot:', JSON.stringify({
  state: endSnap.state, score: endSnap.score, best: endSnap.best, lives: endSnap.lives,
  elapsed: Number(endSnap.elapsed.toFixed(1)), tide: endSnap.tide, stats: endSnap.stats
}));
check('survived 56s of autonomous play', survived && endSnap.state === 'playing', `state=${endSnap.state} elapsed=${endSnap.elapsed.toFixed(1)}s`);
check('reached 10+ combo and triggered Wake', endSnap.stats.wakes >= 1 && maxComboSeen >= 10, `wakes=${endSnap.stats.wakes} maxCombo=${maxComboSeen}`);
check('tide advanced past Tide I', endSnap.elapsed >= 18 && endSnap.tide !== '潮汐 I', endSnap.tide + ' @ ' + endSnap.elapsed.toFixed(1) + 's');
check('prism motes spawn', endSnap.stats.prismSpawns >= 1, 'spawns=' + endSnap.stats.prismSpawns + ' collected=' + endSnap.stats.prismCollected);
check('score grew substantially', endSnap.score >= 200, 'score=' + endSnap.score + ' collected=' + endSnap.stats.collected);
check('wake screenshot captured', gotWakeShot);
check('tide screenshot captured', gotTideShot);
check('prism screenshot captured', gotPrismShot);
check('cool-phase screenshot captured', gotCoolShot);
check('no JS errors during long run', errors.length === 0, JSON.stringify(errors));
await page.screenshot({ path: path.join(shots, '24-longrun-end.png') });

await browser.close();
const failed = results.filter(r => !r.pass);
fs.writeFileSync(path.join(here, 'longrun-report.json'), JSON.stringify({ total: results.length, failed: failed.length, results, events, end: { state: endSnap.state, score: endSnap.score, elapsed: endSnap.elapsed, tide: endSnap.tide, stats: endSnap.stats } }, null, 2));
console.log(`\nchecks: ${results.length}, failed: ${failed.length}`);
process.exit(failed.length ? 1 : 0);
