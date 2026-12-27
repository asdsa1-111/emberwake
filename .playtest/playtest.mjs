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
function section(title) { console.log('\n=== ' + title + ' ==='); }
const snap = page => page.evaluate(() => window.__emberwake.snapshot);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------------- input bots (real mouse / keyboard only) ----------------
function pickTarget(s) {
  const cur = s.phase === 0 ? 'warm' : 'cool';
  const inView = m => m.age > 0.22 && m.x > -10 && m.x < s.view.w + 10 && m.y > -10 && m.y < s.view.h + 10;
  const ms = s.motes.filter(inView);
  const good = ms.filter(m => m.kind === 'prism' || m.kind === cur).sort((a, b) => dist(a, s.player) - dist(b, s.player));
  return { cur, good, ms };
}

async function collectBot(page, opts = {}) {
  const durationMs = opts.durationMs ?? 25000;
  const stopScore = opts.stopScore ?? Infinity;
  const t0 = Date.now();
  let lastToggle = 0, prevScore = -1, lastScoreAt = 0, maxCombo = 0, maxScore = 0;
  let shotTaken = false;
  while (Date.now() - t0 < durationMs) {
    const s = await snap(page);
    if (s.state !== 'playing') break;
    maxCombo = Math.max(maxCombo, s.combo);
    maxScore = Math.max(maxScore, s.score);
    if (s.score !== prevScore) { prevScore = s.score; lastScoreAt = Date.now(); }
    if (s.score >= stopScore) break;
    if (opts.shotOnCollect && !shotTaken && s.score > 0 && s.popups > 0 && Date.now() - lastScoreAt < 300) {
      await page.screenshot({ path: path.join(shots, opts.shotOnCollect) });
      shotTaken = true;
    }
    const { cur, good, ms } = pickTarget(s);
    let target = good[0];
    if (!target) {
      const rest = ms.slice().sort((a, b) => dist(a, s.player) - dist(b, s.player));
      target = rest[0];
      if (target && target.kind !== cur && target.kind !== 'prism' && Date.now() - lastToggle > 400) {
        await page.keyboard.press('Space');
        lastToggle = Date.now();
        await sleep(40);
      }
    }
    if (target) {
      // dodge: if a mismatched mote is very close, steer away first
      const S = s.view.s;
      let closeHazard = null, cd = Infinity;
      for (const m of s.motes) {
        if (m.kind === 'prism' || m.kind === cur) continue;
        const d = dist(m, s.player);
        if (d < cd) { cd = d; closeHazard = m; }
      }
      let tx = target.x, ty = target.y;
      if (closeHazard && cd < 78 * S) {
        const ax = s.player.x - closeHazard.x, ay = s.player.y - closeHazard.y;
        const l = Math.hypot(ax, ay) || 1;
        tx = s.player.x + ax / l * 180;
        ty = s.player.y + ay / l * 180;
      }
      tx = Math.max(2, Math.min(s.view.w - 3, tx));
      ty = Math.max(2, Math.min(s.view.h - 3, ty));
      await page.mouse.move(tx, ty);
    }
    await sleep(35);
  }
  return { maxCombo, maxScore, end: await snap(page), shotTaken };
}

async function dieBot(page, timeoutMs = 90000, hitShotName = '06a-hit.png') {
  const t0 = Date.now();
  let prevHits = (await snap(page)).stats.hits;
  let hitShot = false;
  while (Date.now() - t0 < timeoutMs) {
    const s = await snap(page);
    if (s.state !== 'playing') return { end: s, ms: Date.now() - t0 };
    if (s.stats.hits > prevHits) {
      prevHits = s.stats.hits;
      if (!hitShot && hitShotName) { hitShot = true; await page.screenshot({ path: path.join(shots, hitShotName) }); }
    }
    const cur = s.phase === 0 ? 'warm' : 'cool';
    const bad = s.motes
      .filter(m => m.kind !== 'prism' && m.kind !== cur && m.age > 0.22 && m.x > -10 && m.x < s.view.w + 10 && m.y > -10 && m.y < s.view.h + 10)
      .sort((a, b) => dist(a, s.player) - dist(b, s.player));
    if (bad[0]) {
      const tx = Math.max(2, Math.min(s.view.w - 3, bad[0].x));
      const ty = Math.max(2, Math.min(s.view.h - 3, bad[0].y));
      await page.mouse.move(tx, ty);
    }
    await sleep(35);
  }
  return { end: await snap(page), ms: Date.now() - t0 };
}

