// ASTRAL SURVEYOR — a single-file 2D space exploration game.
// Pilot a survey ship across a star chart, scan 8 sites, gather resources,
// dodge asteroids, mind your fuel and hull, and return home to complete
// the expedition. Keyboard (WASD / arrows) or mouse click to fly.
// No network, no libraries, no assets: everything is drawn and sounded in code.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);

// ---------- deterministic random ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seed = Number(params.get('seed') || 7) >>> 0;
const rand = mulberry32(seed);
function rr(a, b) { return a + rand() * (b - a); }
function pick(arr) { return arr[Math.floor(rand() * arr.length)]; }

// ---------- world ----------
const WORLD = { w: 5200, h: 3600 };
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const fmtTime = (s) => {
  const m = Math.floor(s / 60), ss = Math.floor(s % 60);
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
};

// Sites worth reaching. Each has a resource, a reward and a survey colour.
const SITES = [
  { id: 'home', name: 'LIGHTHOUSE STATION', kind: 'Home base', x: 600, y: 600, r: 64,
    color: '#7dd3fc', resource: 'Fuel & repairs', reward: 0, blurb: 'Home. Dock here to refuel and repair.' },
  { id: 'ember', name: 'EMBER-3', kind: 'Lava world', x: 4400, y: 700, r: 86,
    color: '#fb923c', resource: 'Titanium ore', reward: 120, blurb: 'Molten rivers. Titanium veins glow under the crust.' },
  { id: 'glaciem', name: 'GLACIEM', kind: 'Ice world', x: 4600, y: 2900, r: 78,
    color: '#bae6fd', resource: 'Water ice', reward: 90, blurb: 'Frozen oceans, kilometres deep. Pure water ice.' },
  { id: 'verdant', name: 'VERDANT', kind: 'Jungle world', x: 1500, y: 2600, r: 82,
    color: '#4ade80', resource: 'Bio samples', reward: 110, blurb: 'A breathing jungle. Spores drift above the canopy.' },
  { id: 'derelict', name: 'GHOST FREIGHTER', kind: 'Derelict ship', x: 2600, y: 1200, r: 58,
    color: '#c084fc', resource: 'Alien relics', reward: 140, blurb: 'A freighter, silent for a century. Its hold is full.' },
  { id: 'spire', name: 'CRYSTAL SPIRE', kind: 'Crystal field', x: 3400, y: 2600, r: 70,
    color: '#f0abfc', resource: 'Resonant crystals', reward: 130, blurb: 'Crystals hum in chorus when the scanner passes.' },
  { id: 'aurelia', name: 'AURELIA', kind: 'Gas giant', x: 900, y: 1750, r: 110,
    color: '#fbbf24', resource: 'Helium-3', reward: 100, blurb: 'Storm bands hide rich Helium-3 in the high clouds.' },
  { id: 'anomaly', name: 'THE WHISPER', kind: 'Anomaly', x: 4100, y: 1750, r: 66,
    color: '#f472b6', resource: 'Exotic matter', reward: 160, blurb: 'Something sings inside the anomaly. Scan it — carefully.' },
  { id: 'kepler', name: 'KEPLER RELAY', kind: 'Comet relay', x: 3050, y: 3300, r: 56,
    color: '#67e8f9', resource: 'Signal archives', reward: 95, blurb: 'A comet trailing a century of relayed signals.' },
];

// Precomputed crater spots per site (fixed at load so they never flicker).
for (const site of SITES) {
  site.craters = Array.from({ length: 6 }, (_, i) => ({
    a: i * 1.7 + site.x, d: 0.45 + (i % 3) * 0.05, r: 0.12 + (i % 4) * 0.03,
  }));
}

const ASTEROID_COUNT = 26;
const PICKUPS = [];
function buildWorld() {
  const asteroids = [];
  for (let i = 0; i < ASTEROID_COUNT; i++) {
    let x, y, tries = 0;
    do {
      x = rr(200, WORLD.w - 200); y = rr(200, WORLD.h - 200); tries++;
    } while (tries < 20 && SITES.some((s) => dist(x, y, s.x, s.y) < s.r + 220));
    asteroids.push({
      x, y, r: rr(16, 42), a: rr(0, TAU), va: rr(-0.4, 0.4),
      vx: rr(-14, 14), vy: rr(-14, 14), verts: Array.from({ length: 9 }, () => rr(0.75, 1.15)),
      shade: pick(['#8b8fa3', '#7a7f92', '#9aa0b5']),
    });
  }
  const pickupSpots = [
    ['fuel', 1300, 1100], ['fuel', 2300, 3000], ['fuel', 3900, 1100], ['fuel', 4800, 2000],
    ['fuel', 1800, 1900], ['fuel', 3100, 600],
    ['repair', 1100, 2900], ['repair', 3600, 2100], ['repair', 4700, 1200],
    ['data', 2100, 800], ['data', 2900, 3200], ['data', 4300, 2500], ['data', 700, 2400],
  ];
  PICKUPS.length = 0;
  for (const [kind, x, y] of pickupSpots) {
    PICKUPS.push({ kind, x: x + rr(-60, 60), y: y + rr(-60, 60), taken: false, bob: rr(0, TAU) });
  }
  // Parallax star layers and nebulae, fixed per seed.
  const stars = [];
  for (let layer = 0; layer < 3; layer++) {
    const n = [130, 90, 55][layer];
    for (let i = 0; i < n; i++) {
      stars.push({ x: rr(0, WORLD.w), y: rr(0, WORLD.h), r: rr(0.6, 1.8 - layer * 0.3),
        layer, tw: rr(0, TAU), warm: rand() < 0.25 });
    }
  }
  const nebulae = [];
  const nebColors = ['88, 60, 160', '30, 90, 140', '160, 60, 90', '40, 120, 90'];
  for (let i = 0; i < 9; i++) {
    nebulae.push({ x: rr(300, WORLD.w - 300), y: rr(300, WORLD.h - 300),
      r: rr(320, 620), color: nebColors[i % nebColors.length], a: rr(0.05, 0.10) });
  }
  return { asteroids, stars, nebulae };
}
let world = buildWorld();

