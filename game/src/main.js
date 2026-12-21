// Merapi Ring Runner — an original offline flight game.
// Chase/cockpit flight over a volcanic coast: rice terraces, a smoking cone, a seaside
// runway and a circuit of glowing target rings. Dashboard first (mode, aircraft,
// difficulty, settings), then fly. No libraries, no network: one canvas, WebAudio synth.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
let W = 1280, H = 720, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
}
window.addEventListener('resize', resize); resize();

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
function angWrap(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
const DEG = 180 / Math.PI;

// ---------- choices on the dashboard ----------
const MODES = [
  { id: 'circuit', name: 'Ring Circuit', desc: '8 rings around the volcano. The classic run.', rings: 8, par: 150 },
  { id: 'slalom', name: 'Volcano Slalom', desc: '12 tight gates, alternating heights. For steady hands.', rings: 12, par: 210 },
  { id: 'approach', name: 'Final Approach', desc: '5 descending rings, then land on runway 36.', rings: 5, par: 120 },
];
const PLANES = [
  { id: 'kestrel', name: 'Kestrel KT-2', desc: 'Trainer. Balanced, forgiving stall.', top: 92, accel: 14, turn: 0.62, stall: 34, ringR: 88, mult: 1, body: '#e8eef4', trim: '#e4572e', wing: '#cfd9e2' },
  { id: 'albatross', name: 'Albatross G-9', desc: 'Motor-glider. Slow, stable, wide ring tolerance.', top: 68, accel: 9, turn: 0.45, stall: 26, ringR: 112, mult: 1.1, body: '#f4f1e4', trim: '#1d7874', wing: '#e6e0cb' },
  { id: 'hornet', name: 'Hornet H-7', desc: 'Jet. Fast and twitchy. Score x1.5, no mercy.', top: 138, accel: 24, turn: 0.85, stall: 46, ringR: 78, mult: 1.5, body: '#3a4656', trim: '#f2b705', wing: '#2c3542' },
];
const DIFFS = [
  { id: 'calm', name: 'Calm', wind: 0, mult: 1 },
  { id: 'breezy', name: 'Breezy', wind: 6, mult: 1.25 },
  { id: 'storm', name: 'Storm', wind: 14, mult: 1.6 },
];
const sel = { mode: 0, plane: 0, diff: 1, camera: 'chase', sound: true, invert: false };
let best = Number(localStorage.getItem('merapi-best') || 0);

// ---------- world ----------
const VOLCANO = { x: -2600, z: -5200, h: 1950, r: 3500 };
const RUNWAY = { x: 900, z: 1700, len: 1700, wid: 95 }; // heading north (36)
function terrainH(x, z) {
  const d = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
  let h = d < VOLCANO.r ? VOLCANO.h * Math.pow(1 - d / VOLCANO.r, 1.35) : 0;
  h += 90 * Math.max(0, Math.sin(x * 0.00045 + 1.7) * Math.cos(z * 0.0005)) * (x < 2600 ? 1 : 0);
  h += 45 * Math.max(0, Math.sin((x + z) * 0.0008));
  if (x > 3200) h = 0; // sea
  const rd = Math.hypot(x - RUNWAY.x, z - RUNWAY.z);
  if (rd < 1500) h *= clamp((rd - 500) / 1000, 0, 1); // flatten airfield
  return h;
}
function ringCourse(modeId) {
  if (modeId === 'slalom') {
    const pts = [];
    for (let i = 0; i < 12; i++) {
      const a = -0.35 - i * 0.42;
      pts.push({ x: -700 + Math.sin(a) * 2600 + (i % 2 ? 420 : -420), z: -400 - i * 330 + Math.cos(a) * 500, y: 520 + (i % 2 ? 260 : -60) + i * 18 });
    }
    return pts;
  }
  if (modeId === 'approach') return [
    { x: 1500, z: -2600, y: 950 }, { x: 1150, z: -900, y: 760 }, { x: 980, z: 500, y: 540 },
    { x: 920, z: 1650, y: 330 }, { x: 900, z: 2750, y: 190 },
  ];
  return [
    { x: 900, z: -100, y: 540 }, { x: 250, z: -1500, y: 680 }, { x: -850, z: -2700, y: 820 },
    { x: -2150, z: -3550, y: 980 }, { x: -3350, z: -2300, y: 820 }, { x: -2750, z: -650, y: 640 },
    { x: -1250, z: 800, y: 520 }, { x: 150, z: 1850, y: 450 },
  ];
}

// ---------- state ----------
let screen = 'dashboard'; // dashboard | play | pause | finish | crash
let S = null;
let buttons = [];
let popups = [];
let shake = 0;
const keys = {};
let mouse = { down: false, x: 0, y: 0 };

function newRun() {
  const mode = MODES[sel.mode], plane = PLANES[sel.plane];
  const rings = ringCourse(mode.id).map((p, i, arr) => {
    const nxt = arr[i + 1] || { x: RUNWAY.x, z: RUNWAY.z, y: 60 };
    const dx = nxt.x - p.x, dz = nxt.z - p.z, dy = nxt.y - p.y;
    const m = Math.hypot(dx, dy, dz) || 1;
    return { ...p, nx: dx / m, ny: dy / m, nz: dz / m, done: false, prevSide: null };
  });
  const approach = mode.id === 'approach';
  S = {
    x: approach ? 1750 : 900, z: approach ? -4200 : 3600, alt: approach ? 1150 : 470,
    heading: approach ? 0.18 : 0, pitch: 0, bank: 0, speed: plane.id === 'hornet' ? 86 : 62,
    throttle: 0.62, vy: 0, time: 0, score: 0, ringIdx: 0, rings, mode, plane,
    diff: DIFFS[sel.diff], windNow: 0, msg: '', msgT: 0, landed: false, crashWhy: '',
    centerBonus: 0, finished: false,
  };
  popups = [];
  say(`${mode.name} in the ${plane.name}. Fly through the gold ring.`);
}
function say(t) { statusEl.textContent = t; if (S) { S.msg = t; S.msgT = 4; } }

// ---------- audio (synth only) ----------
let AC = null, engineOsc = null, engineGain = null;
function audioInit() {
  if (AC || !sel.sound) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth';
    const filt = AC.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420;
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(filt).connect(engineGain).connect(AC.destination);
    engineOsc.start();
  } catch (e) { AC = null; }
}
function beep(freq, dur, type = 'sine', vol = 0.12) {
  if (!AC || !sel.sound) return;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
  o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
}
const chime = () => { beep(880, 0.18); setTimeout(() => beep(1318, 0.28), 90); };