// ---------------- desktop run ----------------
const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'zh-CN' });
const page = await context.newPage();
const errors = [];
const externalRequests = [];
const allRequests = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('request', r => { allRequests.push(r.url()); if (!r.url().startsWith('file:')) externalRequests.push(r.url()); });

section('1. Offline load + menu');
await page.goto(fileUrl);
await page.waitForFunction(() => window.__emberwake && window.__emberwake.snapshot, null, { timeout: 10000 });
await sleep(500);
let s = await snap(page);
check('menu state at load', s.state === 'menu', s.state);
check('score starts at 0', s.score === 0 && (await page.textContent('#score')) === '0');
check('no external requests', externalRequests.length === 0, JSON.stringify(externalRequests));
const menuLayout = await page.evaluate(() => {
  const scr = document.getElementById('start-screen');
  const btn = document.getElementById('start-btn').getBoundingClientRect();
  return { btnBottom: Math.round(btn.bottom), vh: innerHeight, scrollH: scr.scrollHeight, clientH: scr.clientHeight };
});
check('start button visible in 1280x720', menuLayout.btnBottom <= menuLayout.vh, JSON.stringify(menuLayout));
const metaVp = await page.evaluate(() => document.querySelector('meta[name="viewport"]').content);
check('viewport meta allows pinch zoom (no maximum-scale / user-scalable)', !/maximum-scale|user-scalable/i.test(metaVp), metaVp);
check('HUD and phase button are inert + hidden in menu', await page.evaluate(() => {
  const hud = document.getElementById('hud'), ph = document.getElementById('phase-btn');
  return hud.hasAttribute('inert') && ph.hasAttribute('inert') && getComputedStyle(hud).visibility === 'hidden' && getComputedStyle(ph).visibility === 'hidden';
}));
await page.screenshot({ path: path.join(shots, '01-menu-1280.png') });
await page.keyboard.press('Tab');
check('Tab lands on the visible start button only', await page.evaluate(() => document.activeElement && document.activeElement.id === 'start-btn'), await page.evaluate(() => document.activeElement && document.activeElement.id));
check('hidden HUD buttons reject programmatic focus in menu', await page.evaluate(() => {
  const m = document.getElementById('mute-btn');
  m.focus();
  const rejected = document.activeElement !== m;
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
  return rejected;
}));

section('2. Start via mouse + first score');
await page.click('#start-btn');
await sleep(350);
s = await snap(page);
check('click start enters playing', s.state === 'playing', s.state);
check('start screen hidden', await page.locator('#start-screen').isHidden());
check('HUD + phase button interactive while playing', await page.evaluate(() => !document.getElementById('hud').hasAttribute('inert') && !document.getElementById('phase-btn').hasAttribute('inert')));
check('audio context running after start', s.audioState === 'running', String(s.audioState));
await page.waitForFunction(() => window.__emberwake.snapshot.score > 0, null, { timeout: 9000 });
s = await snap(page);
check('idle collect gives first score', s.score >= 10, 'score=' + s.score + ' combo=' + s.combo);
check('DOM score matches state', (await page.textContent('#score')) === String(s.score), await page.textContent('#score'));
check('best follows score', s.best === s.score && (await page.textContent('#best')) === String(s.best));
const lsBest1 = await page.evaluate(() => JSON.parse(localStorage.getItem('emberwake.best.v1')));
check('best persisted to localStorage', lsBest1 === s.best, String(lsBest1));
await page.screenshot({ path: path.join(shots, '02-first-score.png') });
const idleScore = s.score;

section('3. Keyboard controls');
const before = await snap(page);
await page.keyboard.down('ArrowRight');
await sleep(420);
await page.keyboard.up('ArrowRight');
await sleep(120);
let after = await snap(page);
check('ArrowRight moves player right', after.player.x > before.player.x + 15, `${before.player.x.toFixed(0)} -> ${after.player.x.toFixed(0)}`);
await page.keyboard.down('KeyS');
await sleep(300);
await page.keyboard.up('KeyS');
await sleep(100);
const after2 = await snap(page);
check('S key moves player down', after2.player.y > after.player.y + 8, `${after.player.y.toFixed(0)} -> ${after2.player.y.toFixed(0)}`);
await page.keyboard.press('Space');
await sleep(120);
s = await snap(page);
check('Space toggles to cool phase', s.phase === 1 && s.phaseName === '霜', `phase=${s.phase}`);
check('DOM reflects cool phase', (await page.getAttribute('body', 'data-phase')) === 'cool' && (await page.textContent('#phase-char')) === '霜');
await page.screenshot({ path: path.join(shots, '03-cool-phase.png') });
await page.keyboard.press('Space');
await sleep(120);
s = await snap(page);
check('Space toggles back to warm phase', s.phase === 0);