// ---------- audio (synthesised, no assets) ----------
let audioCtx = null, muted = false;
function beep(freq, dur, type = 'sine', vol = 0.12, slide = 0) {
  if (muted || !audioCtx) return;
  try {
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  } catch { /* audio is best-effort */ }
}
function ensureAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* no audio */ }
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
}
const sfx = {
  scanTick: () => beep(880, 0.06, 'sine', 0.05),
  surveyed: () => { beep(523, 0.12, 'triangle', 0.12); setTimeout(() => beep(784, 0.18, 'triangle', 0.12), 110); },
  pickup: () => beep(660, 0.1, 'sine', 0.1, 220),
  hit: () => beep(110, 0.25, 'sawtooth', 0.16, -60),
  win: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.25, 'triangle', 0.12), i * 140)),
  lose: () => [330, 262, 196].forEach((f, i) => setTimeout(() => beep(f, 0.3, 'sawtooth', 0.1), i * 170)),
  click: () => beep(440, 0.05, 'square', 0.04),
};

// ---------- game state ----------
function freshState() {
  return {
    mode: 'title', // title | play | paused | over | win
    time: 0, score: 0, credits: 0,
    ship: { x: SITES[0].x + 130, y: SITES[0].y, vx: 0, vy: 0, angle: -Math.PI / 2, thrusting: false },
    fuel: 100, hull: 100,
    surveyed: new Set(), scanTarget: null, scanProgress: 0,
    log: [],
    particles: [], shake: 0, invuln: 0, flash: 0,
    autopilot: null, docked: false, inRadiation: false,
    best: 0, winStats: null, overReason: '',
    toast: '', toastT: 0,
  };
}
let G = freshState();
try { G.best = Number(localStorage.getItem('astral-surveyor-best') || 0) || 0; } catch { /* no storage */ }

function logLine(text) {
  G.log.unshift(`[${fmtTime(G.time)}] ${text}`);
  if (G.log.length > 40) G.log.length = 40;
}
function toast(text) { G.toast = text; G.toastT = 3; }
function addCredits(n, why) {
  G.credits += n; G.score += n;
  logLine(`+${n} cr — ${why}`);
}

// ---------- input ----------
const keys = {};
let mouse = { x: 0, y: 0, down: false };
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  ensureAudio();
  keys[e.key.toLowerCase()] = true;
  if (e.key === 'Enter' || e.key === ' ') startOrRestart();
  if (e.key.toLowerCase() === 'r' && (G.mode === 'over' || G.mode === 'win')) restart();
  if (e.key.toLowerCase() === 'p' && G.mode === 'play') G.mode = 'paused';
  else if (e.key.toLowerCase() === 'p' && G.mode === 'paused') G.mode = 'play';
  if (e.key.toLowerCase() === 'm') { muted = !muted; toast(muted ? 'Sound off (M to turn on)' : 'Sound on'); }
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('mousedown', (e) => {
  ensureAudio();
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.down = true;
  if (G.mode === 'title') { startOrRestart(); return; }
  if (G.mode === 'over' || G.mode === 'win') { restart(); return; }
  if (G.mode !== 'play') return;
  // Click to fly: set an autopilot destination in world coordinates.
  const cam = camera();
  G.autopilot = { x: mouse.x + cam.x, y: mouse.y + cam.y };
  sfx.click();
});
addEventListener('mouseup', () => { mouse.down = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function startOrRestart() {
  if (G.mode === 'title' || G.mode === 'over' || G.mode === 'win') {
    if (G.mode === 'title') { G.mode = 'play'; logLine('Expedition launched from Lighthouse Station.'); }
    else restart();
  }
}
function restart() {
  const best = G.best;
  world = buildWorld();
  G = freshState();
  G.best = best;
  G.mode = 'play';
  logLine('Expedition launched from Lighthouse Station.');
}

// ---------- camera ----------
let view = { w: 1280, h: 800, dpr: 1 };
function resize() {
  view.dpr = Math.min(2, window.devicePixelRatio || 1);
  view.w = window.innerWidth; view.h = window.innerHeight;
  canvas.width = Math.floor(view.w * view.dpr);
  canvas.height = Math.floor(view.h * view.dpr);
}
addEventListener('resize', resize);
resize();
function camera() {
  const s = G.ship;
  return {
    x: clamp(s.x - view.w / 2, 0, Math.max(0, WORLD.w - view.w)),
    y: clamp(s.y - view.h / 2, 0, Math.max(0, WORLD.h - view.h)),
  };
}

// ---------- update ----------
function spawnParticles(x, y, n, color, speed = 120) {
  for (let i = 0; i < n; i++) {
    const a = rr(0, TAU), sp = rr(speed * 0.3, speed);
    G.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: rr(0.3, 0.9), max: 0.9, color, r: rr(1.5, 3.5) });
  }
}