// ---------- input ----------
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  audioInit();
  if (e.code === 'Enter' && screen === 'dashboard') startFlight();
  else if ((e.code === 'Escape' || e.code === 'KeyP') && screen === 'play') screen = 'pause';
  else if ((e.code === 'Escape' || e.code === 'KeyP') && screen === 'pause') screen = 'play';
  else if (e.code === 'KeyR' && screen !== 'dashboard') { newRun(); screen = 'play'; }
  else if (e.code === 'KeyM' && screen !== 'dashboard') screen = 'dashboard';
  else if (e.code === 'KeyC') sel.camera = sel.camera === 'chase' ? 'cockpit' : 'chase';
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
canvas.addEventListener('pointerdown', (e) => {
  audioInit();
  mouse = { down: true, x: e.clientX, y: e.clientY };
  for (const b of buttons) {
    if (e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h) { b.fn(); return; }
  }
});
canvas.addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
window.addEventListener('pointerup', () => { mouse.down = false; });

function startFlight() { audioInit(); newRun(); screen = 'play'; }

// ---------- simulation ----------
function step(dt) {
  if (!S || screen !== 'play') return;
  const p = S.plane;
  S.time += dt; S.msgT = Math.max(0, S.msgT - dt);
  // controls
  let bankIn = (keys.ArrowLeft || keys.KeyA ? -1 : 0) + (keys.ArrowRight || keys.KeyD ? 1 : 0);
  let pitchIn = (keys.ArrowUp || keys.KeyW ? 1 : 0) + (keys.ArrowDown || keys.KeyS ? -1 : 0);
  if (sel.invert) pitchIn = -pitchIn;
  if (mouse.down && screen === 'play') {
    bankIn = clamp((mouse.x - W / 2) / (W * 0.28), -1, 1);
    pitchIn = clamp((H / 2 - mouse.y) / (H * 0.28), -1, 1) * (sel.invert ? -1 : 1);
  }
  if (keys.ShiftLeft || keys.ShiftRight) S.throttle = clamp(S.throttle + dt * 0.55, 0, 1);
  if (keys.ControlLeft || keys.ControlRight) S.throttle = clamp(S.throttle - dt * 0.55, 0, 1);
  const boost = keys.Space ? 1.35 : 1;
  // wind gusts
  S.windNow = S.diff.wind * Math.sin(S.time * 0.7) * (0.6 + 0.4 * Math.sin(S.time * 2.3));
  // flight model: bank turns, pitch trades speed for climb, throttle sets target speed
  const targetBank = bankIn * 0.95 + S.windNow * 0.006;
  S.bank = lerp(S.bank, targetBank, 1 - Math.exp(-dt * 3.2));
  const stalled = S.speed < p.stall;
  const targetPitch = stalled ? -0.32 : pitchIn * 0.42;
  S.pitch = lerp(S.pitch, targetPitch, 1 - Math.exp(-dt * 2.4));
  S.heading = angWrap(S.heading + Math.sin(S.bank) * p.turn * dt * (62 / Math.max(30, S.speed)));
  const targetSpeed = (24 + S.throttle * (p.top - 24)) * boost - Math.sin(S.pitch) * 26;
  S.speed = lerp(S.speed, clamp(targetSpeed, 16, p.top * 1.25), 1 - Math.exp(-dt * 0.55));
  S.vy = Math.sin(S.pitch) * S.speed * 0.82 - (stalled ? 9 : 0);
  const fx = Math.sin(S.heading), fz = -Math.cos(S.heading);
  S.x += (fx * Math.cos(S.pitch) * S.speed + S.windNow) * dt;
  S.z += fz * Math.cos(S.pitch) * S.speed * dt;
  S.alt += S.vy * dt;
  S.alt = Math.min(S.alt, 3200);
  if (engineOsc && sel.sound) {
    engineOsc.frequency.value = 55 + S.throttle * 95 + S.speed * 0.35;
    engineGain.gain.value = screen === 'play' ? 0.028 + S.throttle * 0.03 : 0;
  }
  // rings
  const ring = S.rings[S.ringIdx];
  if (ring) {
    const dx = S.x - ring.x, dy = S.alt - ring.y, dz = S.z - ring.z;
    const side = dx * ring.nx + dy * ring.ny + dz * ring.nz;
    const radial = Math.hypot(dx - side * ring.nx, dy - side * ring.ny, dz - side * ring.nz);
    if (ring.prevSide !== null && ring.prevSide < 0 && side >= 0) {
      if (radial <= p.ringR) {
        ring.done = true;
        const center = Math.round(500 * (1 - radial / p.ringR));
        const gain = Math.round((1000 + center) * p.mult * S.diff.mult);
        S.score += gain; S.centerBonus += center; S.ringIdx += 1;
        popups.push({ text: `+${gain}${center > 380 ? '  DEAD CENTRE' : ''}`, t: 0 });
        chime(); shake = Math.max(shake, 3);
        if (S.ringIdx >= S.rings.length) {
          if (S.mode.id === 'approach') say('All rings clear. Land on runway 36, ahead and below.');
          else finishRun(false);
        } else say(`Ring ${S.ringIdx} of ${S.rings.length}. Next ring is gold.`);
      } else if (radial <= p.ringR * 2.2) {
        say('So close — outside the ring. Circle back through the gold hoop.');
        beep(220, 0.25, 'square', 0.06);
      }
    }
    ring.prevSide = side;
  }
  // ground / landing
  const ground = terrainH(S.x, S.z);
  const onRunway = Math.abs(S.x - RUNWAY.x) < RUNWAY.wid / 2 + 14 && Math.abs(S.z - RUNWAY.z) < RUNWAY.len / 2;
  if (S.alt <= ground + 7) {
    const gentle = S.vy > -9 && S.speed < 78 && Math.abs(angWrap(S.heading)) < 0.4 && Math.abs(S.bank) < 0.35;
    if (onRunway && gentle && S.mode.id === 'approach' && S.ringIdx >= S.rings.length) finishRun(true);
    else if (onRunway && gentle) { S.alt = ground + 7; S.vy = 0; say('Touchdown. This mode finishes at the last ring — take off again.'); S.speed = Math.max(S.speed, 40); }
    else crash(onRunway ? 'Hard arrival on the runway.' : (ground > 700 ? 'You flew into the volcano slope.' : 'Terrain. The terraces win this round.'));
  }
  for (const pop of popups) pop.t += dt;
  popups = popups.filter((pop) => pop.t < 1.6);
  shake = Math.max(0, shake - dt * 14);
}
function finishRun(landed) {
  S.landed = landed; S.finished = true;
  const timeBonus = Math.max(0, Math.round((S.mode.par - S.time) * 12));
  S.timeBonus = timeBonus; S.score += timeBonus + (landed ? 1500 : 0);
  if (S.score > best) { best = S.score; localStorage.setItem('merapi-best', String(best)); }
  screen = 'finish'; chime(); setTimeout(chime, 220);
  say(`Finished. Score ${S.score}.`);
}
function crash(why) {
  S.crashWhy = why; screen = 'crash'; shake = 16;
  beep(90, 0.7, 'sawtooth', 0.16);
  say(`Crashed. ${why}`);
}