section('4. Pause / mute');
await page.mouse.move(420, 320);
await sleep(120);
s = await snap(page);
check('mouse steering active before pause', s.pointerActive === true, String(s.pointerActive));
await page.keyboard.press('KeyP');
await sleep(150);
s = await snap(page);
check('P pauses', s.state === 'paused' && !(await page.locator('#pause-screen').isHidden()), s.state);
check('HUD inert while paused', await page.evaluate(() => document.getElementById('hud').hasAttribute('inert') && document.getElementById('phase-btn').hasAttribute('inert') && getComputedStyle(document.getElementById('hud')).visibility === 'hidden'));
check('pause clears stale pointer steering', s.pointerActive === false, String(s.pointerActive));
check('pause moves focus to resume button', await page.evaluate(() => document.activeElement && document.activeElement.id === 'resume-btn'), await page.evaluate(() => document.activeElement && document.activeElement.id));
const elapsedAtPause = s.elapsed;
await sleep(400);
s = await snap(page);
check('game time frozen while paused', Math.abs(s.elapsed - elapsedAtPause) < 0.001, `${elapsedAtPause.toFixed(2)} vs ${s.elapsed.toFixed(2)}`);
await page.keyboard.press('Space');
await sleep(200);
s = await snap(page);
check('Space resumes when resume button is focused', s.state === 'playing', s.state);
check('audio resumed after resume', s.audioState === 'running', String(s.audioState));
await page.keyboard.press('KeyP');
await sleep(120);
await page.keyboard.press('KeyP');
await sleep(150);
s = await snap(page);
check('P resumes', s.state === 'playing', s.state);
await page.click('#pause-btn');
await sleep(180);
s = await snap(page);
check('pause button pauses', s.state === 'paused' && !(await page.locator('#pause-screen').isHidden()), s.state);
await page.click('#resume-btn');
await sleep(180);
s = await snap(page);
check('resume button resumes', s.state === 'playing', s.state);
const phaseBeforeMute = s.phase;
await page.click('#mute-btn');
await sleep(100);
s = await snap(page);
check('mute button mutes', s.muted === true && (await page.getAttribute('#mute-btn', 'aria-pressed')) === 'true');
check('mute click does not toggle phase', s.phase === phaseBeforeMute);
const lsMute = await page.evaluate(() => JSON.parse(localStorage.getItem('emberwake.muted.v1')));
check('mute persisted', lsMute === true, String(lsMute));
await page.click('#mute-btn');
await sleep(100);
s = await snap(page);
check('mute button unmutes', s.muted === false);

section('5. Mouse + phase play bot');
const bot1 = await collectBot(page, { durationMs: 30000, stopScore: idleScore + 30, shotOnCollect: '04-play-collect.png' });
s = bot1.end;
console.log('  bot1:', JSON.stringify({ maxScore: bot1.maxScore, maxCombo: bot1.maxCombo, state: s.state, score: s.score, lives: s.lives }));
check('mouse steering collects more motes', s.score >= idleScore + 20, 'score=' + s.score);
check('combo increments on collects', bot1.maxCombo >= 2, 'maxCombo=' + bot1.maxCombo);
check('best updated live', s.best >= s.score && s.best > idleScore, 'best=' + s.best);
check('game still alive after collect run', s.state === 'playing', s.state);
await page.screenshot({ path: path.join(shots, '05-play.png') });