function update(dt) {
  if (G.mode !== 'play') return;
  G.time += dt;
  if (G.toastT > 0) G.toastT -= dt;
  if (G.invuln > 0) G.invuln -= dt;
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 30);
  if (G.flash > 0) G.flash -= dt;

  const s = G.ship;
  // --- steering: keys override autopilot ---
  let ax = 0, ay = 0;
  const kx = (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0);
  const ky = (keys['s'] || keys['arrowdown'] ? 1 : 0) - (keys['w'] || keys['arrowup'] ? 1 : 0);
  if (kx || ky) {
    G.autopilot = null;
    const len = Math.hypot(kx, ky);
    ax = (kx / len) * 300; ay = (ky / len) * 300;
  } else if (G.autopilot) {
    const d = dist(s.x, s.y, G.autopilot.x, G.autopilot.y);
    if (d < 24) { G.autopilot = null; }
    else {
      const sp = clamp(d * 1.6, 60, 300);
      const want = Math.atan2(G.autopilot.y - s.y, G.autopilot.x - s.x);
      ax = Math.cos(want) * sp * 1.4; ay = Math.sin(want) * sp * 1.4;
    }
  }
  if (keys[' ']) { // brake
    s.vx *= Math.pow(0.02, dt); s.vy *= Math.pow(0.02, dt);
    G.autopilot = null;
  }
  const thrusting = (ax || ay) && G.fuel > 0;
  s.thrusting = !!thrusting;
  if (thrusting) {
    s.vx += ax * dt; s.vy += ay * dt;
    G.fuel = Math.max(0, G.fuel - 2.2 * dt);
    const target = Math.atan2(ay, ax);
    let diff = target - s.angle;
    while (diff > Math.PI) diff -= TAU;
    while (diff < -Math.PI) diff += TAU;
    s.angle += clamp(diff, -6 * dt, 6 * dt);
    if (rand() < 0.6) {
      G.particles.push({ x: s.x - Math.cos(s.angle) * 16, y: s.y - Math.sin(s.angle) * 16,
        vx: -Math.cos(s.angle) * 90 + rr(-20, 20), vy: -Math.sin(s.angle) * 90 + rr(-20, 20),
        life: 0.35, max: 0.35, color: '#fdba74', r: rr(1.5, 3) });
    }
  } else if (Math.hypot(s.vx, s.vy) > 4) {
    s.angle = Math.atan2(s.vy, s.vx);
  }
  // drag + speed cap
  const drag = Math.pow(0.4, dt);
  s.vx *= drag; s.vy *= drag;
  const spd = Math.hypot(s.vx, s.vy);
  if (spd > 340) { s.vx = (s.vx / spd) * 340; s.vy = (s.vy / spd) * 340; }
  s.x = clamp(s.x + s.vx * dt, 30, WORLD.w - 30);
  s.y = clamp(s.y + s.vy * dt, 30, WORLD.h - 30);
  if (s.x <= 30 || s.x >= WORLD.w - 30) s.vx *= -0.4;
  if (s.y <= 30 || s.y >= WORLD.h - 30) s.vy *= -0.4;

  // --- docking at home base: refuel + repair ---
  const home = SITES[0];
  G.docked = dist(s.x, s.y, home.x, home.y) < home.r + 46;
  if (G.docked) {
    if (G.fuel < 100) G.fuel = Math.min(100, G.fuel + 26 * dt);
    if (G.hull < 100) G.hull = Math.min(100, G.hull + 8 * dt);
    if (G.surveyed.size === 8 && G.mode === 'play') return finishWin();
  }

  // --- radiation around the anomaly ---
  const anom = SITES[7];
  G.inRadiation = dist(s.x, s.y, anom.x, anom.y) < anom.r + 200 && !G.surveyed.has('anomaly');
  if (G.inRadiation) {
    G.hull -= 4.5 * dt;
    if (rand() < dt * 2) toast('WARNING: radiation — hull failing near The Whisper');
    if (G.hull <= 0) return gameOver('Hull breached by the anomaly’s radiation.');
  }

  // --- scanning ---
  let nearest = null, nearestD = Infinity;
  for (const site of SITES) {
    if (site.id === 'home' || G.surveyed.has(site.id)) continue;
    const d = dist(s.x, s.y, site.x, site.y);
    if (d < site.r + 130 && d < nearestD) { nearest = site; nearestD = d; }
  }
  if (nearest) {
    if (G.scanTarget !== nearest) {
      G.scanTarget = nearest; G.scanProgress = 0;
      G.autopilot = null; // hold position while the scanner runs
      logLine(`Scanner locked on ${nearest.name} — hold still…`);
    }
    // gentle auto-brake while scanning so the ship stays in range
    s.vx *= Math.pow(0.02, dt); s.vy *= Math.pow(0.02, dt);
    G.scanProgress += dt / 2.6;
    if (rand() < dt * 6) sfx.scanTick();
    if (rand() < dt * 8) {
      const a = rr(0, TAU);
      G.particles.push({ x: nearest.x + Math.cos(a) * nearest.r, y: nearest.y + Math.sin(a) * nearest.r,
        vx: (s.x - nearest.x) * 0.2, vy: (s.y - nearest.y) * 0.2, life: 0.5, max: 0.5, color: nearest.color, r: 2 });
    }
    if (G.scanProgress >= 1) {
      G.surveyed.add(nearest.id);
      G.scanTarget = null; G.scanProgress = 0;
      addCredits(nearest.reward, `surveyed ${nearest.name} — ${nearest.resource}`);
      logLine(`${nearest.name} surveyed: ${nearest.blurb}`);
      spawnParticles(nearest.x, nearest.y, 26, nearest.color, 160);
      sfx.surveyed();
      toast(`${nearest.name} surveyed! +${nearest.reward} cr (${G.surveyed.size}/8 sites)`);
      if (G.surveyed.size === 8) {
        logLine('All 8 sites surveyed. Return to Lighthouse Station to complete the expedition.');
        toast('All sites surveyed — return to LIGHTHOUSE STATION!');
      }
    }
  } else { G.scanTarget = null; G.scanProgress = 0; }

  // --- asteroids: drift + collide ---
  for (const a of world.asteroids) {
    a.x += a.vx * dt; a.y += a.vy * dt; a.a += a.va * dt;
    if (a.x < a.r) { a.x = a.r; a.vx = Math.abs(a.vx); }
    if (a.x > WORLD.w - a.r) { a.x = WORLD.w - a.r; a.vx = -Math.abs(a.vx); }
    if (a.y < a.r) { a.y = a.r; a.vy = Math.abs(a.vy); }
    if (a.y > WORLD.h - a.r) { a.y = WORLD.h - a.r; a.vy = -Math.abs(a.vy); }
    const d = dist(s.x, s.y, a.x, a.y);
    if (d < a.r + 14 && G.invuln <= 0) {
      G.hull -= 14; G.invuln = 1.1; G.shake = 14; G.flash = 0.35;
      const push = Math.atan2(s.y - a.y, s.x - a.x);
      s.vx += Math.cos(push) * 220; s.vy += Math.sin(push) * 220;
      spawnParticles(s.x, s.y, 18, '#f87171', 200);
      sfx.hit();
      logLine(`Hull hit by an asteroid! −14 hull (${Math.max(0, Math.round(G.hull))} left)`);
      if (G.hull <= 0) return gameOver('Hull destroyed by an asteroid impact.');
    }
  }

  // --- pickups ---
  for (const p of PICKUPS) {
    if (p.taken) continue;
    p.bob += dt * 2;
    if (dist(s.x, s.y, p.x, p.y) < 34) {
      p.taken = true;
      if (p.kind === 'fuel') { G.fuel = Math.min(100, G.fuel + 30); addCredits(10, 'recovered a fuel canister (+30 fuel)'); }
      if (p.kind === 'repair') { G.hull = Math.min(100, G.hull + 25); addCredits(10, 'recovered a repair kit (+25 hull)'); }
      if (p.kind === 'data') { addCredits(50, 'recovered a lost data core'); }
      spawnParticles(p.x, p.y, 14, '#fde68a', 120);
      sfx.pickup();
    }
  }

  // --- stranded without fuel far from home ---
  if (G.fuel <= 0 && spd < 8 && !G.docked && G.mode === 'play') {
    G.strandT = (G.strandT || 0) + dt;
    if (G.strandT > 10) return gameOver('Out of fuel, adrift in deep space.');
  } else G.strandT = 0;

  // --- particles ---
  for (let i = G.particles.length - 1; i >= 0; i--) {
    const p = G.particles[i];
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.life <= 0) G.particles.splice(i, 1);
  }
}

