
(function () {
  'use strict';

  // ============================================================
  //  Emberwake (烬醒) — single-file Canvas 2D arcade game
  // ============================================================

  const TAU = Math.PI * 2;
  const WARM = 0, COOL = 1;
  const PHASE_NAME = ['暖', '霜'];
  const LS_BEST = 'emberwake.best.v1';
  const LS_MUTE = 'emberwake.muted.v1';
  const TIDE_SEC = 18;
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']);
  const BODY_SCALE = { warm: 3.05, cool: 2.9, prism: 2.9 };
  const MAX_LIVES = 3;
  const INVULN_TIME = 1.7;

  const reduceMotion = (function () {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  })();
  const coarsePointer = (function () {
    try { return window.matchMedia('(pointer: coarse)').matches; } catch (e) { return false; }
  })();

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
  const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
  const fmt = n => String(Math.max(0, Math.round(n)));

  function readLS(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function writeLS(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable */ }
  }

  // ---------- DOM ----------
  const $ = id => document.getElementById(id);
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const el = {
    hud: $('hud'), hint: $('hint'),
    score: $('score'), best: $('best'),
    comboWrap: $('combo-wrap'), comboMult: $('combo-mult'), comboCount: $('combo-count'), wakeFill: $('wake-fill'),
    tide: $('tide'), lives: $('lives'), sparks: Array.prototype.slice.call(document.querySelectorAll('#lives .spark')),
    phaseBtn: $('phase-btn'), phaseChar: $('phase-char'),
    muteBtn: $('mute-btn'), pauseBtn: $('pause-btn'),
    startScreen: $('start-screen'), menuBest: $('menu-best'), startBtn: $('start-btn'),
    gameoverScreen: $('gameover-screen'), finalScore: $('final-score'), finalBest: $('final-best'),
    finalTide: $('final-tide'), newBest: $('new-best'), retryBtn: $('retry-btn'),
    pauseScreen: $('pause-screen'), resumeBtn: $('resume-btn')
  };

  // ---------- palette / sprites ----------
  const RGB = {
    warm: [255, 178, 74],
    cool: [98, 227, 255],
    prism: [255, 243, 207],
    danger: [255, 96, 96],
    white: [236, 241, 255]
  };
  const rgba = (rgb, a) => 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + a + ')';
  const tint = (rgb, t) => [
    Math.round(lerp(rgb[0], 255, t)),
    Math.round(lerp(rgb[1], 255, t)),
    Math.round(lerp(rgb[2], 255, t))
  ];

  const sprites = {};
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  function makeGlowSprite(name) {
    const size = 128;
    const c = makeCanvas(size, size), g = c.getContext('2d');
    const rgb = RGB[name];
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, rgba([255, 255, 255], 0.85));
    grd.addColorStop(0.18, rgba(rgb, 0.72));
    grd.addColorStop(0.45, rgba(rgb, 0.26));
    grd.addColorStop(1, rgba(rgb, 0));
    g.fillStyle = grd;
    g.fillRect(0, 0, size, size);
    sprites[name] = c;
  }
  function drawStar4(g, x, y, outer, inner, rot) {
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = rot + i * Math.PI / 4 - Math.PI / 2;
      const r = i % 2 === 0 ? outer : inner;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath();
  }
  function makeBodySprite(kind) {
    const size = 160;
    const c = makeCanvas(size, size), g = c.getContext('2d');
    const cx = 80, cy = 80;
    const rgb = RGB[kind];
    const halo = g.createRadialGradient(cx, cy, 0, cx, cy, 78);
    halo.addColorStop(0, rgba(rgb, 0.34));
    halo.addColorStop(0.5, rgba(rgb, 0.1));
    halo.addColorStop(1, rgba(rgb, 0));
    g.fillStyle = halo;
    g.fillRect(0, 0, size, size);
    g.save();
    g.translate(cx, cy);
    if (kind === 'warm') {
      g.lineCap = 'round';
      for (let i = 0; i < 8; i++) {
        g.save();
        g.rotate(i * TAU / 8 + Math.PI / 8);
        const long = i % 2 === 0;
        g.strokeStyle = rgba(rgb, long ? 0.55 : 0.34);
        g.lineWidth = long ? 5 : 4;
        g.beginPath(); g.moveTo(0, -61); g.lineTo(0, long ? -75 : -66); g.stroke();
        g.restore();
      }
      const bg = g.createRadialGradient(-16, -18, 4, 0, 0, 54);
      bg.addColorStop(0, '#fffdf2');
      bg.addColorStop(0.3, '#ffe09a');
      bg.addColorStop(0.68, '#ffab45');
      bg.addColorStop(1, '#ff7d2a');
      g.fillStyle = bg;
      g.beginPath(); g.arc(0, 0, 52, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,.55)';
      g.beginPath(); g.ellipse(-16, -18, 14, 9, -0.6, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(255,244,214,.75)';
      g.lineWidth = 2.5;
      g.beginPath(); g.arc(0, 0, 51, 0, TAU); g.stroke();
    } else if (kind === 'cool') {
      g.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        g.save();
        g.rotate(i * TAU / 4);
        g.strokeStyle = rgba(rgb, 0.42);
        g.lineWidth = 4;
        g.beginPath(); g.moveTo(0, -42); g.lineTo(0, -74); g.stroke();
        g.lineWidth = 3;
        g.beginPath(); g.moveTo(0, -60); g.lineTo(-9, -68); g.moveTo(0, -60); g.lineTo(9, -68); g.stroke();
        g.restore();
      }
      const dg = g.createLinearGradient(-40, -46, 40, 46);
      dg.addColorStop(0, '#f4feff');
      dg.addColorStop(0.4, '#8eeeff');
      dg.addColorStop(1, '#2f82ff');
      g.fillStyle = dg;
      g.beginPath(); g.moveTo(0, -56); g.lineTo(40, 0); g.lineTo(0, 56); g.lineTo(-40, 0); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,.34)';
      g.beginPath(); g.moveTo(0, -56); g.lineTo(0, 0); g.lineTo(-40, 0); g.closePath(); g.fill();
      g.fillStyle = 'rgba(20,90,220,.22)';
      g.beginPath(); g.moveTo(0, 56); g.lineTo(0, 0); g.lineTo(40, 0); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(236,253,255,.85)';
      g.lineWidth = 2.5; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(0, -56); g.lineTo(40, 0); g.lineTo(0, 56); g.lineTo(-40, 0); g.closePath(); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.8)';
      g.beginPath(); g.arc(-11, -16, 5.5, 0, TAU); g.fill();
    } else {
      g.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        g.save();
        g.rotate(i * TAU / 4 + Math.PI / 4);
        g.strokeStyle = 'rgba(255,246,220,.45)';
        g.lineWidth = 3;
        g.beginPath(); g.moveTo(0, -40); g.lineTo(0, -72); g.stroke();
        g.restore();
      }
      for (let i = 0; i < 12; i++) {
        g.strokeStyle = 'hsla(' + (i * 30) + ', 100%, 78%, .3)';
        g.lineWidth = 3;
        g.beginPath(); g.arc(0, 0, 74, i * TAU / 12, (i + 0.6) * TAU / 12); g.stroke();
      }
      const sg = g.createLinearGradient(-46, -46, 46, 46);
      sg.addColorStop(0, '#ffd88a');
      sg.addColorStop(0.35, '#fffbe8');
      sg.addColorStop(0.7, '#aef2ff');
      sg.addColorStop(1, '#6fb8ff');
      g.fillStyle = sg;
      drawStar4(g, 0, 0, 68, 22, 0);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,.9)';
      g.lineWidth = 2;
      drawStar4(g, 0, 0, 68, 22, 0);
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,.92)';
      g.beginPath(); g.arc(0, 0, 9, 0, TAU); g.fill();
    }
    g.restore();
    sprites['body_' + kind] = c;
  }
  function buildSprites() {
    ['warm', 'cool', 'prism', 'danger', 'white'].forEach(makeGlowSprite);
    ['warm', 'cool', 'prism'].forEach(makeBodySprite);
  }

  // ---------- audio (Web Audio, fully synthesized) ----------
  let AC = null, masterGain = null, noiseBuf = null;
  function ensureAudio() {
    if (muted) return;
    try {
      if (!AC) {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return;
        AC = new Ctor();
        masterGain = AC.createGain();
        masterGain.gain.value = 0.5;
        masterGain.connect(AC.destination);
      }
      if (AC.state !== 'running') {
        const p = AC.resume();
        if (p && p.catch) p.catch(function () {});
      }
    } catch (e) {
      AC = null; masterGain = null;
    }
  }
  function tone(freq, dur, opts) {
    if (!AC || !masterGain || muted) return;
    opts = opts || {};
    try {
      const t0 = AC.currentTime + (opts.delay || 0);
      const osc = AC.createOscillator();
      const g = AC.createGain();
      osc.type = opts.type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t0 + dur);
      const vol = opts.vol === undefined ? 0.14 : opts.vol;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(masterGain);
      osc.start(t0);
      osc.stop(t0 + dur + 0.04);
    } catch (e) { /* ignore sound failure */ }
  }
  function getNoiseBuf() {
    if (!noiseBuf) {
      const len = Math.floor(AC.sampleRate * 0.5);
      noiseBuf = AC.createBuffer(1, len, AC.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuf;
  }
  function noiseBurst(dur, vol, cutoff, delay) {
    if (!AC || !masterGain || muted) return;
    try {
      const src = AC.createBufferSource();
      src.buffer = getNoiseBuf();
      src.loop = true;
      const filt = AC.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = cutoff || 900;
      const g = AC.createGain();
      const t0 = AC.currentTime + (delay || 0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filt); filt.connect(g); g.connect(masterGain);
      src.start(t0);
      src.stop(t0 + dur + 0.04);
    } catch (e) { /* ignore sound failure */ }
  }
  const sfx = {
    toggle: function (p) {
      if (p === COOL) {
        tone(430, 0.09, { type: 'sine', vol: 0.12, to: 660 });
        tone(880, 0.13, { type: 'triangle', vol: 0.045, to: 1020, delay: 0.02 });
      } else {
        tone(580, 0.09, { type: 'sine', vol: 0.12, to: 390 });
        tone(300, 0.11, { type: 'triangle', vol: 0.04, to: 260, delay: 0.02 });
      }
    },
    collect: function (kind, mult) {
      const base = kind === 'prism' ? 660 : 480 + Math.min(combo, 24) * 9;
      tone(base, 0.11, { type: kind === 'prism' ? 'triangle' : 'sine', vol: 0.11, to: base * 1.5 });
      if (kind === 'prism') {
        tone(880, 0.1, { type: 'triangle', vol: 0.085, delay: 0.07 });
        tone(1320, 0.14, { type: 'triangle', vol: 0.08, delay: 0.14 });
      } else if (mult >= 2) {
        tone(base * 1.25, 0.1, { type: 'sine', vol: 0.055, delay: 0.045, to: base * 1.9 });
      }
    },
    hit: function () {
      noiseBurst(0.22, 0.2, 900, 0);
      tone(180, 0.3, { type: 'sawtooth', vol: 0.15, to: 55 });
      tone(90, 0.36, { type: 'sine', vol: 0.2, to: 40 });
    },
    wake: function () {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        tone(f, 0.32, { type: 'triangle', vol: 0.085, delay: i * 0.07 });
      });
      noiseBurst(0.5, 0.05, 3200, 0);
    },
    tide: function () {
      tone(392, 0.22, { type: 'sine', vol: 0.07 });
      tone(587.33, 0.32, { type: 'sine', vol: 0.07, delay: 0.1 });
    },
    start: function () {
      tone(220, 0.35, { type: 'triangle', vol: 0.1, to: 660 });
      tone(440, 0.3, { type: 'sine', vol: 0.05, to: 880, delay: 0.08 });
    },
    prismIn: function () {
      tone(1174.66, 0.16, { type: 'sine', vol: 0.05 });
      tone(1567.98, 0.24, { type: 'sine', vol: 0.045, delay: 0.08 });
    },
    over: function () {
      [392, 329.63, 261.63, 196].forEach(function (f, i) {
        tone(f, 0.45, { type: 'triangle', vol: 0.11, delay: i * 0.16 });
      });
    }
  };

  // ---------- runtime state ----------
  let W = 0, H = 0, DPR = 1, S = 1;
  let state = 'menu'; // menu | playing | paused | gameover
  let best = loadBest();
  let muted = readLS(LS_MUTE, false) === true;
  let score = 0, combo = 0, lives = MAX_LIVES, elapsed = 0;
  let phase = WARM;
  let runStartBest = 0;
  let newBestFlag = false;
  let invuln = 0;
  let lastTide = 1;
  let spawnTimer = 0, prismCooldown = 0;
  let scripted = [];
  let lastKinds = [];
  let trailAcc = 0;
  let shake = 0, flash = 0, flashRGB = RGB.white;
  let time = 0;
  let lastTime = performance.now();
  let lastHintText = null;
  let lastMultShown = 1;
  let lastScoreShown = 0;
  let stats = { collected: 0, wakes: 0, prismSpawns: 0, prismCollected: 0, hits: 0, maxCombo: 0 };
  let keys = new Set();
  let pointer = { x: 0, y: 0, active: false };
  let stick = { active: false, id: null, ax: 0, ay: 0, x: 0, y: 0, moved: 0, t0: 0 };
  let player = { x: 0, y: 0, vx: 0, vy: 0, r: 12 };
  let motes = [], ambient = [], particles = [], rings = [], popups = [], stars = [];
  let bgGrad = null;

  function storedBest() {
    const v = Number(readLS(LS_BEST, 0));
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  }
  function loadBest() {
    return storedBest();
  }

  function multiplierFor(c) { return 1 + Math.min(4, Math.floor(c / 5)); }
  function tideIndex() { return 1 + Math.floor(elapsed / TIDE_SEC); }
  function tideName(i) { return '潮汐 ' + (ROMAN[i - 1] || i); }
  function phaseKey() { return phase === WARM ? 'warm' : 'cool'; }

  // ---------- layout ----------
  function viewportSize() {
    const vv = window.visualViewport;
    const w = vv && vv.width ? vv.width : window.innerWidth;
    const h = vv && vv.height ? vv.height : window.innerHeight;
    return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
  }
  function resize() {
    const vp = viewportSize();
    if (vp.w === W && vp.h === H && bgGrad) return;
    W = vp.w;
    H = vp.h;
    document.documentElement.style.setProperty('--app-h', H + 'px');
    DPR = clamp(window.devicePixelRatio || 1, 1, 2);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const prevS = S || 1;
    S = clamp(Math.min(W, H) / 720, 0.72, 1.25);
    if (motes.length) {
      const ratio = S / prevS;
      for (let i = 0; i < motes.length; i++) motes[i].r *= ratio;
    }
    player.r = 12 * S;
    pointer.active = false;
    if (state === 'playing' || state === 'paused') {
      player.x = clamp(player.x, player.r + 2, W - player.r - 2);
      player.y = clamp(player.y, player.r + 2, H - player.r - 2);
    }
    bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#05060d');
    bgGrad.addColorStop(0.55, '#090b1a');
    bgGrad.addColorStop(1, '#05060e');
    initStars();
    initAmbient();
  }

  function initStars() {
    stars = [];
    const n = clamp(Math.round(W * H / 15000), 40, 150);
    for (let i = 0; i < n; i++) {
      stars.push({
        x: rand(0, W), y: rand(0, H), r: rand(0.4, 1.7) * S,
        a: rand(0.22, 0.7), tw: rand(0.4, 1.6), ph: rand(0, TAU),
        drift: rand(3, 9) * S
      });
    }
  }

  function initAmbient() {
    ambient = [];
    const kinds = ['warm', 'cool', 'warm', 'cool', 'prism', 'cool', 'warm', 'cool', 'warm', 'cool', 'warm'];
    for (let i = 0; i < kinds.length; i++) {
      ambient.push({
        kind: kinds[i],
        x: rand(0, W), y: rand(0, H),
        r: rand(7, 15) * S,
        vx: rand(-15, 15) * S, vy: rand(-11, 11) * S,
        rot0: rand(0, TAU), spin: rand(-0.8, 0.8), seed: rand(0, TAU)
      });
    }
  }
  function updateAmbient(dt) {
    const m = 90 * S;
    for (let i = 0; i < ambient.length; i++) {
      const a = ambient[i];
      a.x += a.vx * dt; a.y += a.vy * dt; a.rot0 += a.spin * dt;
      if (a.x < -m) a.x = W + m; else if (a.x > W + m) a.x = -m;
      if (a.y < -m) a.y = H + m; else if (a.y > H + m) a.y = -m;
    }
  }

  // ---------- DOM / state helpers ----------
  function syncHud() {
    el.score.textContent = fmt(score);
    if (score > lastScoreShown) {
      el.score.classList.remove('bump');
      void el.score.offsetWidth;
      el.score.classList.add('bump');
      lastScoreShown = score;
    } else if (score < lastScoreShown) {
      lastScoreShown = score;
    }
    el.best.textContent = fmt(best);
    const mult = multiplierFor(combo);
    el.comboMult.textContent = '×' + mult;
    el.comboCount.textContent = String(combo);
    el.comboWrap.classList.toggle('hot', mult > 1);
    el.wakeFill.style.width = ((combo % 10) / 10 * 100) + '%';
    if (mult > lastMultShown) {
      el.comboWrap.classList.remove('bump');
      void el.comboWrap.offsetWidth;
      el.comboWrap.classList.add('bump');
    }
    lastMultShown = mult;
    el.tide.textContent = tideName(tideIndex());
    for (let i = 0; i < el.sparks.length; i++) el.sparks[i].classList.toggle('lost', i >= lives);
    el.menuBest.textContent = fmt(best);
    document.body.dataset.phase = phaseKey();
    el.phaseChar.textContent = PHASE_NAME[phase];
    el.phaseBtn.setAttribute('aria-label', '当前形态「' + PHASE_NAME[phase] + '」，点按切换');
  }

  function updateMuteUi() {
    el.muteBtn.classList.toggle('is-muted', muted);
    el.muteBtn.setAttribute('aria-pressed', String(muted));
    el.muteBtn.title = muted ? '音效已关 (M)' : '音效开 (M)';
  }

  function setState(next) {
    state = next;
    document.body.dataset.state = next;
    el.startScreen.classList.toggle('is-hidden', next !== 'menu');
    el.gameoverScreen.classList.toggle('is-hidden', next !== 'gameover');
    el.pauseScreen.classList.toggle('is-hidden', next !== 'paused');
    // Only the in-game HUD / phase button take focus while actually playing.
    const interactive = next === 'playing';
    [el.hud, el.phaseBtn].forEach(function (node) {
      if (interactive) {
        node.removeAttribute('inert');
        node.removeAttribute('aria-hidden');
      } else {
        node.setAttribute('inert', '');
        node.setAttribute('aria-hidden', 'true');
      }
    });
    if (next !== 'playing') {
      keys.clear();
      stick.active = false; stick.id = null;
      pointer.active = false;
    }
    if (next === 'playing') {
      const ae = document.activeElement;
      if (ae && ae !== document.body && typeof ae.blur === 'function') ae.blur();
    }
  }

  // ---------- game flow ----------
  function resetRun() {
    score = 0; combo = 0; lives = MAX_LIVES; elapsed = 0;
    phase = WARM; invuln = 0;
    lastTide = 1;
    motes.length = 0; particles.length = 0; rings.length = 0; popups.length = 0;
    player.x = W / 2; player.y = H / 2; player.vx = 0; player.vy = 0;
    pointer.active = false;
    keys.clear(); stick.active = false; stick.id = null;
    spawnTimer = 2.1;
    scripted = [
      { t: 0.45, kind: 'warm', dist: 185, speed: 125, done: false },
      { t: 3.3, kind: 'cool', pass: 84, speed: 150, done: false }
    ];
    prismCooldown = 12;
    lastKinds = [];
    best = Math.max(best, storedBest());
    runStartBest = best;
    newBestFlag = false;
    shake = 0; flash = 0; trailAcc = 0;
    lastHintText = null;
    lastMultShown = 1;
    lastScoreShown = 0;
    stats = { collected: 0, wakes: 0, prismSpawns: 0, prismCollected: 0, hits: 0, maxCombo: 0 };
    el.comboWrap.classList.remove('bump');
    el.score.classList.remove('bump');
    el.hint.classList.remove('show');
    document.body.dataset.phase = 'warm';
  }

  function startGame() {
    if (state === 'playing' || state === 'paused') return;
    if (state !== 'menu' && state !== 'gameover') return;
    resetRun();
    setState('playing');
    ensureAudio();
    sfx.start();
    syncHud();
  }

  function endGame() {
    if (state !== 'playing') return;
    // best may have been raised by another tab mid-run; a record needs to beat the
    // score we started from AND still be at least the stored best.
    best = Math.max(best, storedBest());
    newBestFlag = score > runStartBest && score >= best && score > 0;
    if (score > best) { best = score; writeLS(LS_BEST, best); }
    el.finalScore.textContent = fmt(score);
    el.finalBest.textContent = fmt(best);
    el.finalTide.textContent = tideName(tideIndex());
    el.newBest.classList.toggle('is-hidden', !newBestFlag);
    el.hint.classList.remove('show');
    setState('gameover');
    sfx.over();
    syncHud();
    try { el.retryBtn.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  function pauseGame() {
    if (state !== 'playing') return;
    setState('paused');
    try { el.resumeBtn.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
  function resumeGame() {
    if (state !== 'paused') return;
    lastTime = performance.now();
    setState('playing');
    ensureAudio();
  }

  function togglePhase() {
    if (state !== 'playing') return;
    phase = phase === WARM ? COOL : WARM;
    const key = phaseKey();
    ensureAudio();
    addRing(player.x, player.y, player.r * 1.2, player.r * 6.2, key, { life: 0.4, lw: 2.4 });
    const sparkCount = reduceMotion ? 2 : 8;
    for (let i = 0; i < sparkCount; i++) {
      const a = rand(0, TAU), sp = rand(30, 120) * S;
      const life = rand(0.25, 0.5);
      addParticle({
        x: player.x, y: player.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: life, max: life, size: rand(4, 9) * S, drag: 3, key: key
      });
    }
    sfx.toggle(phase);
    flash = Math.max(flash, 0.05); flashRGB = RGB[key];
    syncHud();
  }

  function toggleMute() {
    muted = !muted;
    writeLS(LS_MUTE, muted);
    if (!muted) ensureAudio();
    if (masterGain) masterGain.gain.value = muted ? 0 : 0.5;
    updateMuteUi();
  }

  function addScore(n) {
    score += n;
    if (score > best) {
      // merge with storage so another tab's higher record is not overwritten
      best = Math.max(score, storedBest());
      writeLS(LS_BEST, best);
    }
  }

  // ---------- fx helpers ----------
  function addParticle(p) {
    if (particles.length > 430) particles.splice(0, 30);
    particles.push(p);
  }
  function addBurst(x, y, key, count, power) {
    power = power || 1;
    if (reduceMotion) {
      count = Math.min(count, 3);
      power *= 0.35;
    }
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU), sp = rand(40, 240) * S * power;
      const life = rand(0.35, 0.85);
      addParticle({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: life, max: life,
        size: rand(4, 13) * S * (0.8 + 0.4 * power),
        drag: 3.2, key: key
      });
    }
  }
  function addRing(x, y, from, to, key, opts) {
    opts = opts || {};
    const life = opts.life || 0.55;
    let target = to;
    let delay = opts.delay || 0;
    if (reduceMotion) {
      // reduced motion: keep a small soft pulse, drop sweeping rings / delayed flashes
      target = Math.min(to, Math.max(from * 1.5, 72 * S));
      delay = 0;
    }
    rings.push({
      x: x, y: y, from: from, to: target, key: key,
      life: life, max: life, delay: delay,
      lw: (opts.lw || 3) * S
    });
  }
  function addPopup(x, y, text, key, opts) {
    opts = opts || {};
    const life = opts.life || 0.9;
    popups.push({
      x: x, y: y, text: text, sub: opts.sub || '',
      key: key, size: opts.size || 19 * S, vy: opts.vy === undefined ? -46 * S : opts.vy,
      life: life, max: life
    });
  }

  // ---------- spawning ----------
  function difficulty() {
    // ramps for the first 90s, then keeps tightening slowly into the late game
    return clamp(elapsed / 90, 0, 1) + clamp((elapsed - 90) / 120, 0, 0.5);
  }
  function spawnInterval() {
    const d = difficulty();
    const base = lerp(0.95, 0.42, clamp(d, 0, 1));
    return base * (1 - 0.25 * Math.max(0, d - 1)) * rand(0.85, 1.15);
  }
  function wispSpeed() {
    const d = difficulty();
    return lerp(82, 195, clamp(d, 0, 1)) * (1 + Math.max(0, d - 1) * 0.55) * S * rand(0.82, 1.18);
  }
  function nextKind() {
    if (elapsed > 11 && prismCooldown <= 0) {
      prismCooldown = rand(14, 20);
      lastKinds.push('prism'); if (lastKinds.length > 8) lastKinds.shift();
      return 'prism';
    }
    let k = Math.random() < 0.5 ? 'warm' : 'cool';
    const tail = lastKinds.slice(-3);
    if (tail.length === 3 && tail.every(x => x === k)) k = k === 'warm' ? 'cool' : 'warm';
    lastKinds.push(k); if (lastKinds.length > 8) lastKinds.shift();
    return k;
  }
  function spawnMote(kind, opts) {
    opts = opts || {};
    const baseR = kind === 'prism' ? 10.5 : kind === 'cool' ? 10 : 9.5;
    const r = baseR * S * (opts.rScale || 1);
    const margin = 36 * S;
    let x, y, ax, ay;
    if (opts.x !== undefined) { x = opts.x; y = opts.y; }
    else {
      const side = (Math.random() * 4) | 0;
      if (side === 0) { x = -margin; y = rand(H * 0.08, H * 0.92); }
      else if (side === 1) { x = W + margin; y = rand(H * 0.08, H * 0.92); }
      else if (side === 2) { y = -margin; x = rand(W * 0.08, W * 0.92); }
      else { y = H + margin; x = rand(W * 0.08, W * 0.92); }
    }
    if (opts.ax !== undefined) { ax = opts.ax; ay = opts.ay; }
    else if (Math.random() < 0.38) {
      ax = clamp(player.x + rand(-110 * S, 110 * S), W * 0.1, W * 0.9);
      ay = clamp(player.y + rand(-110 * S, 110 * S), H * 0.1, H * 0.9);
    } else {
      ax = rand(W * 0.14, W * 0.86);
      ay = rand(H * 0.14, H * 0.86);
    }
    let heading, speed, turn;
    if (opts.heading !== undefined) {
      heading = opts.heading; speed = opts.speed; turn = opts.turn || 0;
    } else {
      heading = Math.atan2(ay - y, ax - x) + rand(-0.12, 0.12);
      speed = wispSpeed() * (opts.speedScale || 1);
      turn = rand(-0.12, 0.12);
    }
    motes.push({
      kind: kind, x: x, y: y, r: r,
      heading: heading, speed: speed, turn: turn,
      age: 0, life: opts.life || 16,
      seed: rand(0, TAU), rot0: rand(0, TAU),
      spin: rand(0.3, 0.85) * (Math.random() < 0.5 ? -1 : 1),
      dead: false
    });
    if (kind === 'prism') {
      stats.prismSpawns += 1;
      sfx.prismIn();
    }
  }
  function runScripted(s) {
    const dir = player.x > W * 0.55 ? -1 : 1; // approach from the roomier side
    if (s.pass === undefined) {
      const x = clamp(player.x - dir * s.dist * S, 24 * S, W - 24 * S);
      const y = player.y;
      const heading = Math.atan2(player.y - y, player.x - x);
      motes.push({
        kind: s.kind, x: x, y: y, r: 10 * S,
        heading: heading, speed: s.speed * S, turn: 0,
        age: 0, life: 15, seed: rand(0, TAU), rot0: rand(0, TAU), spin: 0.5, dead: false
      });
    } else {
      const above = player.y > 150 * S;
      const y = clamp(player.y + (above ? -1 : 1) * s.pass * S, 40 * S, H - 40 * S);
      const x = dir === 1 ? -36 * S : W + 36 * S;
      motes.push({
        kind: s.kind, x: x, y: y, r: 10 * S,
        heading: dir === 1 ? 0 : Math.PI, speed: s.speed * S, turn: 0,
        age: 0, life: 18, seed: rand(0, TAU), rot0: rand(0, TAU), spin: -0.4, dead: false
      });
    }
  }

  // ---------- scoring events ----------
  function onCollect(m) {
    if (m.dead) return;
    m.dead = true;
    combo += 1;
    stats.collected += 1;
    if (combo > stats.maxCombo) stats.maxCombo = combo;
    if (m.kind === 'prism') stats.prismCollected += 1;
    const mult = multiplierFor(combo);
    const base = m.kind === 'prism' ? 25 : 10;
    const gain = base * mult;
    addScore(gain);
    addPopup(m.x, m.y - 22 * S, '+' + gain, m.kind, {
      sub: mult > 1 ? '×' + mult : '',
      size: 19 * S + Math.min(7 * S, combo * 0.22 * S),
      life: 0.9
    });
    addBurst(m.x, m.y, m.kind, m.kind === 'prism' ? 22 : 12, 1 + Math.min(0.6, combo * 0.02));
    addRing(m.x, m.y, m.r, m.r * 5.5, m.kind, { life: 0.42, lw: 2.4 });
    sfx.collect(m.kind, mult);
    if (m.kind === 'prism') { flash = Math.max(flash, 0.1); flashRGB = RGB.prism; }
    if (combo % 10 === 0) triggerWake();
    syncHud();
  }

  function triggerWake() {
    const key = phaseKey();
    const dim = Math.min(W, H);
    addRing(player.x, player.y, player.r * 2, Math.max(W, H) * 0.78, 'white', { life: 0.9, lw: 5 });
    addRing(player.x, player.y, player.r * 2, dim * 0.62, key, { life: 0.7, lw: 3, delay: 0.06 });
    addPopup(player.x, player.y - player.r * 4.8, '唤 醒', 'white', { size: 26 * S, life: 1.25, vy: -30 * S });
    flash = Math.max(flash, 0.24); flashRGB = RGB.white;
    shake = Math.min(1, shake + 0.3);
    stats.wakes += 1;
    sfx.wake();
    let purged = 0;
    for (let i = 0; i < motes.length; i++) {
      const o = motes[i];
      if (o.dead) continue;
      if (o.kind !== 'prism' && o.kind !== key) {
        o.dead = true;
        purged++;
        addBurst(o.x, o.y, o.kind, 9, 0.8);
        addRing(o.x, o.y, o.r, o.r * 4, o.kind, { life: 0.35, lw: 2 });
      }
    }
    if (purged > 0) {
      addPopup(player.x, player.y + player.r * 3.6, '净化 ×' + purged, key, { size: 14 * S, life: 1.1, vy: 22 * S });
    }
  }

  function onHit(m) {
    if (m.dead) return;
    m.dead = true;
    stats.hits += 1;
    combo = 0;
    lives = Math.max(0, lives - 1);
    invuln = INVULN_TIME;
    shake = Math.min(1, Math.max(shake, 0.62));
    flash = Math.max(flash, 0.32); flashRGB = RGB.danger;
    addBurst(m.x, m.y, 'danger', 22, 1.3);
    addBurst(player.x, player.y, 'danger', 10, 0.9);
    addRing(player.x, player.y, player.r * 1.2, player.r * 8, 'danger', { life: 0.5, lw: 3 });
    addPopup(player.x, player.y - player.r * 3, '−1', 'danger', { size: 24 * S, life: 0.9, vy: -40 * S });
    sfx.hit();
    syncHud();
    if (lives <= 0) endGame();
  }

  // ---------- update: player ----------
  function updatePlayer(dt) {
    const speed = 430 * S;
    let dx = 0, dy = 0, moving = false, kx = 0, ky = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) kx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) kx += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) ky -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) ky += 1;
    if (kx !== 0 || ky !== 0) {
      const l = Math.hypot(kx, ky);
      dx = kx / l * speed; dy = ky / l * speed; moving = true;
    } else if (stick.active) {
      const vx = stick.x - stick.ax, vy = stick.y - stick.ay;
      const l = Math.hypot(vx, vy);
      if (l > 8) {
        const mag = Math.min(1, (l - 8) / (46 * S));
        dx = vx / l * speed * mag; dy = vy / l * speed * mag; moving = true;
      }
    }
    if (!moving && pointer.active) {
      const tx = pointer.x - player.x, ty = pointer.y - player.y;
      const l = Math.hypot(tx, ty);
      if (l > 1) {
        const want = Math.min(speed, l * 10);
        dx = tx / l * want; dy = ty / l * want; moving = true;
      }
    }
    const k = 1 - Math.exp(-dt * (moving ? 13 : 9));
    player.vx += (dx - player.vx) * k;
    player.vy += (dy - player.vy) * k;
    player.x += player.vx * dt;
    player.y += player.vy * dt;
    const pad = player.r + 2;
    if (player.x < pad) { player.x = pad; if (player.vx < 0) player.vx = 0; }
    if (player.x > W - pad) { player.x = W - pad; if (player.vx > 0) player.vx = 0; }
    if (player.y < pad) { player.y = pad; if (player.vy < 0) player.vy = 0; }
    if (player.y > H - pad) { player.y = H - pad; if (player.vy > 0) player.vy = 0; }
  }

  function emitTrail(dt) {
    trailAcc += dt;
    const key = phaseKey();
    const trailStep = reduceMotion ? 0.16 : 0.03;
    while (trailAcc > trailStep) {
      trailAcc -= trailStep;
      const life = rand(0.3, 0.6);
      addParticle({
        x: player.x + rand(-3, 3) * S, y: player.y + rand(-3, 3) * S,
        vx: -player.vx * 0.1 + rand(-18, 18) * S,
        vy: -player.vy * 0.1 + rand(-18, 18) * S,
        life: life, max: life, size: rand(5, 11) * S, drag: 2.2, key: key
      });
    }
  }

  function updateHints() {
    let text;
    if (elapsed < 5) text = coarsePointer ? '拖动移动 · 轻点画面切换' : '移动：鼠标 / WASD / 方向键';
    else if (elapsed < 10) text = coarsePointer ? '右下按钮也能切换形态' : '切换：空格 / 点击画面 / 右下按钮';
    else if (elapsed < 15) text = '收同色 · 避异色';
    else text = '';
    if (text !== lastHintText) {
      lastHintText = text;
      if (text) {
        el.hint.textContent = text;
        el.hint.classList.add('show');
      } else {
        el.hint.classList.remove('show');
      }
    }
  }

  // ---------- update: motes ----------
  function updateMotesPlaying(dt) {
    const magnetR = 118 * S;
    const killMargin = 110 * S;
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      if (m.dead) continue;
      m.age += dt;
      m.x += Math.cos(m.heading) * m.speed * dt;
      m.y += Math.sin(m.heading) * m.speed * dt;
      m.heading += m.turn * dt;
      if (m.age < 0.2) continue;
      const dx = player.x - m.x, dy = player.y - m.y;
      const d = Math.hypot(dx, dy) || 0.0001;
      const matching = m.kind === 'prism' || (m.kind === 'warm') === (phase === WARM);
      if (matching) {
        if (d < magnetR) {
          const pull = (1 - d / magnetR) * 360 * S * dt;
          m.x += dx / d * pull;
          m.y += dy / d * pull;
        }
        const rr = player.r + m.r + 6 * S;
        if (d < rr) {
          onCollect(m);
          if (state !== 'playing') break;
        }
      } else if (invuln <= 0) {
        const rr = player.r + m.r + 3 * S;
        if (d < rr) {
          onHit(m);
          if (state !== 'playing') break;
        }
      }
      if (m.age > m.life || m.x < -killMargin || m.x > W + killMargin || m.y < -killMargin || m.y > H + killMargin) {
        m.dead = true;
      }
    }
    motes = motes.filter(function (m) { return !m.dead; });
  }

  function updateMotesIdle(dt) {
    const killMargin = 110 * S;
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      m.age += dt;
      m.x += Math.cos(m.heading) * m.speed * dt;
      m.y += Math.sin(m.heading) * m.speed * dt;
      m.heading += m.turn * dt;
      if (m.age > m.life || m.x < -killMargin || m.x > W + killMargin || m.y < -killMargin || m.y > H + killMargin) m.dead = true;
    }
    motes = motes.filter(function (m) { return !m.dead; });
  }

  function updateEffects(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vy *= d;
      if (p.grav) p.vy += p.grav * dt;
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      if (r.delay > 0) { r.delay -= dt; continue; }
      r.life -= dt;
      if (r.life <= 0) rings.splice(i, 1);
    }
    for (let i = popups.length - 1; i >= 0; i--) {
      const p = popups[i];
      p.life -= dt;
      if (p.life <= 0) { popups.splice(i, 1); continue; }
      p.y += p.vy * dt;
      p.vy *= Math.exp(-dt * 2.2);
    }
    shake *= Math.exp(-dt * 7);
    if (shake < 0.002) shake = 0;
    flash *= Math.exp(-dt * 5.5);
    if (flash < 0.004) flash = 0;
  }

  function updatePlaying(dt) {
    elapsed += dt;
    invuln = Math.max(0, invuln - dt);
    prismCooldown -= dt;

    const ti = tideIndex();
    if (ti !== lastTide) {
      lastTide = ti;
      addRing(W / 2, H / 2, Math.min(W, H) * 0.05, Math.min(W, H) * 0.56, 'white', { life: 0.9, lw: 2.5 });
      addPopup(W / 2, H * 0.32, '潮汐 ' + (ROMAN[ti - 1] || ti), 'white', { size: 30 * S, life: 1.7, vy: 8 * S });
      flash = Math.max(flash, 0.08); flashRGB = RGB.white;
      sfx.tide();
      syncHud();
    }

    updateHints();
    updatePlayer(dt);
    emitTrail(dt);

    for (let i = 0; i < scripted.length; i++) {
      const s = scripted[i];
      if (!s.done && elapsed >= s.t) { s.done = true; runScripted(s); }
    }

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      if (motes.length < 44) {
        const kind = nextKind();
        spawnMote(kind, kind === 'prism' ? { speedScale: 1.35 } : {});
      }
      spawnTimer = spawnInterval();
    }

    updateMotesPlaying(dt);
  }

  // ---------- drawing ----------
  function drawGlow(name, x, y, size, alpha) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprites[name], x - size / 2, y - size / 2, size, size);
    ctx.restore();
  }

  function drawBackground() {
    if (!bgGrad) return;
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);
    const big = Math.max(W, H);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.10;
    ctx.drawImage(sprites.warm, W * 0.2 + Math.sin(time * 0.07) * W * 0.05 - big * 0.5, H * 0.3 + Math.cos(time * 0.05) * H * 0.04 - big * 0.5, big, big);
    ctx.globalAlpha = 0.11;
    ctx.drawImage(sprites.cool, W * 0.82 + Math.cos(time * 0.06) * W * 0.05 - big * 0.5, H * 0.72 + Math.sin(time * 0.08) * H * 0.04 - big * 0.5, big, big);
    ctx.globalAlpha = 0.045;
    ctx.drawImage(sprites.white, W * 0.5 - big * 0.35, H * 0.5 - big * 0.35, big * 0.7, big * 0.7);
    ctx.restore();

    // stars
    ctx.save();
    for (let i = 0; i < stars.length; i++) {
      const st = stars[i];
      const sx = ((st.x - time * st.drift) % W + W) % W;
      const tw = 0.55 + 0.45 * Math.sin(time * st.tw + st.ph);
      ctx.globalAlpha = st.a * tw;
      ctx.fillStyle = '#d7ddff';
      ctx.beginPath();
      ctx.arc(sx, st.y, st.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    if (state === 'playing' || state === 'paused') {
      const key = phaseKey();
      drawGlow(key, player.x, player.y, 720 * S, 0.05);
    }
  }

  function drawVignette() {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.33, W / 2, H / 2, Math.hypot(W, H) * 0.62);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.75, 'rgba(0,0,0,0.26)');
    g.addColorStop(1, 'rgba(0,0,0,0.62)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (state === 'playing' && lives === 1) {
      // last spark: slow red pulse creeping in from the edges
      const a = 0.1 + 0.06 * Math.sin(time * 4.2);
      const g2 = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.36, W / 2, H / 2, Math.hypot(W, H) * 0.62);
      g2.addColorStop(0, 'rgba(255,70,60,0)');
      g2.addColorStop(1, 'rgba(255,70,60,' + a.toFixed(3) + ')');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function drawMote(m, alpha) {
    if (alpha === undefined) alpha = 1;
    if (alpha <= 0.001) return;
    const r = m.r;
    const bob = Math.sin(time * 2 + m.seed) * 2 * S;
    const x = m.x, y = m.y + bob;
    const rot = m.rot0 + time * m.spin;
    const gs = r * 8.5;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5 * alpha;
    ctx.drawImage(sprites[m.kind], x - gs / 2, y - gs / 2, gs, gs);
    ctx.restore();
    const sz = r * BODY_SCALE[m.kind];
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.drawImage(sprites['body_' + m.kind], -sz / 2, -sz / 2, sz, sz);
    ctx.restore();
  }

  function roundRectPath(g, x, y, w, h, rad) {
    const rr = Math.min(rad, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + rr, y);
    g.arcTo(x + w, y, x + w, y + h, rr);
    g.arcTo(x + w, y + h, x, y + h, rr);
    g.arcTo(x, y + h, x, y, rr);
    g.arcTo(x, y, x + w, y, rr);
    g.closePath();
  }

  function drawPlayer() {
    const key = phaseKey();
    const rgb = RGB[key];
    const x = player.x, y = player.y, r = player.r;
    const blink = invuln > 0 ? 0.3 + 0.7 * Math.abs(Math.sin(time * 18)) : 1;
    const pulse = 1 + Math.sin(time * 5.2) * 0.05;
    const gs = r * 9.5 * pulse;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.62 * blink;
    ctx.drawImage(sprites[key], x - gs / 2, y - gs / 2, gs, gs);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = blink;
    ctx.translate(x, y);
    // rotating sigil ring + shape-coded chips
    ctx.save();
    ctx.rotate(time * (phase === WARM ? 1.5 : -1.1));
    ctx.strokeStyle = rgba(rgb, 0.5);
    ctx.lineWidth = 1.4 * Math.max(0.8, r / 12);
    ctx.beginPath(); ctx.arc(0, 0, r * 1.7, 0, TAU); ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const a = i * TAU / 3;
      const px = Math.cos(a) * r * 1.7, py = Math.sin(a) * r * 1.7;
      ctx.fillStyle = rgba(rgb, 0.95);
      if (phase === WARM) {
        ctx.beginPath(); ctx.arc(px, py, r * 0.17, 0, TAU); ctx.fill();
      } else {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-r * 0.16, -r * 0.16, r * 0.32, r * 0.32);
        ctx.restore();
      }
    }
    ctx.restore();
    // core
    const grad = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.08, 0, 0, r * 1.2);
    grad.addColorStop(0, '#fffdf6');
    grad.addColorStop(0.42, rgba(tint(rgb, 0.5), 1));
    grad.addColorStop(1, rgba(rgb, 0.98));
    ctx.fillStyle = grad;
    if (phase === WARM) {
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    } else {
      ctx.save();
      ctx.rotate(Math.PI / 4);
      const s = r * 0.8, rr = r * 0.18;
      roundRectPath(ctx, -s, -s, s * 2, s * 2, rr);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawParticles() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const a = clamp(p.life / p.max, 0, 1);
      const sz = p.size * (0.45 + 0.55 * a);
      ctx.globalAlpha = a * 0.85;
      ctx.drawImage(sprites[p.key] || sprites.white, p.x - sz / 2, p.y - sz / 2, sz, sz);
    }
    ctx.restore();
  }

  function drawRings() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      if (r.delay > 0) continue;
      const k = 1 - clamp(r.life / r.max, 0, 1);
      const rad = lerp(r.from, r.to, easeOutCubic(k));
      const a = clamp(r.life / r.max, 0, 1);
      const rgb = RGB[r.key] || RGB.white;
      ctx.strokeStyle = rgba(rgb, a * 0.85);
      ctx.lineWidth = Math.max(0.5, r.lw * (1 - k * 0.5));
      ctx.beginPath(); ctx.arc(r.x, r.y, Math.max(0.1, rad), 0, TAU); ctx.stroke();
      ctx.strokeStyle = rgba(rgb, a * 0.22);
      ctx.lineWidth = Math.max(0.5, r.lw * 2.6 * (1 - k * 0.4));
      ctx.beginPath(); ctx.arc(r.x, r.y, Math.max(0.1, rad), 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }

  function drawPopups() {
    for (let i = 0; i < popups.length; i++) {
      const p = popups[i];
      const a = clamp(p.life / p.max, 0, 1);
      const alpha = Math.min(1, a * 2.4);
      const rgb = RGB[p.key] || RGB.white;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 ' + p.size + 'px "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
      ctx.lineWidth = Math.max(2, p.size * 0.18);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(4,6,16,.55)';
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = rgba(rgb, 1);
      ctx.fillText(p.text, p.x, p.y);
      if (p.sub) {
        ctx.font = '800 ' + (p.size * 0.62) + 'px "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
        ctx.lineWidth = Math.max(2, p.size * 0.12);
        ctx.strokeText(p.sub, p.x, p.y + p.size * 0.92);
        ctx.fillText(p.sub, p.x, p.y + p.size * 0.92);
      }
      ctx.restore();
    }
  }

  function drawStick() {
    if (!stick.active) return;
    const R = 36 * S;
    ctx.save();
    ctx.strokeStyle = 'rgba(220,230,255,.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(stick.ax, stick.ay, R, 0, TAU); ctx.stroke();
    const dx = stick.x - stick.ax, dy = stick.y - stick.ay;
    const l = Math.hypot(dx, dy);
    const cl = Math.min(l, R);
    const kx = l > 0.001 ? stick.ax + dx / l * cl : stick.ax;
    const ky = l > 0.001 ? stick.ay + dy / l * cl : stick.ay;
    ctx.fillStyle = 'rgba(220,230,255,.18)';
    ctx.beginPath(); ctx.arc(kx, ky, 14 * S, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawAmbient() {
    for (let i = 0; i < ambient.length; i++) drawMote(ambient[i], 0.42);
  }

  function render() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    drawBackground();

    if (state === 'menu' || state === 'gameover') drawAmbient();

    ctx.save();
    if (shake > 0.001) {
      const mag = shake * (reduceMotion ? 2.5 : 12) * S;
      ctx.translate((Math.random() * 2 - 1) * mag, (Math.random() * 2 - 1) * mag);
    }
    drawRings();
    if (state !== 'menu') {
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        let alpha = Math.min(1, m.age / 0.3);
        if (m.age > m.life - 0.9) alpha *= Math.max(0, (m.life - m.age) / 0.9);
        drawMote(m, alpha);
      }
      if (state === 'playing' || state === 'paused') drawPlayer();
      drawParticles();
      drawPopups();
      if (state === 'playing') drawStick();
    }
    ctx.restore();

    if (flash > 0.004 && !reduceMotion) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = rgba(flashRGB, Math.min(0.5, flash));
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    drawVignette();
  }

  // ---------- main loop ----------
  function tick(dt) {
    time += dt;
    if (state === 'playing') {
      updateEffects(dt);
      updatePlaying(dt);
    } else if (state === 'menu' || state === 'gameover') {
      updateEffects(dt);
      if (state === 'gameover') updateMotesIdle(dt);
      updateAmbient(dt);
    }
  }
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    if (!(dt > 0)) dt = 1 / 60;
    dt = Math.min(dt, 0.05);
    tick(dt);
    render();
  }

  // ---------- input ----------
  function canvasPos(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // Enter/Space only drive the current screen's primary button when nothing else
  // (other than body / that button) holds focus.
  function primaryButtonFor(s) {
    if (s === 'menu') return el.startBtn;
    if (s === 'gameover') return el.retryBtn;
    if (s === 'paused') return el.resumeBtn;
    return null;
  }
  function primaryFocusOk() {
    const ae = document.activeElement;
    return !ae || ae === document.body || ae === document.documentElement || ae === primaryButtonFor(state);
  }

  window.addEventListener('keydown', function (e) {
    const code = e.code;
    if (code === 'KeyM') {
      if (!e.repeat) toggleMute();
      return;
    }
    if (state === 'playing') {
      if (code === 'Space') {
        e.preventDefault();
        if (!e.repeat) togglePhase();
        return;
      }
      if (MOVE_KEYS.has(code)) {
        e.preventDefault();
        keys.add(code);
        pointer.active = false;
        return;
      }
      if (code === 'KeyP' || code === 'Escape') {
        e.preventDefault();
        if (!e.repeat) pauseGame();
        return;
      }
      return;
    }
    if (state === 'paused') {
      if (code === 'KeyP' || code === 'Escape') {
        e.preventDefault();
        if (!e.repeat) resumeGame();
        return;
      }
      if ((code === 'Enter' || code === 'Space') && primaryFocusOk()) {
        e.preventDefault();
        if (!e.repeat) resumeGame();
      }
      return;
    }
    if ((code === 'Enter' || code === 'Space' || (code === 'KeyR' && state === 'gameover')) && primaryFocusOk()) {
      e.preventDefault();
      if (!e.repeat) startGame();
    }
  });
  window.addEventListener('keyup', function (e) { keys.delete(e.code); });

  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  canvas.addEventListener('pointerdown', function (e) {
    if (state !== 'playing') return;
    const p = canvasPos(e);
    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;
      pointer.x = p.x; pointer.y = p.y; pointer.active = true;
      togglePhase();
      return;
    }
    if (stick.active) {
      // second finger while steering = toggle phase
      togglePhase();
      return;
    }
    stick.active = true;
    stick.id = e.pointerId;
    stick.ax = p.x; stick.ay = p.y; stick.x = p.x; stick.y = p.y;
    stick.moved = 0;
    stick.t0 = performance.now();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    if (e.cancelable) e.preventDefault();
  });

  canvas.addEventListener('pointermove', function (e) {
    const p = canvasPos(e);
    if (e.pointerType === 'mouse') {
      pointer.x = p.x; pointer.y = p.y;
      if (state === 'playing') pointer.active = true;
      return;
    }
    if (stick.active && e.pointerId === stick.id) {
      stick.x = p.x; stick.y = p.y;
      stick.moved = Math.max(stick.moved, Math.hypot(p.x - stick.ax, p.y - stick.ay));
      if (e.cancelable) e.preventDefault();
    }
  });

  function endTouch(e) {
    if (stick.active && e.pointerId === stick.id) {
      const tap = e.type === 'pointerup' && stick.moved < 10 && (performance.now() - stick.t0) < 280;
      stick.active = false;
      stick.id = null;
      if (tap && state === 'playing') togglePhase();
    }
  }
  canvas.addEventListener('pointerup', endTouch);
  canvas.addEventListener('pointercancel', endTouch);

  el.startBtn.addEventListener('click', function () { startGame(); });
  el.retryBtn.addEventListener('click', function () { startGame(); });
  el.resumeBtn.addEventListener('click', function () { resumeGame(); });
  el.phaseBtn.addEventListener('click', function () {
    if (state === 'playing') togglePhase();
    try { el.phaseBtn.blur(); } catch (e) { /* ignore */ }
  });
  el.muteBtn.addEventListener('click', function () {
    toggleMute();
    try { el.muteBtn.blur(); } catch (e) { /* ignore */ }
  });
  el.pauseBtn.addEventListener('click', function () {
    pauseGame();
    try { el.pauseBtn.blur(); } catch (e) { /* ignore */ }
  });

  window.addEventListener('blur', function () {
    if (state === 'playing') pauseGame();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state === 'playing') pauseGame();
  });
  window.addEventListener('resize', resize);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', resize);
  }

  // ---------- boot ----------
  buildSprites();
  resize();
  player.x = W / 2; player.y = H / 2;
  updateMuteUi();
  syncHud();
  setState('menu');
  requestAnimationFrame(function (now) {
    lastTime = now;
    requestAnimationFrame(frame);
  });

  // Read-only state snapshot for tests / tooling.
  window.__emberwake = Object.freeze({
    get snapshot() {
      return {
        state: state,
        score: score, best: best, combo: combo, mult: multiplierFor(combo),
        lives: lives, phase: phase, phaseName: PHASE_NAME[phase],
        elapsed: elapsed, tide: tideName(tideIndex()), invuln: invuln,
        player: { x: player.x, y: player.y, r: player.r },
        motes: motes.map(function (m) { return { x: m.x, y: m.y, r: m.r, kind: m.kind, age: m.age }; }),
        popups: popups.length, particles: particles.length, rings: rings.length,
        stats: { collected: stats.collected, wakes: stats.wakes, prismSpawns: stats.prismSpawns, prismCollected: stats.prismCollected, hits: stats.hits, maxCombo: stats.maxCombo },
        view: { w: W, h: H, s: S },
        hint: el.hint.textContent, muted: muted,
        reduceMotion: reduceMotion, coarsePointer: coarsePointer,
        audioState: AC ? AC.state : 'none', pointerActive: pointer.active
      };
    }
  });
})();