section('6. Game over + retry');
const die = await dieBot(page, 90000);
s = die.end;
console.log('  die bot:', JSON.stringify({ state: s.state, score: s.score, lives: s.lives, ms: die.ms }));
check('chasing mismatched motes ends the run', s.state === 'gameover', `state=${s.state} lives=${s.lives} after ${die.ms}ms`);
check('gameover screen visible', !(await page.locator('#gameover-screen').isHidden()));
check('final score shown', (await page.textContent('#final-score')) === String(s.score), await page.textContent('#final-score'));
check('final best shown', (await page.textContent('#final-best')) === String(s.best), await page.textContent('#final-best'));
check('new best badge shown', !(await page.locator('#new-best').isHidden()));
const deathBest = s.best, deathScore = s.score;
await sleep(700);
await page.screenshot({ path: path.join(shots, '06-gameover.png') });
await sleep(200);
await page.click('#retry-btn');
await sleep(250);
s = await snap(page);
check('retry restarts the game', s.state === 'playing' && s.score === 0 && s.combo === 0 && s.lives === 3, JSON.stringify({ state: s.state, score: s.score, lives: s.lives }));
check('retry keeps best score', s.best === deathBest && (await page.textContent('#best')) === String(deathBest), 'best=' + s.best);
check('gameover screen hidden after retry', await page.locator('#gameover-screen').isHidden());
await sleep(2600);
s = await snap(page);
check('idle first collect works after retry', s.score > 0, 'score=' + s.score);
const bot2 = await collectBot(page, { durationMs: 15000, stopScore: s.score + 20 });
s = bot2.end;
check('scoring works after retry', s.score >= 20 && s.state === 'playing', 'score=' + s.score + ' state=' + s.state);
await page.screenshot({ path: path.join(shots, '07-restart-play.png') });
check('no JS errors in desktop run', errors.length === 0, JSON.stringify(errors));
check('only local file requests in desktop run', externalRequests.length === 0 && allRequests.every(u => u.startsWith('file:')), `${allRequests.length} requests`);

section('7. Reload + persistence + keyboard start');
const savedBest = Math.max(deathBest, (await snap(page)).best);
await page.reload();
await page.waitForFunction(() => window.__emberwake && window.__emberwake.snapshot, null, { timeout: 10000 });
await sleep(300);
s = await snap(page);
check('reload returns to menu', s.state === 'menu');
check('best persisted across reload', s.best === savedBest && (await page.textContent('#menu-best')) === String(savedBest), `best=${s.best} saved=${savedBest}`);
await page.keyboard.press('Enter');
await sleep(250);
s = await snap(page);
check('Enter starts game from menu', s.state === 'playing', s.state);
await page.keyboard.press('Space');
await sleep(120);
s = await snap(page);
check('Space toggles phase after keyboard start', s.phase === 1, 'phase=' + s.phase);
await page.screenshot({ path: path.join(shots, '08-keyboard-start.png') });

// ---------------- cross-tab best / new-record badge ----------------
section('7b. Cross-tab best + new-record badge');
const ctxA = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'zh-CN' });
const pageA = await ctxA.newPage();
const errorsA = [];
pageA.on('pageerror', e => errorsA.push(e.message));
pageA.on('console', m => { if (m.type() === 'error') errorsA.push(m.text()); });
await pageA.goto(fileUrl);
await pageA.waitForFunction(() => window.__emberwake && window.__emberwake.snapshot, null, { timeout: 10000 });
await pageA.click('#start-btn');
await pageA.waitForFunction(() => window.__emberwake.snapshot.score > 0, null, { timeout: 9000 });
let sA = await snap(pageA);
const scoreAfterFirst = sA.score;
// another tab saves a much higher best while this run is in progress
const pageB = await ctxA.newPage();
await pageB.goto(fileUrl);
await pageB.waitForFunction(() => window.__emberwake && window.__emberwake.snapshot, null, { timeout: 10000 });
await pageB.evaluate(() => localStorage.setItem('emberwake.best.v1', JSON.stringify(500)));
await pageB.close();
const botA = await collectBot(pageA, { durationMs: 25000, stopScore: scoreAfterFirst + 10 });
sA = botA.end;
check('cross-tab stored best is adopted on next collect', sA.best === 500, 'best=' + sA.best + ' score=' + sA.score);
const dieA = await dieBot(pageA, 90000, null);
sA = dieA.end;
check('cross-tab run reaches game over', sA.state === 'gameover', sA.state);
check('not marked as new record when another tab holds a higher best', await pageA.locator('#new-best').isHidden(), 'score=' + sA.score + ' best=' + sA.best);
check('final best shows the merged record', (await pageA.textContent('#final-best')) === String(sA.best), await pageA.textContent('#final-best'));
check('stored best is not overwritten by the lower score', (await pageA.evaluate(() => JSON.parse(localStorage.getItem('emberwake.best.v1')))) === 500);
await pageA.keyboard.press('Enter');
await sleep(300);
check('Enter on the game over screen restarts', (await snap(pageA)).state === 'playing');
check('no JS errors in cross-tab run', errorsA.length === 0, JSON.stringify(errorsA));
await ctxA.close();