function gameOver(reason) {
  G.mode = 'over'; G.overReason = reason;
  G.score += G.surveyed.size * 100;
  if (G.score > G.best) { G.best = G.score; try { localStorage.setItem('astral-surveyor-best', String(G.best)); } catch { /* no storage */ } }
  spawnParticles(G.ship.x, G.ship.y, 40, '#f87171', 260);
  sfx.lose();
  logLine(`MISSION FAILED — ${reason}`);
}
function finishWin() {
  G.mode = 'win';
  const timeBonus = Math.max(0, Math.round(1200 - G.time * 2));
  const hullBonus = Math.round(G.hull);
  G.score += 200 + timeBonus + hullBonus;
  G.winStats = { time: G.time, timeBonus, hullBonus, credits: G.credits };
  if (G.score > G.best) { G.best = G.score; try { localStorage.setItem('astral-surveyor-best', String(G.best)); } catch { /* no storage */ } }
  spawnParticles(G.ship.x, G.ship.y, 60, '#7dd3fc', 240);
  sfx.win();
  logLine(`EXPEDITION COMPLETE — all 8 sites surveyed, home safe. Score ${G.score}.`);
}

// ---------- rendering ----------
function drawPlanet(site, cam, t) {
  const x = site.x - cam.x, y = site.y - cam.y;
  if (x < -260 || x > view.w + 260 || y < -260 || y > view.h + 260) return;
  const r = site.r;
  // glow
  const glow = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 2.1);
  glow.addColorStop(0, site.color + '44'); glow.addColorStop(1, site.color + '00');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(x, y, r * 2.1, 0, TAU); ctx.fill();
  // body
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, site.color); g.addColorStop(1, '#0b1026');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  // surface detail
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
  ctx.globalAlpha = 0.25; ctx.fillStyle = '#04060f';
  if (site.id === 'aurelia') {
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath(); ctx.ellipse(x, y + i * r * 0.36, r * 1.05, r * 0.13, 0, 0, TAU); ctx.fill();
    }
    // ring
    ctx.globalAlpha = 0.55; ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.ellipse(x, y, r * 1.7, r * 0.42, -0.28, 0, TAU); ctx.stroke();
  } else if (site.id === 'derelict') {
    ctx.globalAlpha = 0.8; ctx.fillStyle = '#1e293b';
    ctx.fillRect(x - r * 0.7, y - r * 0.18, r * 1.4, r * 0.36);
    ctx.fillRect(x - r * 0.3, y - r * 0.55, r * 0.6, r * 0.4);
    ctx.fillStyle = '#fbbf24';
    for (let i = 0; i < 4; i++) ctx.fillRect(x - r * 0.55 + i * r * 0.3, y - r * 0.05, r * 0.12, r * 0.1);
  } else if (site.id === 'spire') {
    ctx.globalAlpha = 0.7; ctx.fillStyle = '#fdf4ff';
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 0.3, y + Math.sin(a) * r * 0.3);
      ctx.lineTo(x + Math.cos(a + 0.2) * r * 0.55, y + Math.sin(a + 0.2) * r * 0.55);
      ctx.lineTo(x + Math.cos(a + 0.45) * r * 0.3, y + Math.sin(a + 0.45) * r * 0.3);
      ctx.fill();
    }
  } else if (site.id === 'kepler') {
    ctx.globalAlpha = 0.6; ctx.fillStyle = '#a5f3fc';
    ctx.beginPath(); ctx.ellipse(x - r * 0.4, y + r * 0.5, r * 1.3, r * 0.18, 0.5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, r * 0.28, 0, TAU); ctx.fill();
  } else {
    for (const c of site.craters) {
      ctx.beginPath(); ctx.arc(x + Math.cos(c.a) * r * c.d, y + Math.sin(c.a) * r * c.d, r * c.r, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
  // surveyed check / scan ring
  if (G.surveyed.has(site.id)) {
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, r + 12, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#4ade80'; ctx.font = `bold 22px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('✓', x, y - r - 18);
  }
  if (G.scanTarget === site) {
    ctx.strokeStyle = site.color; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(x, y, r + 12, -Math.PI / 2, -Math.PI / 2 + TAU * G.scanProgress); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `bold 15px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(`SCANNING ${Math.floor(G.scanProgress * 100)}%`, x, y - r - 18);
  }
  // label
  ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.font = `bold 14px system-ui, sans-serif`; ctx.textAlign = 'center';
  ctx.fillText(site.name, x, y + r + 22);
  ctx.fillStyle = 'rgba(160,190,230,0.85)'; ctx.font = `12px system-ui, sans-serif`;
  ctx.fillText(G.surveyed.has(site.id) ? `✓ ${site.resource}` : site.kind, x, y + r + 40);
  // home base beacon pulse
  if (site.id === 'home') {
    const pulse = (t % 2) / 2;
    ctx.strokeStyle = `rgba(125,211,252,${0.7 - pulse * 0.6})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r + 14 + pulse * 34, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#e0f2fe'; ctx.font = `bold 13px system-ui, sans-serif`;
    ctx.fillText('DOCK HERE TO REFUEL', x, y + r + 58);
  }
  if (site.id === 'anomaly' && !G.surveyed.has('anomaly')) {
    ctx.strokeStyle = 'rgba(244,114,182,0.35)'; ctx.lineWidth = 2; ctx.setLineDash([8, 8]);
    ctx.beginPath(); ctx.arc(x, y, site.r + 200, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#f9a8d4'; ctx.font = `12px system-ui, sans-serif`;
    ctx.fillText('RADIATION ZONE', x, y + r + 58);
  }
}

function drawShip(cam) {
  const s = G.ship;
  const x = s.x - cam.x, y = s.y - cam.y;
  if (G.invuln > 0 && Math.floor(G.time * 12) % 2 === 0) return; // blink while invulnerable
  ctx.save();
  ctx.translate(x, y); ctx.rotate(s.angle);
  if (s.thrusting) {
    const fl = 16 + Math.sin(G.time * 40) * 6;
    const fg = ctx.createLinearGradient(-12, 0, -12 - fl, 0);
    fg.addColorStop(0, '#fde68a'); fg.addColorStop(1, 'rgba(249,115,22,0)');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.moveTo(-12, -6); ctx.lineTo(-12 - fl, 0); ctx.lineTo(-12, 6); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(-12, -11); ctx.lineTo(-6, 0); ctx.lineTo(-12, 11); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath(); ctx.arc(4, 0, 4.5, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-12, -11); ctx.lineTo(-16, -14); ctx.moveTo(-12, 11); ctx.lineTo(-16, 14); ctx.stroke();
  ctx.restore();
  // autopilot marker
  if (G.autopilot) {
    const ax = G.autopilot.x - cam.x, ay = G.autopilot.y - cam.y;
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ax, ay, 10 + Math.sin(G.time * 5) * 3, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ax - 16, ay); ctx.lineTo(ax + 16, ay); ctx.moveTo(ax, ay - 16); ctx.lineTo(ax, ay + 16); ctx.stroke();
  }
}

function drawAsteroid(a, cam) {
  const x = a.x - cam.x, y = a.y - cam.y;
  if (x < -80 || x > view.w + 80 || y < -80 || y > view.h + 80) return;
  ctx.save(); ctx.translate(x, y); ctx.rotate(a.a);
  ctx.fillStyle = a.shade;
  ctx.beginPath();
  for (let i = 0; i < a.verts.length; i++) {
    const ang = (i / a.verts.length) * TAU;
    const px = Math.cos(ang) * a.r * a.verts[i], py = Math.sin(ang) * a.r * a.verts[i];
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.arc(-a.r * 0.25, -a.r * 0.2, a.r * 0.22, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(a.r * 0.3, a.r * 0.3, a.r * 0.16, 0, TAU); ctx.fill();
  ctx.restore();
}

function drawPickup(p, cam, t) {
  if (p.taken) return;
  const x = p.x - cam.x, y = p.y - cam.y + Math.sin(p.bob) * 4;
  if (x < -40 || x > view.w + 40 || y < -40 || y > view.h + 40) return;
  const colors = { fuel: '#fb923c', repair: '#4ade80', data: '#facc15' };
  const label = { fuel: 'FUEL', repair: 'FIX', data: 'DATA' }[p.kind];
  ctx.fillStyle = colors[p.kind];
  ctx.beginPath(); ctx.arc(x, y, 13, 0, TAU); ctx.fill();
  ctx.fillStyle = '#04060f'; ctx.font = `bold 9px system-ui, sans-serif`; ctx.textAlign = 'center';
  ctx.fillText(label, x, y + 3);
  ctx.strokeStyle = colors[p.kind] + '88'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(x, y, 18 + Math.sin(t * 3 + p.bob) * 2, 0, TAU); ctx.stroke();
}

function bar(x, y, w, h, frac, color, label, text) {
  ctx.fillStyle = 'rgba(2,6,23,0.72)';
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = '#1e293b'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color; ctx.fillRect(x, y, w * clamp(frac, 0, 1), h);
  ctx.fillStyle = '#fff'; ctx.font = `bold 11px system-ui, sans-serif`; ctx.textAlign = 'left';
  ctx.fillText(label, x + 6, y + h - 4);
  ctx.textAlign = 'right'; ctx.fillText(text, x + w - 6, y + h - 4);
}

function drawHUD(t) {
  // top bar
  ctx.fillStyle = 'rgba(2,6,23,0.78)';
  ctx.fillRect(0, 0, view.w, 46);
  ctx.fillStyle = '#fff'; ctx.font = `bold 17px system-ui, sans-serif`; ctx.textAlign = 'left';
  ctx.fillText('✦ ASTRAL SURVEYOR', 14, 29);
  ctx.font = `14px system-ui, sans-serif`; ctx.fillStyle = '#fde68a';
  ctx.fillText(`◈ ${G.credits} cr`, 220, 29);
  ctx.fillStyle = '#cfe3ff';
  ctx.fillText(`Sites ${G.surveyed.size}/8`, 340, 29);
  ctx.fillText(`⏱ ${fmtTime(G.time)}`, 450, 29);
  ctx.fillText(`Score ${G.score}`, 550, 29);
  bar(view.w - 470, 13, 200, 20, G.fuel / 100, G.fuel < 25 ? '#ef4444' : '#fb923c', 'FUEL', `${Math.round(G.fuel)}%`);
  bar(view.w - 250, 13, 200, 20, G.hull / 100, G.hull < 30 ? '#ef4444' : '#4ade80', 'HULL', `${Math.round(G.hull)}%`);
  if (G.best > 0) {
    ctx.fillStyle = 'rgba(160,190,230,0.9)'; ctx.font = `12px system-ui, sans-serif`; ctx.textAlign = 'right';
    ctx.fillText(`Best ${G.best}`, view.w - 14, 66);
  }
  // objective line
  ctx.textAlign = 'left'; ctx.font = `13px system-ui, sans-serif`; ctx.fillStyle = '#bae6fd';
  const objective = G.surveyed.size < 8
    ? `Objective: scan ${8 - G.surveyed.size} more site${8 - G.surveyed.size === 1 ? '' : 's'} — fly close and hold still while the scanner runs.`
    : 'Objective: ALL SITES SURVEYED — return and dock at LIGHTHOUSE STATION!';
  ctx.fillText(objective, 14, 66);
  // mission log (bottom-left, clear of the controls hint)
  ctx.fillStyle = 'rgba(2,6,23,0.66)';
  const logLines = Math.min(5, G.log.length);
  const logH = 24 + logLines * 17;
  const logBottom = view.h - 32;
  ctx.fillRect(10, logBottom - logH, 430, logH);
  ctx.fillStyle = '#7dd3fc'; ctx.font = `bold 12px system-ui, sans-serif`; ctx.textAlign = 'left';
  ctx.fillText('MISSION LOG', 20, logBottom - logH + 17);
  ctx.font = `12px system-ui, sans-serif`; ctx.fillStyle = '#dbeafe';
  G.log.slice(0, logLines).forEach((line, i) => ctx.fillText(line.slice(0, 58), 20, logBottom - logH + 36 + i * 17));
  // controls hint
  ctx.fillStyle = 'rgba(160,190,230,0.85)'; ctx.font = `12px system-ui, sans-serif`; ctx.textAlign = 'center';
  ctx.fillText('WASD / arrows — thrust    •    Click — autopilot    •    Space — brake    •    P — pause    •    M — sound    •    R — restart', view.w / 2, view.h - 14);
  // toast
  if (G.toastT > 0 && G.toast) {
    ctx.fillStyle = 'rgba(2,6,23,0.8)';
    const tw = ctx.measureText(G.toast).width + 32;
    ctx.fillRect(view.w / 2 - tw / 2, 78, tw, 30);
    ctx.fillStyle = '#fde68a'; ctx.font = `bold 14px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(G.toast, view.w / 2, 98);
  }
  // minimap (bottom-right)
  const mw = 190, mh = 132, mx = view.w - mw - 14, my = view.h - mh - 46;
  ctx.fillStyle = 'rgba(2,6,23,0.94)'; ctx.fillRect(mx - 4, my - 4, mw + 8, mh + 8);
  ctx.strokeStyle = '#334155'; ctx.strokeRect(mx, my, mw, mh);
  const sx = mw / WORLD.w, sy = mh / WORLD.h;
  for (const site of SITES) {
    ctx.fillStyle = G.surveyed.has(site.id) ? '#4ade80' : site.color;
    ctx.beginPath(); ctx.arc(mx + site.x * sx, my + site.y * sy, site.id === 'home' ? 5 : 4, 0, TAU); ctx.fill();
  }
  for (const a of world.asteroids) {
    ctx.fillStyle = 'rgba(148,163,184,0.7)';
    ctx.fillRect(mx + a.x * sx - 1, my + a.y * sy - 1, 2, 2);
  }
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(mx + G.ship.x * sx, my + G.ship.y * sy, 3.5, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(mx + G.ship.x * sx, my + G.ship.y * sy, 6, 0, TAU); ctx.stroke();
  ctx.fillStyle = 'rgba(160,190,230,0.9)'; ctx.font = `11px system-ui, sans-serif`; ctx.textAlign = 'left';
  ctx.fillText('STAR CHART', mx, my - 8);
  // low-fuel / radiation warnings
  if (G.fuel < 25 && G.mode === 'play') {
    ctx.fillStyle = Math.floor(t * 4) % 2 ? '#ef4444' : '#fca5a5';
    ctx.font = `bold 16px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('⚠ LOW FUEL — dock at Lighthouse or grab a canister', view.w / 2, 120);
  }
  if (G.inRadiation) {
    ctx.fillStyle = '#f9a8d4'; ctx.font = `bold 15px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('☢ RADIATION — get clear of The Whisper!', view.w / 2, 142);
  }
  if (G.mode === 'paused') {
    ctx.fillStyle = 'rgba(2,6,23,0.6)'; ctx.fillRect(0, 0, view.w, view.h);
    ctx.fillStyle = '#fff'; ctx.font = `bold 34px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('PAUSED', view.w / 2, view.h / 2 - 10);
    ctx.font = `16px system-ui, sans-serif`; ctx.fillStyle = '#bae6fd';
    ctx.fillText('Press P to resume', view.w / 2, view.h / 2 + 24);
  }
}

function overlay(title, lines, accent) {
  ctx.fillStyle = 'rgba(2,6,23,0.72)'; ctx.fillRect(0, 0, view.w, view.h);
  ctx.fillStyle = accent; ctx.font = `bold 40px system-ui, sans-serif`; ctx.textAlign = 'center';
  ctx.fillText(title, view.w / 2, view.h / 2 - 90);
  ctx.fillStyle = '#e2e8f0'; ctx.font = `17px system-ui, sans-serif`;
  lines.forEach((line, i) => ctx.fillText(line, view.w / 2, view.h / 2 - 44 + i * 28));
  ctx.fillStyle = '#7dd3fc'; ctx.font = `bold 16px system-ui, sans-serif`;
  ctx.fillText('Press R or click to fly again', view.w / 2, view.h / 2 - 44 + lines.length * 28 + 22);
}

function drawTitle(t) {
  // title backdrop: slow drift over the home system
  const cam = { x: clamp(600 - view.w / 2, 0, WORLD.w - view.w), y: clamp(600 - view.h / 2, 0, WORLD.h - view.h) };
  drawSpace(cam, t);
  ctx.fillStyle = 'rgba(2,6,23,0.55)'; ctx.fillRect(0, 0, view.w, view.h);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#7dd3fc'; ctx.font = `bold ${Math.min(64, view.w / 14)}px system-ui, sans-serif`;
  ctx.fillText('✦ ASTRAL SURVEYOR ✦', view.w / 2, view.h / 2 - 110);
  ctx.fillStyle = '#e2e8f0'; ctx.font = `19px system-ui, sans-serif`;
  ctx.fillText('Chart the unknown. Scan 8 worlds. Bring the ship home.', view.w / 2, view.h / 2 - 66);
  ctx.fillStyle = '#bae6fd'; ctx.font = `15px/1.9 system-ui, sans-serif`;
  const how = [
    'WASD / arrow keys — thrust      •      Click anywhere — autopilot',
    'Hold still near a planet to scan it  •  Space — brake  •  P — pause  •  M — sound',
    'Watch your FUEL and HULL. Dock at LIGHTHOUSE STATION to refuel and repair.',
    'Beware asteroids — and the radiation singing around THE WHISPER.',
  ];
  how.forEach((line, i) => ctx.fillText(line, view.w / 2, view.h / 2 - 18 + i * 28));
  ctx.fillStyle = '#fde68a'; ctx.font = `bold 20px system-ui, sans-serif`;
  ctx.fillText(Math.floor(t * 2) % 2 ? '▶  CLICK OR PRESS ENTER TO LAUNCH  ◀' : 'CLICK OR PRESS ENTER TO LAUNCH', view.w / 2, view.h / 2 + 130);
  if (G.best > 0) {
    ctx.fillStyle = '#94a3b8'; ctx.font = `14px system-ui, sans-serif`;
    ctx.fillText(`Best expedition score: ${G.best}`, view.w / 2, view.h / 2 + 162);
  }
}

function drawSpace(cam, t) {
  ctx.fillStyle = '#04060f'; ctx.fillRect(0, 0, view.w, view.h);
  // nebulae
  for (const n of world.nebulae) {
    const x = n.x - cam.x, y = n.y - cam.y;
    if (x < -n.r || x > view.w + n.r || y < -n.r || y > view.h + n.r) continue;
    const g = ctx.createRadialGradient(x, y, 0, x, y, n.r);
    g.addColorStop(0, `rgba(${n.color},${n.a})`); g.addColorStop(1, `rgba(${n.color},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, n.r, 0, TAU); ctx.fill();
  }
  // stars (parallax by layer, wrapped to the viewport so density stays even)
  const mod = (v, m) => ((v % m) + m) % m;
  for (const st of world.stars) {
    const f = 0.25 + st.layer * 0.25;
    const x = mod(st.x - cam.x * f, view.w);
    const y = mod(st.y - cam.y * f, view.h);
    const tw = 0.55 + 0.45 * Math.sin(t * 1.5 + st.tw);
    ctx.globalAlpha = tw;
    ctx.fillStyle = st.warm ? '#fde68a' : '#e0e7ff';
    ctx.beginPath(); ctx.arc(x, y, st.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // world border
  ctx.strokeStyle = 'rgba(125,211,252,0.25)'; ctx.lineWidth = 2; ctx.setLineDash([14, 10]);
  ctx.strokeRect(-cam.x, -cam.y, WORLD.w, WORLD.h);
  ctx.setLineDash([]);
}

function draw() {
  const t = performance.now() / 1000;
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  if (G.mode === 'title') { drawTitle(t); return; }
  let cam = camera();
  if (G.shake > 0) { cam.x += rr(-G.shake, G.shake) * 0.5; cam.y += rr(-G.shake, G.shake) * 0.5; }
  drawSpace(cam, t);
  for (const site of SITES) drawPlanet(site, cam, t);
  for (const p of PICKUPS) drawPickup(p, cam, t);
  for (const a of world.asteroids) drawAsteroid(a, cam);
  // particles
  for (const p of G.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x - cam.x, p.y - cam.y, p.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  drawShip(cam);
  if (G.flash > 0) {
    ctx.fillStyle = `rgba(239,68,68,${G.flash * 0.5})`;
    ctx.fillRect(0, 0, view.w, view.h);
  }
  drawHUD(t);
  if (G.mode === 'over') {
    overlay('MISSION FAILED', [
      G.overReason,
      `Sites surveyed: ${G.surveyed.size}/8    •    Credits: ${G.credits}    •    Time: ${fmtTime(G.time)}`,
      `Score: ${G.score}    •    Best: ${G.best}`,
    ], '#f87171');
  } else if (G.mode === 'win') {
    const w = G.winStats || { time: G.time, timeBonus: 0, hullBonus: 0, credits: G.credits };
    overlay('✦ EXPEDITION COMPLETE ✦', [
      'All 8 sites surveyed — and the ship came home.',
      `Credits earned: ${w.credits}    •    Time: ${fmtTime(w.time)} (bonus +${w.timeBonus})`,
      `Hull bonus +${w.hullBonus}    •    Return bonus +200`,
      `FINAL SCORE: ${G.score}    •    Best: ${G.best}`,
    ], '#4ade80');
  }
}

// ---------- screenshot presets (?shot=...&seed=...) ----------
function applyShotPreset() {
  const shot = params.get('shot');
  if (!shot) return;
  const home = SITES[0];
  if (shot === 'start') { G.mode = 'title'; return; }
  if (shot === 'play' || shot === 'survey') {
    G.mode = 'play';
    G.time = 214; G.credits = 340; G.score = 340;
    G.fuel = 62; G.hull = 88;
    ['ember', 'glaciem', 'verdant'].forEach((id) => G.surveyed.add(id));
    G.log.unshift('[03:12] VERDANT surveyed: A breathing jungle. Spores drift above the canopy.');
    G.log.unshift('[02:41] +110 cr — surveyed VERDANT — Bio samples');
    G.log.unshift('[01:58] GLACIEM surveyed: Frozen oceans, kilometres deep. Pure water ice.');
    G.log.unshift('[01:20] +90 cr — surveyed GLACIEM — Water ice');
    G.log.unshift('[00:47] EMBER-3 surveyed: Molten rivers. Titanium veins glow under the crust.');
    G.log.unshift('[00:12] Expedition launched from Lighthouse Station.');
    if (shot === 'play') {
      G.ship.x = 2320; G.ship.y = 1380; G.ship.vx = 90; G.ship.vy = -40; G.ship.angle = -0.4; G.ship.thrusting = true;
    } else {
      const spire = SITES[5];
      G.ship.x = spire.x - spire.r - 90; G.ship.y = spire.y + 30;
      G.ship.vx = 0; G.ship.vy = 0; G.ship.angle = 0.3;
      G.scanTarget = spire; G.scanProgress = 0.62;
      G.time = 318; G.credits = 470; G.score = 470;
    }
    return;
  }
  if (shot === 'end') {
    G.mode = 'win';
    G.time = 482; G.credits = 940; G.score = 1846; G.best = 1846;
    SITES.forEach((s) => { if (s.id !== 'home') G.surveyed.add(s.id); });
    G.ship.x = home.x + 40; G.ship.y = home.y;
    G.winStats = { time: 482, timeBonus: 236, hullBonus: 70, credits: 940 };
    G.log.unshift('[08:02] EXPEDITION COMPLETE — all 8 sites surveyed, home safe. Score 1846.');
    return;
  }
  if (shot === 'over') {
    G.mode = 'over'; G.time = 301; G.credits = 210; G.score = 410; G.best = 1846;
    G.hull = 0; G.overReason = 'Hull destroyed by an asteroid impact.';
    ['ember', 'glaciem'].forEach((id) => G.surveyed.add(id));
    G.ship.x = 3000; G.ship.y = 2000;
    return;
  }
}
applyShotPreset();

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Test hook for scripted play-testing (not part of gameplay).
window.__game = {
  get state() { return G.mode; },
  get score() { return G.score; },
  get credits() { return G.credits; },
  get fuel() { return G.fuel; },
  get hull() { return G.hull; },
  get surveyed() { return G.surveyed.size; },
  get ship() { return { x: G.ship.x, y: G.ship.y }; },
  get log() { return G.log.slice(); },
  start() { startOrRestart(); },
  restart() { restart(); },
  warp(x, y) { G.ship.x = x; G.ship.y = y; G.ship.vx = 0; G.ship.vy = 0; G.autopilot = null; },
  site(id) { return SITES.find((s) => s.id === id); },
};