// ---------- projection ----------
function projector() {
  const focal = H * 0.95;
  const fx = Math.sin(S.heading), fz = -Math.cos(S.heading);
  const rx = Math.cos(S.heading), rz = Math.sin(S.heading);
  const horizonY = H * 0.46 + Math.sin(S.pitch) * focal * 0.85;
  return function project(x, y, z) {
    const dx = x - S.x, dz = z - S.z;
    const depth = dx * fx + dz * fz;
    const right = dx * rx + dz * rz;
    if (depth < 12) return null;
    let sx = W / 2 + (right / depth) * focal;
    let sy = horizonY - ((y - S.alt) / depth) * focal;
    // roll the world opposite the bank
    const cx = W / 2, cy = H * 0.46;
    const c = Math.cos(-S.bank * 0.82), s = Math.sin(-S.bank * 0.82);
    const px = sx - cx, py = sy - cy;
    sx = cx + px * c - py * s; sy = cy + px * s + py * c;
    return { x: sx, y: sy, depth, scale: focal / depth };
  };
}
function poly(pts, fill) {
  ctx.beginPath();
  pts.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}

// ---------- scene ----------
function drawScene(t) {
  const project = projector();
  const horizonY = H * 0.46 + Math.sin(S.pitch) * H * 0.8;
  // sky
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#1d4e79'); sky.addColorStop(0.42, '#7fb2d9');
  sky.addColorStop(0.55, '#f6c177'); sky.addColorStop(0.62, '#e8906f'); sky.addColorStop(1, '#7a5a44');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  // sun + clouds (parallax by heading)
  const sunBearing = angWrap(-0.7 - S.heading);
  if (Math.abs(sunBearing) < 1.4) {
    const sx = W / 2 + Math.tan(sunBearing) * H * 0.95, sy = horizonY - H * 0.3;
    const g = ctx.createRadialGradient(sx, sy, 4, sx, sy, 150);
    g.addColorStop(0, 'rgba(255,240,200,0.95)'); g.addColorStop(0.25, 'rgba(255,205,130,0.55)'); g.addColorStop(1, 'rgba(255,205,130,0)');
    ctx.fillStyle = g; ctx.fillRect(sx - 160, sy - 160, 320, 320);
    ctx.fillStyle = '#fff3d6'; ctx.beginPath(); ctx.arc(sx, sy, 26, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,250,240,0.85)';
  for (let i = 0; i < 26; i++) {
    const seed = i * 137.5;
    const bearing = angWrap(((seed % 628) / 100) - S.heading);
    if (Math.abs(bearing) > 1.5) continue;
    const cx = W / 2 + Math.tan(bearing) * H * 0.95;
    const cy = horizonY - H * (0.16 + (seed % 23) / 90) + Math.sin(t * 0.1 + i) * 3;
    const s = 26 + (seed % 40);
    for (const [ox, oy, r] of [[0, 0, 1], [-0.9, 0.18, 0.7], [0.9, 0.15, 0.75], [0.2, -0.3, 0.65]]) {
      ctx.beginPath(); ctx.ellipse(cx + ox * s, cy + oy * s * 0.4, s * r, s * r * 0.34, 0, 0, TAU); ctx.fill();
    }
  }
  // distant ridge silhouettes
  for (const [amp, col, off] of [[0.16, 'rgba(70,95,125,0.55)', 0], [0.1, 'rgba(52,78,92,0.7)', 2.2]]) {
    ctx.beginPath(); ctx.moveTo(0, horizonY + 4);
    for (let x = 0; x <= W; x += 24) {
      const bearing = S.heading + Math.atan((x - W / 2) / (H * 0.95));
      const hgt = H * amp * (0.45 + 0.55 * Math.abs(Math.sin(bearing * 3.1 + off)) * Math.abs(Math.cos(bearing * 1.7 + off)));
      ctx.lineTo(x, horizonY - hgt + Math.sin(S.bank) * (x - W / 2) * 0.5);
    }
    ctx.lineTo(W, horizonY + 4); ctx.closePath(); ctx.fillStyle = col; ctx.fill();
  }
  // ground cells, far to near
  const CELL = 600, RANGE = 7200;
  const cells = [];
  const gx0 = Math.floor((S.x - RANGE) / CELL), gx1 = Math.floor((S.x + RANGE) / CELL);
  const gz0 = Math.floor((S.z - RANGE) / CELL), gz1 = Math.floor((S.z + RANGE) / CELL);
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
    const cx = gx * CELL + CELL / 2, cz = gz * CELL + CELL / 2;
    const d = Math.hypot(cx - S.x, cz - S.z);
    if (d < RANGE) cells.push({ gx, gz, cx, cz, d });
  }
  cells.sort((a, b) => b.d - a.d);
  for (const cell of cells) {
    const x0 = cell.gx * CELL, z0 = cell.gz * CELL;
    const corners = [[x0, z0], [x0 + CELL, z0], [x0 + CELL, z0 + CELL], [x0, z0 + CELL]]
      .map(([x, z]) => project(x, terrainH(x, z), z));
    if (corners.some((c) => !c)) continue;
    const sea = cell.cx > 3200;
    const vDist = Math.hypot(cell.cx - VOLCANO.x, cell.cz - VOLCANO.z);
    const hash = Math.abs(Math.sin(cell.gx * 12.9898 + cell.gz * 78.233) * 43758.5453) % 1;
    let col;
    if (sea) col = hash > 0.5 ? '#1f6f8b' : '#227d99';
    else if (vDist < 2150) col = hash > 0.4 ? '#5b4a42' : '#7a5c48';           // ash cone
    else if (vDist < 3600) col = hash > 0.5 ? '#2e5d3a' : '#356b42';           // forest skirt
    else if (hash > 0.86) col = '#c9b18c';                                      // village
    else col = ['#7fae4c', '#93bd55', '#6b9e46', '#a8c46a'][(cell.gx + cell.gz * 3) & 3]; // terraces
    // haze with distance
    const haze = clamp(cell.d / RANGE, 0, 1) * 0.55;
    poly(corners, col);
    if (haze > 0.04) poly(corners, `rgba(246,193,119,${haze.toFixed(2)})`);
    // terrace contour lines on near fields
    if (!sea && cell.d < 2600 && vDist >= 3200) {
      ctx.strokeStyle = 'rgba(60,90,40,0.35)'; ctx.lineWidth = 1;
      ctx.beginPath(); corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
      ctx.closePath(); ctx.stroke();
    }
  }
  drawVolcanoSmoke(project, t);
  drawRunway(project, t);
  drawTrees(project);
  drawRings(project, t);
}
function drawVolcanoSmoke(project, t) {
  const peak = project(VOLCANO.x, VOLCANO.h + 60, VOLCANO.z);
  if (!peak) return;
  for (let i = 0; i < 9; i++) {
    const age = ((t * 0.14 + i / 9) % 1);
    const x = VOLCANO.x + age * 900, y = VOLCANO.h + 90 + age * 620, z = VOLCANO.z - age * 200;
    const pt = project(x, y, z);
    if (!pt) continue;
    const r = (60 + age * 260) * pt.scale;
    ctx.fillStyle = `rgba(240,238,235,${0.5 * (1 - age)})`;
    ctx.beginPath(); ctx.ellipse(pt.x, pt.y, r, r * 0.55, 0, 0, TAU); ctx.fill();
  }
  // crater glow
  const g = ctx.createRadialGradient(peak.x, peak.y, 1, peak.x, peak.y, 40 * peak.scale + 6);
  g.addColorStop(0, 'rgba(255,140,60,0.8)'); g.addColorStop(1, 'rgba(255,140,60,0)');
  ctx.fillStyle = g; ctx.fillRect(peak.x - 60, peak.y - 30, 120, 60);
}
function drawRunway(project, t) {
  const { x, z, len, wid } = RUNWAY;
  const c = [[x - wid / 2, z - len / 2], [x + wid / 2, z - len / 2], [x + wid / 2, z + len / 2], [x - wid / 2, z + len / 2]]
    .map(([px, pz]) => project(px, 2, pz));
  if (c.some((pt) => !pt)) return;
  poly(c, '#3c4148');
  // centreline dashes + threshold bars + edge lights
  for (let i = 0; i < 14; i++) {
    const zz = z - len / 2 + 90 + i * ((len - 180) / 13);
    const a = project(x, 3, zz - 26), b = project(x, 3, zz + 26);
    if (a && b) { ctx.strokeStyle = '#f5f2e8'; ctx.lineWidth = Math.max(1, 5 * a.scale); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  }
  for (let i = -3; i <= 3; i++) {
    const a = project(x + i * 12, 3, z + len / 2 - 60), b = project(x + i * 12, 3, z + len / 2 - 150);
    if (a && b) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1, 6 * a.scale); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  }
  for (let i = 0; i <= 10; i++) {
    const zz = z - len / 2 + i * (len / 10);
    for (const side of [-1, 1]) {
      const pt = project(x + side * (wid / 2 + 8), 6, zz);
      if (pt) { ctx.fillStyle = Math.sin(t * 4 + i) > 0 ? '#ffd76a' : '#c79a2e'; ctx.beginPath(); ctx.arc(pt.x, pt.y, Math.max(1.2, 4 * pt.scale), 0, TAU); ctx.fill(); }
    }
  }
  // windsock + hangars
  const sock = project(x + 190, 46, z + 500);
  if (sock) {
    ctx.fillStyle = '#e4572e';
    ctx.beginPath(); ctx.moveTo(sock.x, sock.y);
    ctx.lineTo(sock.x + 46 * sock.scale * (1 + S.windNow * 0.05), sock.y + 7 * sock.scale);
    ctx.lineTo(sock.x, sock.y + 13 * sock.scale); ctx.closePath(); ctx.fill();
  }
  for (const [hx, hz, col] of [[x - 330, z + 350, '#8a5a44'], [x - 330, z - 60, '#74685e'], [x + 360, z - 320, '#5f7263']]) {
    const base = project(hx, 0, hz), top = project(hx, 55, hz);
    if (base && top) {
      const wpx = 150 * base.scale;
      ctx.fillStyle = col; ctx.fillRect(base.x - wpx / 2, top.y, wpx, base.y - top.y);
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(base.x - wpx / 2, top.y, wpx, Math.max(2, 8 * base.scale));
    }
  }
}
function drawTrees(project) {
  // deterministic tree/village dots near the flight path
  for (let i = 0; i < 240; i++) {
    const seed = i * 7919;
    const tx = ((seed * 37) % 9000) - 4500 + Math.round(S.x / 9000) * 9000;
    const tz = ((seed * 91) % 11000) - 7000 + Math.round(S.z / 11000) * 11000;
    if (tx > 3100 || Math.hypot(tx - VOLCANO.x, tz - VOLCANO.z) < 2100) continue;
    const base = project(tx, terrainH(tx, tz), tz);
    if (!base || base.depth > 4200 || base.depth < 60) continue;
    const hpx = 34 * base.scale;
    if (hpx < 2) continue;
    ctx.fillStyle = i % 9 === 0 ? '#b08968' : '#2f5d33';
    ctx.beginPath(); ctx.ellipse(base.x, base.y - hpx * 0.55, hpx * 0.42, hpx * 0.6, 0, 0, TAU); ctx.fill();
  }
}
function drawRings(project, t) {
  S.rings.forEach((ring, i) => {
    if (ring.done) return;
    const isNext = i === S.ringIdx;
    // ring circle basis perpendicular to its normal
    let ux = -ring.nz, uy = 0, uz = ring.nx;
    const um = Math.hypot(ux, uy, uz) || 1; ux /= um; uz /= um;
    const vx = ring.ny * uz - ring.nz * uy, vy = ring.nz * ux - ring.nx * uz, vz = ring.nx * uy - ring.ny * ux;
    const R = S.plane.ringR * (isNext ? 1 + Math.sin(t * 4) * 0.02 : 1);
    const pts = [];
    for (let k = 0; k <= 40; k++) {
      const a = (k / 40) * TAU;
      const pt = project(
        ring.x + (ux * Math.cos(a) + vx * Math.sin(a)) * R,
        ring.y + (uy * Math.cos(a) + vy * Math.sin(a)) * R,
        ring.z + (uz * Math.cos(a) + vz * Math.sin(a)) * R);
      if (pt) pts.push(pt);
    }
    if (pts.length < 8) return;
    const depth = Math.hypot(ring.x - S.x, ring.z - S.z);
    ctx.beginPath();
    pts.forEach((pt, k) => (k ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
    ctx.closePath();
    if (isNext) {
      ctx.strokeStyle = 'rgba(255,190,40,0.35)'; ctx.lineWidth = clamp(9000 / depth, 3, 22); ctx.stroke();
      ctx.strokeStyle = '#ffcf3f'; ctx.lineWidth = clamp(4200 / depth, 2, 10); ctx.stroke();
      ctx.strokeStyle = '#fff6d8'; ctx.lineWidth = clamp(1500 / depth, 1, 3.5); ctx.stroke();
      // beacon pillar so the target reads from far away
      const top = project(ring.x, ring.y + 700, ring.z), bot = project(ring.x, terrainH(ring.x, ring.z), ring.z);
      if (top && bot && depth > 700) {
        ctx.strokeStyle = 'rgba(255,207,63,0.30)'; ctx.lineWidth = 3;
        ctx.setLineDash([10, 12]); ctx.beginPath(); ctx.moveTo(bot.x, bot.y); ctx.lineTo(top.x, top.y); ctx.stroke(); ctx.setLineDash([]);
      }
    } else {
      ctx.strokeStyle = 'rgba(64,224,208,0.55)'; ctx.lineWidth = clamp(2600 / depth, 1.2, 6); ctx.stroke();
    }
  });
}

// ---------- aircraft (chase view) ----------
function drawPlane(t) {
  const p = S.plane;
  const cx = W / 2, cy = (sel.camera === 'cockpit' ? H * 0.94 : H * 0.68) + Math.sin(t * 2.1) * 3;
  const s = Math.min(W, H) / 620 * (sel.camera === 'cockpit' ? 1.05 : 1);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(S.bank * 0.9);
  ctx.scale(s, s);
  if (sel.camera === 'cockpit') {
    // nose + glareshield; instruments live in the HUD panel
    ctx.fillStyle = p.body;
    ctx.beginPath(); ctx.moveTo(-170, 200); ctx.quadraticCurveTo(-60, -120, 0, -175); ctx.quadraticCurveTo(60, -120, 170, 200); ctx.closePath(); ctx.fill();
    ctx.fillStyle = p.trim;
    ctx.beginPath(); ctx.moveTo(-170, 200); ctx.quadraticCurveTo(0, 60, 170, 200); ctx.lineTo(170, 222); ctx.quadraticCurveTo(0, 84, -170, 222); ctx.closePath(); ctx.fill();
    // spinning prop arc over the nose
    ctx.strokeStyle = 'rgba(25,30,38,0.5)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.ellipse(0, -178, 120, 15, 0, 0, TAU); ctx.stroke();
    ctx.fillStyle = p.trim; ctx.beginPath(); ctx.arc(0, -178, 10, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(20,30,44,0.92)';
    ctx.beginPath(); ctx.moveTo(-330, 260); ctx.quadraticCurveTo(0, 130, 330, 260); ctx.lineTo(330, 340); ctx.lineTo(-330, 340); ctx.closePath(); ctx.fill();
    ctx.restore();
    return;
  }
  const jet = p.id === 'hornet', glider = p.id === 'albatross';
  const span = glider ? 330 : jet ? 215 : 255;
  // wings (swept for the jet, long straight for the glider)
  for (const side of [-1, 1]) {
    ctx.fillStyle = p.wing;
    ctx.beginPath();
    ctx.moveTo(side * 18, 6);
    ctx.lineTo(side * span, jet ? 58 : 26);
    ctx.lineTo(side * span, jet ? 78 : 44);
    ctx.lineTo(side * 22, 34);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = p.trim;
    ctx.beginPath();
    ctx.moveTo(side * (span - 34), jet ? 50 : 22); ctx.lineTo(side * span, jet ? 58 : 26);
    ctx.lineTo(side * span, jet ? 78 : 44); ctx.lineTo(side * (span - 34), jet ? 68 : 40);
    ctx.closePath(); ctx.fill();
    // nav light
    ctx.fillStyle = Math.sin(t * 6) > 0 ? (side < 0 ? '#ff4444' : '#44ff77') : '#552222';
    ctx.beginPath(); ctx.arc(side * span, jet ? 68 : 35, 5, 0, TAU); ctx.fill();
  }
  // tailplane + fin
  ctx.fillStyle = p.wing;
  ctx.beginPath(); ctx.moveTo(-72, 74); ctx.lineTo(72, 74); ctx.lineTo(58, 92); ctx.lineTo(-58, 92); ctx.closePath(); ctx.fill();
  ctx.fillStyle = p.trim;
  ctx.beginPath(); ctx.moveTo(-7, 78); ctx.lineTo(0, 6); ctx.lineTo(9, 78); ctx.closePath(); ctx.fill();
  // fuselage
  const fus = ctx.createLinearGradient(-34, 0, 34, 0);
  fus.addColorStop(0, p.wing); fus.addColorStop(0.5, p.body); fus.addColorStop(1, p.wing);
  ctx.fillStyle = fus;
  ctx.beginPath();
  ctx.moveTo(0, -118);
  ctx.quadraticCurveTo(30, -70, 32, 6);
  ctx.quadraticCurveTo(30, 70, 13, 96);
  ctx.lineTo(-13, 96);
  ctx.quadraticCurveTo(-30, 70, -32, 6);
  ctx.quadraticCurveTo(-30, -70, 0, -118);
  ctx.fill();
  // canopy with sunset glint
  const can = ctx.createLinearGradient(0, -92, 0, -18);
  can.addColorStop(0, '#bfe3f2'); can.addColorStop(0.55, '#3d6e8f'); can.addColorStop(1, '#1d3548');
  ctx.fillStyle = can;
  ctx.beginPath(); ctx.ellipse(0, -52, 17, 42, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,220,170,0.75)';
  ctx.beginPath(); ctx.ellipse(-6, -72, 5, 16, -0.25, 0, TAU); ctx.fill();
  // stripe
  ctx.fillStyle = p.trim; ctx.fillRect(-31, 26, 62, 9);
  if (jet) {
    // afterburner flame when boosting
    const flame = keys.Space && screen === 'play' ? 90 + Math.sin(t * 40) * 18 : 26;
    const fg = ctx.createLinearGradient(0, 96, 0, 96 + flame);
    fg.addColorStop(0, 'rgba(160,220,255,0.95)'); fg.addColorStop(0.5, 'rgba(80,140,255,0.6)'); fg.addColorStop(1, 'rgba(80,140,255,0)');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.moveTo(-11, 96); ctx.lineTo(0, 96 + flame); ctx.lineTo(11, 96); ctx.closePath(); ctx.fill();
  } else {
    // prop disc blur at the nose
    ctx.fillStyle = 'rgba(30,34,40,0.20)';
    ctx.beginPath(); ctx.ellipse(0, -122, 62, 9, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(30,34,40,0.45)'; ctx.lineWidth = 3;
    const a = t * 55;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * 60, -122 + Math.sin(a) * 8); ctx.lineTo(-Math.cos(a) * 60, -122 - Math.sin(a) * 8); ctx.stroke();
    ctx.fillStyle = p.trim; ctx.beginPath(); ctx.arc(0, -122, 7, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

// ---------- HUD ----------
function gauge(x, y, r, frac, label, value, col) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = 'rgba(12,20,30,0.88)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,200,110,0.85)'; ctx.lineWidth = 2; ctx.stroke();
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  ctx.beginPath(); ctx.arc(x, y, r - 5, a0, a0 + (a1 - a0) * clamp(frac, 0, 1));
  ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.stroke();
  const na = a0 + (a1 - a0) * clamp(frac, 0, 1);
  ctx.strokeStyle = '#ffe9bd'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(na) * (r - 9), y + Math.sin(na) * (r - 9)); ctx.stroke();
  ctx.fillStyle = '#ffd76a'; ctx.font = `700 ${Math.round(r * 0.34)}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.fillText(value, x, y + r * 0.52);
  ctx.fillStyle = 'rgba(255,240,214,0.75)'; ctx.font = `600 ${Math.round(r * 0.24)}px system-ui, sans-serif`;
  ctx.fillText(label, x, y + r * 0.82);
}
function drawHUD(t) {
  const altFt = Math.round(S.alt * 3.281), spdKt = Math.round(S.speed * 1.944);
  const hdg = Math.round(((S.heading * DEG) % 360 + 360) % 360);
  // compass tape
  ctx.fillStyle = 'rgba(10,18,28,0.72)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 210, 14, 420, 44, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,207,63,0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.textAlign = 'center';
  const tapeBase = Math.round(hdg / 10) * 10;
  for (let d = -60; d <= 60; d += 10) {
    const deg = ((tapeBase + d) % 360 + 360) % 360;
    const x = W / 2 + (tapeBase + d - hdg) * 3.2;
    if (x < W / 2 - 200 || x > W / 2 + 200) continue;
    const label = deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W' : String(Math.round(deg / 10)).padStart(2, '0');
    ctx.fillStyle = deg % 90 === 0 ? '#ffcf3f' : 'rgba(255,240,214,0.8)';
    ctx.font = `700 ${deg % 90 === 0 ? 19 : 13}px system-ui, sans-serif`;
    ctx.fillText(label, x, 42);
  }
  ctx.fillStyle = '#ffcf3f';
  ctx.beginPath(); ctx.moveTo(W / 2 - 7, 58); ctx.lineTo(W / 2 + 7, 58); ctx.lineTo(W / 2, 68); ctx.closePath(); ctx.fill();
  // left/right data blocks
  const block = (x, title, value, sub) => {
    ctx.fillStyle = 'rgba(10,18,28,0.72)';
    ctx.beginPath(); ctx.roundRect(x, 78, 168, 86, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(140,200,230,0.45)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(160,215,240,0.9)'; ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(title, x + 14, 102);
    ctx.fillStyle = '#ffffff'; ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillText(value, x + 14, 134);
    ctx.fillStyle = 'rgba(255,240,214,0.75)'; ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText(sub, x + 14, 154);
  };
  block(18, 'ALTITUDE', `${altFt.toLocaleString()} ft`, `terrain ${Math.round(terrainH(S.x, S.z) * 3.281)} ft`);
  block(W - 186, 'AIRSPEED', `${spdKt} kt`, `heading ${String(hdg).padStart(3, '0')}°`);
  // score / rings / timer
  ctx.fillStyle = 'rgba(10,18,28,0.72)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 190, 72, 380, 52, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,207,63,0.55)'; ctx.stroke();
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'; ctx.font = '800 22px system-ui, sans-serif';
  const mm = String(Math.floor(S.time / 60)).padStart(2, '0'), ss = String(Math.floor(S.time % 60)).padStart(2, '0');
  ctx.fillText(`◎ ${Math.min(S.ringIdx, S.rings.length)}/${S.rings.length}    ${S.score.toLocaleString()} pts    ${mm}:${ss}`, W / 2, 106);
  // guidance arrow to next ring (or runway)
  const target = S.rings[S.ringIdx] || { x: RUNWAY.x, y: 40, z: RUNWAY.z };
  const bearing = Math.atan2(target.x - S.x, -(target.z - S.z));
  const rel = angWrap(bearing - S.heading);
  const dist = Math.hypot(target.x - S.x, target.z - S.z);
  ctx.save();
  ctx.translate(W / 2, 168); ctx.rotate(rel);
  ctx.fillStyle = '#ffcf3f';
  ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(11, 12); ctx.lineTo(0, 4); ctx.lineTo(-11, 12); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#ffe9bd'; ctx.font = '700 15px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(S.rings[S.ringIdx] ? `next ring ${(dist / 1000).toFixed(1)} km` : `runway 36 · ${(dist / 1000).toFixed(1)} km`, W / 2, 208);
  // instrument panel: artificial horizon + gauges + throttle
  const panelY = H - 118;
  ctx.fillStyle = 'rgba(10,16,24,0.82)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 330, panelY, 660, 104, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,200,110,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
  // artificial horizon
  const hx = W / 2 - 250, hy = panelY + 52, hr = 42;
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU); ctx.clip();
  ctx.translate(hx, hy); ctx.rotate(-S.bank); ctx.translate(0, S.pitch * 55);
  ctx.fillStyle = '#3d7ea6'; ctx.fillRect(-hr - 8, -hr - 40, (hr + 8) * 2, hr + 40);
  ctx.fillStyle = '#8a5a36'; ctx.fillRect(-hr - 8, 0, (hr + 8) * 2, hr + 40);
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-hr, 0); ctx.lineTo(hr, 0); ctx.stroke();
  ctx.restore();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU); ctx.strokeStyle = 'rgba(255,200,110,0.9)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = '#ffcf3f'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(hx - 22, hy); ctx.lineTo(hx - 7, hy); ctx.moveTo(hx + 7, hy); ctx.lineTo(hx + 22, hy); ctx.stroke();
  ctx.fillStyle = '#ffcf3f'; ctx.beginPath(); ctx.arc(hx, hy, 3, 0, TAU); ctx.fill();
  gauge(W / 2 - 130, hy, 42, S.speed / 150, 'KT', String(spdKt), '#57c7e3');
  gauge(W / 2 - 10, hy, 42, S.alt / 3200, 'ALT x100ft', String(Math.round(altFt / 100)), '#8fd14f');
  gauge(W / 2 + 110, hy, 42, (S.vy + 30) / 60, 'V/S', (S.vy >= 0 ? '+' : '') + Math.round(S.vy * 197), '#f2a65a');
  // throttle bar
  const tx = W / 2 + 185, tw = 120;
  ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,240,214,0.85)'; ctx.font = '700 12px system-ui, sans-serif';
  ctx.fillText('THROTTLE  Shift / Ctrl', tx, panelY + 30);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.roundRect(tx, panelY + 40, tw, 16, 8); ctx.fill();
  ctx.fillStyle = keys.Space ? '#ff8c42' : '#ffcf3f';
  ctx.beginPath(); ctx.roundRect(tx, panelY + 40, tw * S.throttle, 16, 8); ctx.fill();
  ctx.fillStyle = 'rgba(255,240,214,0.85)'; ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText(`wind ${S.windNow >= 0 ? '→' : '←'} ${Math.abs(Math.round(S.windNow * 1.94))} kt · ${S.diff.name}`, tx, panelY + 82);
  // warnings + message + popups
  const groundGap = S.alt - terrainH(S.x, S.z);
  let warn = '';
  if (S.speed < S.plane.stall) warn = '⚠ STALL — nose down, add throttle';
  else if (groundGap < 130 && S.vy < -4) warn = '⚠ TERRAIN — pull up';
  if (warn && Math.sin(t * 8) > -0.3) {
    ctx.textAlign = 'center'; ctx.fillStyle = '#ff5a4e'; ctx.font = '800 26px system-ui, sans-serif';
    ctx.fillText(warn, W / 2, H * 0.3);
  }
  if (S.msg && S.msgT > 0) {
    ctx.textAlign = 'center'; ctx.font = '600 17px system-ui, sans-serif';
    const wpx = ctx.measureText(S.msg).width + 36;
    ctx.fillStyle = 'rgba(10,18,28,0.72)';
    ctx.beginPath(); ctx.roundRect(W / 2 - wpx / 2, H - 168, wpx, 36, 18); ctx.fill();
    ctx.fillStyle = '#fff3d6'; ctx.fillText(S.msg, W / 2, H - 145);
  }
  popups.forEach((pop, i) => {
    ctx.textAlign = 'center';
    ctx.globalAlpha = clamp(1.6 - pop.t, 0, 1);
    ctx.fillStyle = '#ffcf3f'; ctx.font = '800 34px system-ui, sans-serif';
    ctx.fillText(pop.text, W / 2, H * 0.38 - pop.t * 46 - i * 8);
    ctx.globalAlpha = 1;
  });
  // pause / restart hint
  ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,240,214,0.65)'; ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText('Esc pause · R restart · C camera · M dashboard', W - 18, H - 16);
}

// ---------- dashboard & overlays ----------
function panel(x, y, w, h, title) {
  ctx.fillStyle = 'rgba(10,18,28,0.78)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(140,200,230,0.4)'; ctx.lineWidth = 1.5; ctx.stroke();
  if (title) {
    ctx.textAlign = 'left'; ctx.fillStyle = '#8fd0ee'; ctx.font = '800 13px system-ui, sans-serif';
    ctx.fillText(title, x + 16, y + 26);
  }
}
function optionCard(x, y, w, h, name, desc, active, fn) {
  buttons.push({ x, y, w, h, fn });
  ctx.fillStyle = active ? 'rgba(255,207,63,0.20)' : 'rgba(255,255,255,0.06)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = active ? '#ffcf3f' : 'rgba(255,255,255,0.22)'; ctx.lineWidth = active ? 2.5 : 1.2; ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = active ? '#ffdf8a' : '#ffffff'; ctx.font = '800 17px system-ui, sans-serif';
  ctx.fillText(name, x + 14, y + 26);
  ctx.fillStyle = 'rgba(240,246,250,0.82)'; ctx.font = '500 13px system-ui, sans-serif';
  wrapText(desc, x + 14, y + 48, w - 28, 17);
  if (active) { ctx.fillStyle = '#ffcf3f'; ctx.font = '800 15px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.fillText('●', x + w - 14, y + 26); }
}
function wrapText(text, x, y, maxW, lh) {
  const words = text.split(' '); let line = '', yy = y;
  for (const word of words) {
    if (ctx.measureText(line + word).width > maxW && line) { ctx.fillText(line.trim(), x, yy); line = ''; yy += lh; }
    line += word + ' ';
  }
  if (line.trim()) ctx.fillText(line.trim(), x, yy);
  return yy;
}
function bigButton(x, y, w, h, label, fn, primary = true) {
  buttons.push({ x, y, w, h, fn });
  ctx.fillStyle = primary ? '#e4572e' : 'rgba(255,255,255,0.12)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = primary ? '#ffb59a' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'; ctx.font = '800 20px system-ui, sans-serif';
  ctx.fillText(label, x + w / 2, y + h / 2 + 7);
}
function drawDashboard(t) {
  buttons = [];
  ctx.fillStyle = 'rgba(6,12,20,0.42)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff'; ctx.font = '900 54px system-ui, sans-serif';
  ctx.fillText('MERAPI RING RUNNER', W / 2, 72);
  ctx.fillStyle = '#ffdf8a'; ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillText('Thread the gold rings around a smoking volcano — over rice terraces, forest and a coastal runway.', W / 2, 100);
  const colW = Math.min(360, (W - 80) / 3);
  const x0 = W / 2 - (colW * 3 + 32) / 2, y0 = 126;
  // mode
  panel(x0, y0, colW, 300, '1 · FLIGHT PLAN');
  MODES.forEach((m, i) => optionCard(x0 + 14, y0 + 40 + i * 86, colW - 28, 78, m.name, m.desc, sel.mode === i, () => { sel.mode = i; }));
  // aircraft
  panel(x0 + colW + 16, y0, colW, 300, '2 · AIRCRAFT');
  PLANES.forEach((p, i) => optionCard(x0 + colW + 30, y0 + 40 + i * 86, colW - 28, 78, p.name, p.desc, sel.plane === i, () => { sel.plane = i; }));
  // difficulty + settings
  const x2 = x0 + (colW + 16) * 2;
  panel(x2, y0, colW, 300, '3 · WEATHER & SETTINGS');
  DIFFS.forEach((d, i) => optionCard(x2 + 14 + i * ((colW - 28) / 3), y0 + 40, (colW - 36) / 3, 62, d.name, d.wind ? `wind ${d.wind}` : 'no wind', sel.diff === i, () => { sel.diff = i; }));
  const toggles = [
    [`Camera: ${sel.camera === 'chase' ? 'Chase' : 'Cockpit'}`, () => { sel.camera = sel.camera === 'chase' ? 'cockpit' : 'chase'; }],
    [`Sound: ${sel.sound ? 'On' : 'Off'}`, () => { sel.sound = !sel.sound; if (!sel.sound && engineGain) engineGain.gain.value = 0; }],
    [`Invert pitch: ${sel.invert ? 'On' : 'Off'}`, () => { sel.invert = !sel.invert; }],
  ];
  toggles.forEach(([label, fn], i) => optionCard(x2 + 14, y0 + 116 + i * 58, colW - 28, 50, label, i === 0 ? 'C in flight switches too' : '', false, fn));
  // briefing + start
  const by = y0 + 316;
  panel(x0, by, colW * 2 + 16, 118, 'BRIEFING');
  ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(240,246,250,0.92)'; ctx.font = '500 15px system-ui, sans-serif';
  const brief = [
    '← → / A D bank and turn · ↑ ↓ pitch · Shift/Ctrl throttle · Space boost · hold mouse to steer',
    'Gold ring is next; the arrow and beacon point to it. Dead-centre passes pay up to +500.',
    'Watch the stall and terrain warnings. Esc pauses, R restarts, M returns here.',
  ];
  brief.forEach((line, i) => ctx.fillText(line, x0 + 16, by + 52 + i * 24));
  bigButton(x2, by + 6, colW, 64, '✈  TAKE OFF  (Enter)', startFlight);
  ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,240,214,0.85)'; ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText(best ? `Best score: ${best.toLocaleString()} pts` : 'No flights logged yet — set the first record.', x2 + colW / 2, by + 100);
}
function drawOverlay(title, lines, actions) {
  buttons = [];
  ctx.fillStyle = 'rgba(6,12,20,0.58)'; ctx.fillRect(0, 0, W, H);
  const w = 560, h = 150 + lines.length * 30 + actions.length * 66;
  const x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(x, y, w, h, '');
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'; ctx.font = '900 40px system-ui, sans-serif';
  ctx.fillText(title, W / 2, y + 66);
  ctx.font = '600 18px system-ui, sans-serif'; ctx.fillStyle = 'rgba(240,246,250,0.92)';
  lines.forEach((line, i) => ctx.fillText(line, W / 2, y + 108 + i * 30));
  actions.forEach(([label, fn, primary], i) => bigButton(x + 90, y + 122 + lines.length * 30 + i * 66, w - 180, 54, label, fn, primary));
}
function fmtTime(sec) { return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`; }

// ---------- screenshot staging (?shot=dashboard|play|cockpit|final) ----------
const shot = new URLSearchParams(location.search).get('shot');
function stageShot(name) {
  newRun();
  if (name === 'play' || name === 'cockpit') {
    if (name === 'cockpit') sel.camera = 'cockpit';
    S.x = 620; S.z = -760; S.alt = 640; S.heading = -0.32; S.bank = -0.38; S.pitch = 0.06;
    S.speed = 74; S.throttle = 0.78; S.ringIdx = 1; S.rings[0].done = true;
    S.score = 1480; S.time = 41; screen = 'play';
    popups = [{ text: '+1,480  DEAD CENTRE', t: 0.25 }];
  } else if (name === 'final') {
    S.x = 300; S.z = 900; S.alt = 560; S.heading = -0.5; S.bank = 0.3; S.speed = 70;
    S.ringIdx = S.rings.length; S.rings.forEach((r) => { r.done = true; });
    S.score = 12450; S.timeBonus = 1080; S.centerBonus = 2900; S.time = 132; S.finished = true;
    screen = 'finish';
  } else {
    // dashboard over a slow scenic pass, aircraft in frame
    S.x = 500; S.z = -300; S.alt = 700; S.heading = -0.42; S.bank = -0.22; S.speed = 66;
    screen = 'dashboard';
  }
}
if (shot) stageShot(shot); else { newRun(); S.x = 500; S.z = -300; S.alt = 700; S.heading = -0.42; S.bank = -0.22; }

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  const t = now / 1000;
  if (screen === 'dashboard' && !shot) {
    // gentle scenic drift behind the dashboard
    S.heading = -0.42 + Math.sin(t * 0.12) * 0.14;
    S.bank = Math.cos(t * 0.12) * 0.16;
    S.x += Math.sin(S.heading) * 22 * dt; S.z += -Math.cos(S.heading) * 22 * dt;
  }
  step(dt);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  drawScene(t);
  drawPlane(t);
  if (screen === 'play' || screen === 'pause') { buttons = []; drawHUD(t); }
  if (screen === 'dashboard') drawDashboard(t);
  else if (screen === 'pause') drawOverlay('PAUSED', [`${S.mode.name} · ${S.plane.name}`, `Rings ${S.ringIdx}/${S.rings.length} · ${S.score.toLocaleString()} pts · ${fmtTime(S.time)}`],
    [['▶  Resume  (Esc)', () => { screen = 'play'; }, true],
     ['↻  Restart flight  (R)', () => { newRun(); screen = 'play'; }, false],
     ['⌂  Dashboard  (M)', () => { screen = 'dashboard'; }, false]]);
  else if (screen === 'finish') drawOverlay(S.landed ? '✈  LANDED — RUN COMPLETE' : '🏁  RUN COMPLETE',
    [`${S.mode.name} · ${S.plane.name} · ${S.diff.name}`,
     `Rings ${S.rings.length}/${S.rings.length} · centre bonus ${S.centerBonus.toLocaleString()}`,
     `Time ${fmtTime(S.time)} (par ${fmtTime(S.mode.par)}) · time bonus +${(S.timeBonus || 0).toLocaleString()}${S.landed ? ' · landing +1,500' : ''}`,
     `SCORE  ${S.score.toLocaleString()} pts${S.score >= best ? '  ★ new best' : `  ·  best ${best.toLocaleString()}`}`],
    [['↻  Fly it again  (R)', () => { newRun(); screen = 'play'; }, true],
     ['⌂  Dashboard  (M)', () => { screen = 'dashboard'; }, false]]);
  else if (screen === 'crash') drawOverlay('💥  DOWN',
    [S.crashWhy, `Rings ${S.ringIdx}/${S.rings.length} · ${S.score.toLocaleString()} pts · ${fmtTime(S.time)}`],
    [['↻  Try again  (R)', () => { newRun(); screen = 'play'; }, true],
     ['⌂  Dashboard  (M)', () => { screen = 'dashboard'; }, false]]);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