// ---------------- reduced motion ----------------
section('7c. Reduced motion');
const ctxR = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce', locale: 'zh-CN' });
const pageR = await ctxR.newPage();
const errorsR = [];
pageR.on('pageerror', e => errorsR.push(e.message));
pageR.on('console', m => { if (m.type() === 'error') errorsR.push(m.text()); });
await pageR.goto(fileUrl);
await pageR.waitForFunction(() => window.__emberwake && window.__emberwake.snapshot, null, { timeout: 10000 });
await sleep(300);
let sR = await snap(pageR);
check('reduced-motion preference detected', sR.reduceMotion === true, String(sR.reduceMotion));
check('CSS animations suppressed under reduced motion', await pageR.evaluate(() => {
  const panel = document.querySelector('#start-screen .panel');
  return parseFloat(getComputedStyle(panel).animationDuration) <= 0.001;
}));
await pageR.click('#start-btn');
await pageR.waitForFunction(() => window.__emberwake.snapshot.score > 0, null, { timeout: 9000 });
sR = await snap(pageR);
check('game still playable under reduced motion', sR.state === 'playing' && sR.score > 0, 'score=' + sR.score);
check('reduced mode keeps particle bursts small', sR.particles <= 24, 'particles=' + sR.particles);
await pageR.screenshot({ path: path.join(shots, '17-reduced-motion.png') });
check('no JS errors under reduced motion', errorsR.length === 0, JSON.stringify(errorsR));
await ctxR.close();

// ---------------- layout: 1024x600 ----------------
section('8. Layout 1024x600');
const ctxSmall = await browser.newContext({ viewport: { width: 1024, height: 600 }, locale: 'zh-CN' });
const pageSmall = await ctxSmall.newPage();
const errorsSmall = [];
pageSmall.on('pageerror', e => errorsSmall.push(e.message));
pageSmall.on('console', m => { if (m.type() === 'error') errorsSmall.push(m.text()); });
await pageSmall.goto(fileUrl);
await pageSmall.waitForFunction(() => window.__emberwake && window.__emberwake.snapshot, null, { timeout: 10000 });
await sleep(400);
const lay600 = await pageSmall.evaluate(() => {
  const scr = document.getElementById('start-screen');
  const btn = document.getElementById('start-btn').getBoundingClientRect();
  return { btnTop: Math.round(btn.top), btnBottom: Math.round(btn.bottom), vh: innerHeight, scrollH: scr.scrollHeight, clientH: scr.clientHeight };
});
check('1024x600 menu fits without scrolling', lay600.btnBottom <= lay600.vh && lay600.scrollH <= lay600.clientH + 1, JSON.stringify(lay600));
await pageSmall.screenshot({ path: path.join(shots, '09-menu-1024x600.png') });
await pageSmall.click('#start-btn');
await sleep(1400);
await pageSmall.screenshot({ path: path.join(shots, '10-play-1024x600.png') });
check('no JS errors at 1024x600', errorsSmall.length === 0, JSON.stringify(errorsSmall));
await ctxSmall.close();

// ---------------- mobile touch ----------------
section('9. Mobile touch 390x844');
const ctxMobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN' });
const pageM = await ctxMobile.newPage();
const errorsM = [];
pageM.on('pageerror', e => errorsM.push('pageerror: ' + e.message));
pageM.on('console', m => { if (m.type() === 'error') errorsM.push('console: ' + m.text()); });
await pageM.goto(fileUrl);
await pageM.waitForFunction(() => window.__emberwake && window.__emberwake.snapshot, null, { timeout: 10000 });
await sleep(500);
const layM = await pageM.evaluate(() => {
  const btn = document.getElementById('start-btn').getBoundingClientRect();
  const scr = document.getElementById('start-screen');
  return { btnBottom: Math.round(btn.bottom), vh: innerHeight, scrollH: scr.scrollHeight, clientH: scr.clientHeight };
});
check('mobile menu start button reachable', layM.btnBottom <= layM.vh, JSON.stringify(layM));
const vpInfo = await pageM.evaluate(() => {
  const c = document.getElementById('game').getBoundingClientRect();
  return {
    vvW: Math.round(visualViewport.width), vvH: Math.round(visualViewport.height),
    cw: Math.round(c.width), ch: Math.round(c.height),
    appH: getComputedStyle(document.documentElement).getPropertyValue('--app-h').trim()
  };
});
check('canvas and overlay height follow visualViewport', vpInfo.cw === vpInfo.vvW && vpInfo.ch === vpInfo.vvH && vpInfo.appH === vpInfo.vvH + 'px', JSON.stringify(vpInfo));
await pageM.screenshot({ path: path.join(shots, '11-mobile-menu.png') });
await pageM.locator('#start-btn').tap();
await sleep(300);
let sm = await snap(pageM);
check('tap start enters playing on mobile', sm.state === 'playing', sm.state);
await sleep(900);
await pageM.screenshot({ path: path.join(shots, '12-mobile-play.png') });

// CDP touch drag steering
const cdp = await ctxMobile.newCDPSession(pageM);
sm = await snap(pageM);
const mx0 = sm.player.x, my0 = sm.player.y;
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 80, y: 560, id: 1, radiusX: 2, radiusY: 2, force: 1 }] });
await sleep(60);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 150, y: 560, id: 1, radiusX: 2, radiusY: 2, force: 1 }] });
await sleep(450);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(120);
sm = await snap(pageM);
check('touch drag steers player right', sm.state === 'playing' && sm.player.x > mx0 + 15, `x ${mx0.toFixed(0)} -> ${sm.player.x.toFixed(0)} state=${sm.state}`);
await pageM.screenshot({ path: path.join(shots, '13-mobile-drag.png') });

// phase toggle via button tap
const p0 = sm.phase;
await pageM.locator('#phase-btn').tap();
await sleep(180);
sm = await snap(pageM);
check('phase button tap toggles phase', sm.phase !== p0, `phase ${p0} -> ${sm.phase}`);
check('phase button reflects DOM', (await pageM.getAttribute('body', 'data-phase')) === (sm.phase === 0 ? 'warm' : 'cool'));
await pageM.screenshot({ path: path.join(shots, '14-mobile-cool.png') });
// tap canvas toggles phase (single tap without drag)
const p1 = sm.phase;
await pageM.touchscreen.tap(195, 380);
await sleep(180);
sm = await snap(pageM);
check('tap on canvas toggles phase', sm.phase !== p1, `phase ${p1} -> ${sm.phase} state=${sm.state}`);
// tap canvas on start-screen? not relevant
check('no JS errors on mobile run', errorsM.length === 0, JSON.stringify(errorsM));
await ctxMobile.close();

// ---------------- landscape phone menu ----------------
section('10. Landscape phone 844x390');
const ctxLand = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN' });
const pageL = await ctxLand.newPage();
await pageL.goto(fileUrl);
await pageL.waitForFunction(() => window.__emberwake && window.__emberwake.snapshot, null, { timeout: 10000 });
await sleep(400);
const layL = await pageL.evaluate(() => {
  const btn = document.getElementById('start-btn').getBoundingClientRect();
  const scr = document.getElementById('start-screen');
  return { btnTop: Math.round(btn.top), btnBottom: Math.round(btn.bottom), vh: innerHeight, scrollH: scr.scrollHeight, clientH: scr.clientHeight };
});
console.log('  landscape layout:', JSON.stringify(layL));
check('landscape menu can scroll to start button', layL.scrollH > layL.clientH || layL.btnBottom <= layL.vh, JSON.stringify(layL));
await pageL.screenshot({ path: path.join(shots, '15-landscape-menu.png') });
await pageL.locator('#start-btn').tap();
await sleep(1100);
await pageL.screenshot({ path: path.join(shots, '16-landscape-play.png') });
const sL = await snap(pageL);
check('landscape start works', sL.state === 'playing', sL.state);
await ctxLand.close();

await browser.close();

// ---------------- summary ----------------
const failed = results.filter(r => !r.pass);
fs.writeFileSync(path.join(here, 'report.json'), JSON.stringify({ when: new Date().toISOString(), total: results.length, failed: failed.length, results }, null, 2));
console.log('\n================ SUMMARY ================');
console.log(`checks: ${results.length}, failed: ${failed.length}`);
if (failed.length) { for (const f of failed) console.log('  FAILED: ' + f.name + ' | ' + f.detail); }
process.exit(failed.length ? 1 : 0);
