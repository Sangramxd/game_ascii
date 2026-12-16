/*
 * DATE: an ASCII love story -- the browser version.
 *
 * A port of game.py / render.py / screens.py. Same recipe, every frame:
 *   1. draw a tiny colour scene on an offscreen canvas (270 x 310 pixels);
 *   2. average it into a 90 x 62 grid, one value per character cell;
 *   3. "how much is drawn here" picks a character (' ' . : o # @ ...),
 *      "what colour is it" colours that character;
 *   4. write crisp text (titles, dates, choices) straight onto the grid;
 *   5. paint the grid, a status bar and some scrolling code onto the 1080 x 1920 canvas.
 *
 * URL options:  ?date=2026-12-19&time=17:00&boy=Sangram&girl=Ankita   (date / time only set where the pickers start)
 * Keys: arrows / tab = move, enter / space = choose, S = skip, R = replay. Mouse and touch work too.
 */
'use strict';

// ======================================================================== YOUR SETTINGS
// Emails: get a free access key at https://web3forms.com (type your email, the key arrives in your
// inbox) and paste it below. Web3Forms says the key is safe to put in public code; it can only ever
// send email to the address that created it.
const EMAIL = {
  web3formsKey: 'df9773c7-904d-4c91-9559-c44368873a85',            // e.g. 'a1b2c3d4-....'  (leave empty to turn emailing off)
  fallbackTo: 'connectsangrams@gmail.com',              // your email address, for an "open in your email app" fallback button
};
// The date options she can pick from. time: 'HH:MM' (24-hour) the clock spins to for that option.
const DATE_TYPES = [
  { key: 'drive',   label: 'car drive',    desc: 'windows down, our playlist on', time: '17:00' },
  { key: 'vacay',   label: '1 day vacay',  desc: 'a tiny adventure out of town',  time: '09:00' },
  { key: 'stroll',  label: 'city stroll',  desc: 'lights, walking, talking',      time: '17:00' },
  { key: 'coffee',  label: 'coffee',       desc: 'simple, warm, easy',            time: '17:00' },
  { key: 'dinner',  label: 'dinner',       desc: 'candles optional',              time: '19:00' },
  { key: 'skating', label: 'ice skating',  desc: "it's december, after all",      time: '17:00' },
  { key: 'stars',   label: 'stargazing',   desc: 'blankets + hot chocolate',      time: '20:00' },
  { key: 'custom',  label: 'suggest something...', desc: 'your idea, my plan',    time: '17:00' },
];

// ======================================================================== basics
const W = 1080, H = 1920, CW = 12, CH = 20, SH = 1240, COLS = 90, ROWS = 62, SUB = 4;
const BG = [10, 9, 16];
const PI = Math.PI, TAU = 2 * Math.PI;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const seg = (t, a, b) => clamp((t - a) / (b - a));
const ease = x => x * x * (3 - 2 * x);
const lerp = (a, b, k) => a + (b - a) * k;
function rng(seed) {                         // small seeded random generator (mulberry32)
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
                 t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const uni = (r, a, b) => a + (b - a) * r();
const randint = (r, a, b) => Math.floor(a + (b - a + 1) * r());   // inclusive

const params = new URLSearchParams(location.search);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const BOY_NAME = (params.get('boy') || 'Sangram').toUpperCase();
const GIRL_NAME = (params.get('girl') || 'Ankita').toUpperCase();
const DEAR = GIRL_NAME.toLowerCase();
const TIME_FROM_LINK = params.has('time');       // ?time=HH:MM sets where the time picker starts

// ======================================================================== canvases and font
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const scene = document.createElement('canvas');
scene.width = W / SUB; scene.height = SH / SUB;
const sctx = scene.getContext('2d', { willReadFrequently: true });
const MONO = '"DejaVu Sans Mono", Menlo, Consolas, "Liberation Mono", "Courier New", monospace';
const SANS = '"DejaVu Sans", Verdana, "Helvetica Neue", Arial, sans-serif';
const GRID_FONT = `bold 18px ${MONO}`;

// measure how much ink each candidate character uses in this browser's font, then sort light -> heavy
const RAMP_CH = " .'`,:;-~=+*ixoa%#&$@WM";
let RAMP = [], RD = [];
function buildRamp() {
  const g = document.createElement('canvas'); g.width = CW; g.height = CH;
  const gx = g.getContext('2d', { willReadFrequently: true });
  const dens = [...RAMP_CH].map(ch => {
    gx.clearRect(0, 0, CW, CH); gx.font = GRID_FONT; gx.fillStyle = '#fff'; gx.fillText(ch, 0.6, 15);
    const d = gx.getImageData(0, 0, CW, CH).data; let s = 0;
    for (let i = 3; i < d.length; i += 4) s += d[i];
    return [ch, s];
  }).sort((a, b) => a[1] - b[1]);
  const mx = dens[dens.length - 1][1] || 1;
  RAMP = dens.map(d => d[0]); RD = dens.map(d => d[1] / mx);
}

// per-cell randomness shared by every screen
const R0 = rng(3);
const THRESH = new Float32Array(ROWS * COLS).map(() => R0());
const SHIM = new Float32Array(ROWS * COLS).map(() => R0() * TAU);
const STARS = Array.from({ length: 230 }, () => ({ r: randint(R0, 0, 48), c: randint(R0, 0, COLS - 1),
  ch: ".+*'."[randint(R0, 0, 4)], ph: R0() * TAU, sp: 1 + 2 * R0() }));

// ======================================================================== drawing helpers
function paint(c, rgb, a = 1) {
  const s = `rgba(${rgb[0] * 255 | 0},${rgb[1] * 255 | 0},${rgb[2] * 255 | 0},${a})`;
  c.fillStyle = s; c.strokeStyle = s;
}
function line(c, pts, w, rgb, a = 1) {
  c.lineWidth = w; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  paint(c, rgb, a); c.stroke();
}
function disc(c, x, y, r, a0 = 0, a1 = TAU) { c.beginPath(); c.arc(x, y, Math.max(0, r), a0, a1); c.fill(); }
function rect(c, x, y, w, h) { c.fillRect(x, y, w, h); }
function poly(c, pts) { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) c.lineTo(p[0], p[1]); c.closePath(); c.fill(); }
function heart(c, x, y, s) {
  c.beginPath(); c.moveTo(x, y + s * 0.35);
  c.bezierCurveTo(x - s * 1.1, y - s * 0.45, x - s * 0.45, y - s * 1.15, x, y - s * 0.45);
  c.bezierCurveTo(x + s * 0.45, y - s * 1.15, x + s * 1.1, y - s * 0.45, x, y + s * 0.35);
  c.closePath(); c.fill();
}
const dim = (c, f = 0.72) => c.map(x => x * f);

// ======================================================================== scene -> characters
// A Grid holds one character and one colour per cell.
class Grid {
  constructor() { this.ch = new Array(ROWS * COLS).fill(' '); this.col = new Float32Array(ROWS * COLS * 3); }
  put(row, c0, text, colour) {
    if (row < 0 || row >= ROWS) return;
    for (let i = 0; i < text.length; i++) {
      const c = c0 + i; if (c < 0 || c >= COLS) continue;
      const k = row * COLS + c; this.ch[k] = text[i]; this.col.set(colour, k * 3);
    }
  }
  putC(row, text, colour, shift = 0) { this.put(row, Math.floor((COLS - text.length) / 2) + shift, text, colour); }
}

/* draw(c) paints in 1080 x 1240 "world pixels". opts: star_rows, star_k, reveal (cells appear in random order). */
function toAscii(draw, wt, overlay, opts = {}) {
  sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.clearRect(0, 0, scene.width, scene.height);
  sctx.setTransform(1 / SUB, 0, 0, 1 / SUB, 0, 0); sctx.globalAlpha = 1;
  draw(sctx);
  sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.globalAlpha = 1;
  const px = sctx.getImageData(0, 0, scene.width, scene.height).data, sw = scene.width;
  const g = new Grid();
  const sy = 5;                                          // 3 x 5 scene pixels per cell
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    let sa = 0, sr = 0, sg = 0, sb = 0;
    for (let y = r * sy; y < r * sy + sy; y++) for (let x = c * 3; x < c * 3 + 3; x++) {
      const i = (y * sw + x) * 4, a = px[i + 3];
      sa += a; sr += px[i] * a; sg += px[i + 1] * a; sb += px[i + 2] * a;
    }
    const k = r * COLS + c, alpha = sa / (15 * 255);
    if (alpha < 0.01) continue;
    const R = sr / sa / 255, G = sg / sa / 255, B = sb / sa / 255;
    const lum = 0.3 * R + 0.55 * G + 0.15 * B;
    let d = Math.pow(alpha, 1.25) * (0.72 + 0.28 * lum);
    if (d > 0.06) d = clamp(d + 0.05 * Math.sin(SHIM[k] + wt * 5));
    if (d < 0.05) continue;
    let lo = 0, hi = RD.length - 1;                       // first ramp entry at least this dense
    while (lo < hi) { const m = (lo + hi) >> 1; if (RD[m] < d) lo = m + 1; else hi = m; }
    g.ch[k] = RAMP[lo];
    const f = 255 * (0.3 + 0.7 * clamp(alpha * 1.15));
    g.col[k * 3] = Math.pow(R, 0.85) * f; g.col[k * 3 + 1] = Math.pow(G, 0.85) * f; g.col[k * 3 + 2] = Math.pow(B, 0.85) * f;
  }
  const starK = opts.star_k ?? 1, starRows = opts.star_rows ?? ROWS;
  for (const s of STARS) {
    const k = s.r * COLS + s.c;
    if (s.r < starRows && g.ch[k] === ' ') {
      const b = (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(wt * s.sp + s.ph))) * starK;
      g.ch[k] = s.ch; g.col[k * 3] = 200 * b; g.col[k * 3 + 1] = 205 * b; g.col[k * 3 + 2] = 255 * b;
    }
  }
  if (opts.reveal !== undefined && opts.reveal < 1.15) {     // build-up / break-apart effect
    for (let k = 0; k < ROWS * COLS; k++) {
      if (THRESH[k] > opts.reveal) g.ch[k] = ' ';
      else if (THRESH[k] > opts.reveal - 0.12 && g.ch[k] !== ' ') g.col.set([140, 255, 170], k * 3);
    }
  }
  if (overlay) overlay(g);
  return g;
}

// colour strings are cached so the 5,580 cells don't build new strings every frame
const styleCache = new Map();
function style(r, g, b) {
  const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  let s = styleCache.get(key);
  if (!s) { s = `rgb(${(r >> 3) * 8 + 4},${(g >> 3) * 8 + 4},${(b >> 3) * 8 + 4})`; styleCache.set(key, s); }
  return s;
}
function paintGrid(g) {
  ctx.fillStyle = `rgb(${BG})`; ctx.fillRect(0, 0, W, SH);
  ctx.font = GRID_FONT; ctx.textBaseline = 'alphabetic';
  let last = '';
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const k = r * COLS + c, ch = g.ch[k];
    if (ch === ' ') continue;
    const s = style(clamp(g.col[k * 3], 0, 255) | 0, clamp(g.col[k * 3 + 1], 0, 255) | 0, clamp(g.col[k * 3 + 2], 0, 255) | 0);
    if (s !== last) { ctx.fillStyle = s; last = s; }
    ctx.fillText(ch, c * CW + 0.6, r * CH + 15);
  }
}

// ======================================================================== status bar + scrolling code
const SHOWN_CODE = `# date_proposal.py -- a little ascii story, one frame at a time
import numpy as np, cairo
from glyphs import RAMP, ATLAS, render_cells

COLS, ROWS, FPS = 90, 62, 30
GROUND = 1000
BOY, GIRL = Person(shirt=BLUE, pants=NAVY), Person(dress=ROSE, hair=AUBURN)

# the moon, the grass and a sky full of twinkling stars
moon = glow(centre=(230, 230), r=72, halo=230)
stars = [Star(rng.integers(ROWS), rng.integers(COLS)) for _ in range(230)]
grass = tufts(n=70) + flowers(n=28, palette=[PINK, GOLD, LILAC])

# act 1: he runs to her, letter in hand
def run_cycle(phi, x):
    s = np.sin(phi)
    thigh = 0.65 * s
    knee = 0.25 + 0.9 * max(0.0, -np.cos(phi))
    arm = -0.8 * s + 0.3
    return Pose(hip=(x, 785 - 16 * abs(np.cos(phi))), lean=0.18,
                legs=(thigh, thigh - knee), arms=(arm, arm + 1.6))

x = lerp(-140, 520, ease_out(t, 0.5, 4.6))
BOY.pose = run_cycle(2 * np.pi * (x + 140) / 270, x)

# act 2: he slows down and kneels on one knee
KNEEL = Pose(hip=(520, 890), lean=0.04,
             front_leg=(np.pi / 2, 0.0), back_leg=(0.0, -np.pi / 2),
             arm=(1.95, 1.72))                # arm out, offering the letter
BOY.pose = blend(BOY.pose, KNEEL, ease(t, 4.35, 5.8))
GIRL.hands = blend(SIDES, TO_CHIN, ease(t, 5.1, 5.9))
for i in range(3):
    float_heart(above=GIRL.head, delay=0.25 * i, colour=HEARTS[i])

# act 3: the camera falls into the letter
z = ease(t, 6.7, 8.3)
scale = np.exp(lerp(0, np.log(760 / 92), z))
camera.look_at(letter.centre, zoom=scale)
world.alpha = 1 - ease(z, 0.45, 0.9)        # everything else fades away

# act 4: the envelope opens
flap = 1 - 2 * ease(t, 8.3, 9.1)           # +1 closed .. -1 open
seal.alpha = 1 - ease(t, 8.3, 8.7)
paper.rise = 0.75 * envelope.h * ease(t, 9.1, 9.9)
envelope.y += 1000 * ease(t, 9.9, 10.7)      # envelope drops away
paper.rect = blend(paper.rect, (80, 70, 1000, 1190), ease(t, 9.9, 10.7))

# act 5: the question, one letter at a time
MESSAGE = ["WILL YOU", "GO ON A", "DATE", "WITH ME?"]
typed = (t - 10.8) * 9.0
for i, line in enumerate(MESSAGE):
    for ch in line:
        write(ch, colour=RED, alpha=clip(typed - n), drop=30)
        n += 1
caption(row=6, text="dear you,")
caption(row=52, text="[ ] yes      [ ] no")
heart(at=(905, 1060), beat=7.0)

# finale: hearts everywhere
for h in hearts(n=26, spread=2.2):
    h.y = 1300 - 1450 * (t - 13.4 - h.delay) / 3.2
    h.x += 30 * np.sin(6 * h.u + h.phase)

# scene -> cells -> glyphs
def to_ascii(rgb, alpha):
    lum = rgb @ [0.30, 0.55, 0.15]
    density = alpha * (0.55 + 0.45 * lum)
    density += 0.05 * np.sin(shimmer + 5 * t)
    glyph = RAMP[np.searchsorted(RAMP_DENSITY, density)]
    colour = rgb ** 0.85 * 255
    return render_cells(glyph, colour, ATLAS)

while t < 16.0:
    frame = to_ascii(*draw_scene(t))
    emit(frame); t += 1 / FPS`.split('\n');
const LH = 30, PANEL_Y = SH, VIEW_Y = SH + 96, VIEW_H = H - VIEW_Y - 20;
let codeImg = null;
function buildCode() {
  codeImg = document.createElement('canvas');
  codeImg.width = W; codeImg.height = LH * (SHOWN_CODE.length + 4);
  const c = codeImg.getContext('2d');
  c.fillStyle = `rgb(${BG})`; c.fillRect(0, 0, codeImg.width, codeImg.height);
  c.font = `20px ${MONO}`;
  const KW = new Set(['def', 'for', 'in', 'if', 'else', 'return', 'import', 'while', 'and', 'not', 'lambda', 'with', 'as', 'from']);
  const adv = c.measureText('M').width;
  SHOWN_CODE.forEach((ln, i) => {
    let x = 28; const y = LH * (i + 1);
    if (ln.trim().startsWith('#')) { c.fillStyle = 'rgb(107,115,128)'; c.fillText(ln, x, y); return; }
    for (const tok of ln.match(/\s+|"[^"]*"|'[^']*'|[A-Za-z_]\w*|\d+\.?\d*|./g) || []) {
      if (!tok.trim()) { x += adv * tok.length; continue; }
      c.fillStyle = KW.has(tok) ? 'rgb(199,128,242)' : /^["']/.test(tok) ? 'rgb(153,217,128)' : /^\d/.test(tok) ? 'rgb(255,166,102)'
        : (tok === tok.toUpperCase() && /[A-Z]/.test(tok) && tok.length > 1) ? 'rgb(115,204,255)'
        : /^[A-Za-z_]/.test(tok) ? 'rgb(217,219,230)' : 'rgb(153,161,179)';
      c.fillText(tok, x, y); x += c.measureText(tok).width;
    }
  });
}
function paintPanel(frame, status, hearts, wt, codeFrac) {
  ctx.fillStyle = `rgb(${BG})`; ctx.fillRect(0, SH, W, H - SH);
  ctx.font = `17px ${MONO}`; ctx.fillStyle = 'rgb(115,120,140)';
  ctx.fillText(`date.ascii    frame ${String(frame).padStart(4, '0')}    cells ${(COLS * ROWS).toLocaleString('en-US')}    <3 x${String(hearts).padStart(2, '0')}`, 28, PANEL_Y + 26);
  ctx.fillStyle = 'rgb(64,69,84)'; ctx.fillRect(0, PANEL_Y + 46, W, 2);
  ctx.font = `bold 20px ${MONO}`; ctx.fillStyle = 'rgb(235,235,242)'; ctx.fillText('date_proposal.py', 28, PANEL_Y + 80);
  if (status.endsWith('_') && Math.floor(wt * 2) % 2) status = status.slice(0, -1);
  ctx.fillStyle = 'rgb(89,242,128)'; ctx.textAlign = 'right'; ctx.fillText(status, W - 28, PANEL_Y + 80); ctx.textAlign = 'left';
  const maxoff = codeImg.height - VIEW_H, off = Math.floor(maxoff * clamp(codeFrac));
  ctx.drawImage(codeImg, 0, off, W, VIEW_H, 0, VIEW_Y, W, VIEW_H);
  const hl = Math.floor(VIEW_H * 0.55 / LH) * LH - off % LH + 8;
  if (hl >= 0 && hl < VIEW_H - LH) {
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = 'rgba(30,40,60,0.6)';
    ctx.fillRect(0, VIEW_Y + hl, W, LH); ctx.globalCompositeOperation = 'source-over';
  }
}

// ======================================================================== characters
const SKIN = [0.95, 0.72, 0.55];
const vec = (a, L, d) => [d * L * Math.sin(a), L * Math.cos(a)];          // angle measured from straight down
/* skeleton from joint angles; F = near side, B = far side, d = facing (+1 right) */
function pose(hip, lean, tF, sF, tB, sB, uF, fF, uB, fB, d, k = 1) {
  const T = 150 * k, TH = 110 * k, SN = 110 * k, UA = 90 * k, FA = 85 * k;
  const [hx, hy] = hip;
  const neck = [hx + d * T * Math.sin(lean), hy - T * Math.cos(lean)];
  const head = [neck[0] + d * 55 * k * Math.sin(lean), neck[1] - 55 * k * Math.cos(lean)];
  const sh = [neck[0], neck[1] + 12 * k];
  const J = { hip, neck, head, sh };
  for (const [tag, th, sn] of [['F', tF, sF], ['B', tB, sB]]) {
    let v = vec(th, TH, d); const kn = [hx + v[0], hy + v[1]];
    v = vec(sn, SN, d); J['knee' + tag] = kn; J['foot' + tag] = [kn[0] + v[0], kn[1] + v[1]];
  }
  for (const [tag, ua, fa] of [['F', uF, fF], ['B', uB, fB]]) {
    let v = vec(ua, UA, d); const el = [sh[0] + v[0], sh[1] + v[1]];
    v = vec(fa, FA, d); J['elb' + tag] = el; J['hand' + tag] = [el[0] + v[0], el[1] + v[1]];
  }
  return J;
}
function drawBoy(c, J, d = 1) {
  const shirt = [0.30, 0.58, 1.0], pants = [0.30, 0.36, 0.72], shoe = [0.95, 0.95, 0.95], hair = [0.42, 0.24, 0.12];
  line(c, [J.sh, J.elbB, J.handB], 28, dim(shirt));
  line(c, [J.hip, J.kneeB, J.footB], 32, dim(pants));
  line(c, [J.footB, [J.footB[0] + d * 22, J.footB[1]]], 22, dim(shoe));
  line(c, [J.hip, J.neck], 74, shirt);
  line(c, [J.hip, J.kneeF, J.footF], 32, pants);
  line(c, [J.footF, [J.footF[0] + d * 22, J.footF[1]]], 22, shoe);
  const [hx, hy] = J.head;
  paint(c, SKIN); disc(c, hx, hy, 42);
  paint(c, hair); disc(c, hx - d * 4, hy - 6, 44, PI, TAU);
  line(c, [J.sh, J.elbF, J.handF], 28, shirt);
  paint(c, SKIN); disc(c, J.handF[0], J.handF[1], 15);
}
function drawGirl(c, J, d = -1, sway = 0) {
  const dress = [1.0, 0.36, 0.55], hair = [0.70, 0.36, 0.16], shoe = [1.0, 0.85, 0.3];
  const [hx, hy] = J.head;
  paint(c, hair); disc(c, hx, hy - 4, 47);
  poly(c, [[hx - d * 10, hy], [hx - d * 52 + sway, hy], [hx - d * 46 + sway * 1.6, hy + 150], [hx - d * 4, hy + 130]]);
  line(c, [J.sh, J.elbB, J.handB], 24, dim(SKIN));
  line(c, [J.hip, J.kneeB, J.footB], 24, dim(SKIN));
  line(c, [J.hip, J.kneeF, J.footF], 24, SKIN);
  for (const f of ['footB', 'footF']) line(c, [J[f], [J[f][0] + d * 18, J[f][1]]], 20, shoe);
  const [x, y] = J.hip, [nx, ny] = J.neck;
  paint(c, dress);
  poly(c, [[nx - 30, ny + 5], [nx + 30, ny + 5], [x + 32, y - 20], [x + 82, y + 115], [x - 82, y + 115], [x - 32, y - 20]]);
  paint(c, SKIN); disc(c, hx, hy, 40);
  paint(c, hair); disc(c, hx + d * 6, hy - 8, 42, 1.05 * PI, 1.95 * PI);
  line(c, [J.sh, J.elbF, J.handF], 24, SKIN);
}
const PINK_ENV = [1.0, 0.80, 0.86], FRONT_ENV = [1.0, 0.90, 0.93], PAPER = [1.0, 0.96, 0.86], RED = [0.95, 0.12, 0.30];
function envelope(c, x, y, w, h, flap = 1, rise = 0, seal = 1, alpha = 1, paper = true) {
  const x0 = x - w / 2, x1 = x + w / 2, top = y - h / 2, bot = y + h / 2;
  paint(c, PINK_ENV, 0.85 * alpha); rect(c, x0, top, w, h);
  if (flap < 0) { paint(c, dim(PINK_ENV, 0.85), 0.9 * alpha); poly(c, [[x0, top], [x1, top], [x, top + 0.55 * h * flap]]); }
  if (paper) { paint(c, PAPER, 0.3 * alpha); rect(c, x - 0.44 * w, top + 0.06 * h - rise, 0.88 * w, 0.9 * h); }
  paint(c, FRONT_ENV, alpha); poly(c, [[x0, top], [x, y + 0.08 * h], [x1, top], [x1, bot], [x0, bot]]);
  line(c, [[x0, bot], [x, y + 0.08 * h], [x1, bot]], Math.max(2, w * 0.018), dim(PINK_ENV, 0.7), alpha);
  if (flap >= 0) { paint(c, dim(PINK_ENV, 0.9), alpha); poly(c, [[x0, top], [x1, top], [x, top + 0.55 * h * flap]]); }
  if (seal > 0) { paint(c, RED, seal * alpha); heart(c, x, top + 0.52 * h * Math.max(flap, 0) + 0.06 * h, w * 0.07); }
}

// ======================================================================== the film
const T_RUN0 = 0.5, T_RUN1 = 4.6, T_KNEEL1 = 5.8, T_ZOOM0 = 6.7, T_ZOOM1 = 8.3;
const T_FLAP0 = 8.3, T_FLAP1 = 9.1, T_RISE1 = 9.9, T_OUT1 = 10.7, T_TXT0 = 10.8, T_HEARTS = 13.4, DUR = 16;
const X0 = -140, XK = 520, GIRL_X = 900;
const LINES = ['WILL YOU', 'GO ON A', 'DATE', 'WITH ME?'], YES_LINES = ['YAY!', "IT'S A", 'DATE!'];
const TOTAL = LINES.join('').length, T_TXT1 = T_TXT0 + TOTAL / 9;
const T_WAIT = T_TXT1 + 1.0;
const CHOICE_ROW = 56, YES_COL = 16, NO_COL = 29;
const ENV_W = 92, ENV_H = 60, ZOOM_END = 760 / ENV_W, CENTER = [540, 600];
const HEART_COLS = [[1.0, 0.25, 0.42], [1.0, 0.55, 0.70], [0.95, 0.15, 0.25]];
const R1 = rng(7);
const FLOWERS = Array.from({ length: 28 }, () => [uni(R1, 0, 1080), uni(R1, 1015, 1220), randint(R1, 0, 2)]);
const TUFTS = Array.from({ length: 70 }, () => [uni(R1, 0, 1080), uni(R1, 14, 34)]);
const END_HEARTS = Array.from({ length: 26 }, () => [uni(R1, 40, 1040), uni(R1, 0, 2.2), uni(R1, 22, 70), uni(R1, 0, TAU), randint(R1, 0, 2)]);

function stridePhase(t) { const u = seg(t, T_RUN0, T_RUN1); const x = lerp(X0, XK, 1 - Math.pow(1 - u, 1.7)); return TAU * (x - X0) / 270; }
const T_TALK = 4.7;                                   // the film pauses here while they talk
function runParams(x, phi) {                          // [hip, lean, legs..., arms...] mid-stride
  const s = Math.sin(phi), bend = p => 0.25 + 0.9 * Math.max(0, -Math.cos(p));
  return [[x, 785 - 16 * Math.abs(Math.cos(phi))], 0.18, 0.65 * s, 0.65 * s - bend(phi), -0.65 * s, -0.65 * s - bend(phi + PI),
          -0.8 * s + 0.3, -0.8 * s + 1.6, 0.8 * s, 0.8 * s + 1.3];
}
const currentProp = () => (FILM.dlg && DIALOGUE[FILM.dlg.attempt] ? DIALOGUE[FILM.dlg.attempt].prop : 'letter');
function talkParams(prop, wt) {                       // how he stands while they talk, for each plan
  const br = 0.03 * Math.sin(wt * 2.4);              // breathing
  if (prop === 'flower') return [[XK, 785], 0.02, 0.05, 0.05, -0.05, -0.05, 0.25, 0.6, 0.95 + br, 1.6];   // offers the flower
  if (prop === 'jump') {                              // crying, arms up, bouncing
    const j = Math.abs(Math.sin(wt * 6)), crouch = 1 - j;
    return [[XK, 785 - 70 * j + 25 * crouch], 0.0, 0.25 * crouch, -0.5 * crouch, -0.2 * crouch, -0.7 * crouch,
            2.7 + 0.2 * Math.sin(wt * 12), 2.9, 2.5 - 0.2 * Math.sin(wt * 12), 2.8];
  }
  if (prop === 'floor') {                             // lying at her feet, kicking, flower held up
    const kick = 0.35 * Math.sin(wt * 9);
    return [[XK - 40, 962], PI / 2, -PI / 2 + kick, -PI / 2 + kick * 1.6, -PI / 2 - kick, -PI / 2 - kick * 1.6,
            PI / 2 + 0.1, PI / 2, PI - 0.15 + 0.08 * Math.sin(wt * 3), PI - 0.05];
  }
  return [[XK, 785], 0.02, 0.05, 0.05, -0.05, -0.05, 0.3 + br, 0.7, -0.15, 0.15];   // just him, letter in hand
}
function boyPose(t) {
  const d = FILM.dlg;
  if (d && d.phase === 'leave') {                     // runs away to the left
    const p = clamp((FILM.gt - d.at) / 1.4), x = lerp(XK, -260, p);
    const a = runParams(x, FILM.gt * 9); a[0] = [x, a[0][1]];
    return pose(a[0], ...a.slice(1), -1);
  }
  const u = seg(t, T_RUN0, T_RUN1), x = lerp(X0, XK, 1 - Math.pow(1 - u, 1.7));
  const run = runParams(x, TAU * (x - X0) / 270);
  const talk = talkParams(currentProp(), FILM.gt || 0);
  const kneel = [[XK, 890], 0.04, PI / 2, 0, 0, -PI / 2, 1.95, 1.72, 0.3, 1.6];
  const k1 = ease(seg(t, T_RUN1 - 0.25, T_TALK)), k2 = ease(seg(t, T_TALK + 0.05, T_KNEEL1));
  const mix = (A, B, k) => [[lerp(A[0][0], B[0][0], k), lerp(A[0][1], B[0][1], k)], ...A.slice(1).map((v, i) => lerp(v, B[i + 1], k))];
  const p = mix(mix(run, talk, k1), kneel, k2);
  return pose(p[0], ...p.slice(1), 1);
}
function drawFlower(c, x, y, wt) {
  line(c, [[x, y], [x + 6, y - 70]], 7, [.35, .85, .4]);
  const fx = x + 6, fy = y - 80, sp = 0.15 * Math.sin(wt * 2);
  for (let k = 0; k < 6; k++) { const a = k * TAU / 6 + sp; paint(c, [1, .4, .6]); disc(c, fx + 16 * Math.cos(a), fy + 16 * Math.sin(a), 12); }
  paint(c, [1, .9, .35]); disc(c, fx, fy, 9);
}
function drawTears(c, J, wt) {
  for (let k = 0; k < 4; k++) {
    const ph = (wt * 1.6 + k / 4) % 1, side = k % 2 ? 1 : -1;
    paint(c, [.45, .75, 1], 1 - ph); disc(c, J.head[0] + side * 24 + side * 30 * ph, J.head[1] + 10 + 120 * ph * ph, 8);
  }
}
function girlPose(t) {
  const k = ease(seg(t, 5.1, 5.9));
  return pose([GIRL_X, 791 + 3 * Math.sin(t * 2.2)], -0.02, 0, 0, 0.05, 0.05,
              lerp(0.12, 0.55, k), lerp(0.08, 2.75, k), lerp(-0.1, 0.5, k), lerp(0, 2.6, k), -1, 0.95);
}
const letterPos = J => [J.handF[0] + 30, J.handF[1] - 18];
let FILM = { choice: null, wall: 0, dlg: null, gt: 0 };
const L_END = letterPos(boyPose(T_KNEEL1 + 1));

// the game's state, as seen by the film (set by the Game class): FILM, declared above
const yesElapsed = () => FILM.choice ? FILM.choice.elapsed(FILM.wall) : null;
function heartsT(t) {
  if (!FILM.choice) return t;
  const y = FILM.choice.elapsed(FILM.wall);
  return y === null ? -1 : T_HEARTS + y - T_CELEBRATE;
}

function drawFilm(c, t) {
  const z = ease(seg(t, T_ZOOM0, T_ZOOM1));
  const s = Math.exp(lerp(0, Math.log(ZOOM_END), z));
  const px = lerp(L_END[0], CENTER[0], z), py = lerp(L_END[1], CENTER[1], z);
  const worldA = 1 - ease(seg(z, 0.45, 0.9));
  c.save(); c.translate(px, py); c.scale(s, s); c.translate(-L_END[0], -L_END[1]);
  if (worldA > 0) {
    c.globalAlpha = worldA;
    const g = c.createRadialGradient(230, 230, 60, 230, 230, 230);
    g.addColorStop(0, 'rgba(255,242,204,0.35)'); g.addColorStop(1, 'rgba(255,242,204,0)');
    c.fillStyle = g; c.fillRect(-2000, -2000, 5000, 5000);
    paint(c, [1, 0.96, 0.82]); disc(c, 230, 230, 72);
    paint(c, [0.85, 0.8, 0.65]); disc(c, 205, 215, 14); disc(c, 255, 255, 10);
    const gr = c.createLinearGradient(0, 995, 0, 1240);
    gr.addColorStop(0, 'rgba(64,191,77,0.85)'); gr.addColorStop(1, 'rgba(38,115,51,0.35)');
    c.fillStyle = gr; c.fillRect(-2000, 1000, 5000, 600);
    for (const [x, h] of TUFTS) line(c, [[x - 8, 1002], [x, 1002 - h], [x + 8, 1002]], 5, [0.35, 0.9, 0.4], 0.9);
    for (const [x, y, ci] of FLOWERS) { paint(c, [[1, 0.5, 0.7], [1, 0.9, 0.35], [0.7, 0.7, 1]][ci]); disc(c, x, y, 9); }
    drawGirl(c, girlPose(t), -1, 6 * Math.sin(t * 1.7));
    const J = boyPose(t);
    if (!(FILM.dlg && FILM.dlg.phase === 'card')) {
      drawBoy(c, J, FILM.dlg && FILM.dlg.phase === 'leave' ? -1 : 1);
      const prop = currentProp(), talking = FILM.dlg && FILM.dlg.active;
      if (prop !== 'letter' && t < T_KNEEL1 + 0.3 && prop !== 'jump') drawFlower(c, J.handB[0], J.handB[1], FILM.gt || 0);
      if (talking && (prop === 'jump' || prop === 'floor' || FILM.dlg.phase === 'leave')) drawTears(c, J, FILM.gt || 0);
    }
    for (let i = 0; i < 3; i++) {                                    // little hearts above her
      const hp = seg(t, 5.7 + i * 0.25, 7.2 + i * 0.25);
      if (hp > 0 && hp < 1) { paint(c, HEART_COLS[i], Math.sin(hp * PI)); heart(c, GIRL_X - 40 + i * 40 + 12 * Math.sin(hp * 7 + i), 520 - hp * 160, 16 + 4 * i); }
    }
    c.globalAlpha = 1;
  }
  const [lx, ly] = t < T_KNEEL1 + 0.5 ? letterPos(boyPose(t)) : L_END;
  const hideLetter = FILM.dlg && FILM.dlg.phase === 'card';
  if (t < T_RISE1 && !hideLetter) {
    envelope(c, lx, ly, ENV_W, ENV_H, 1 - 2 * ease(seg(t, T_FLAP0, T_FLAP1)), ENV_H * 0.75 * ease(seg(t, T_FLAP1, T_RISE1)),
             1 - seg(t, T_FLAP0, T_FLAP0 + 0.4));
  }
  c.restore();
  if (t >= T_RISE1) {                                                // screen space: paper leaves the envelope
    const ylap = yesElapsed();
    c.save(); c.translate(0, ylap !== null ? -1450 * ease(seg(ylap, 2.0, 2.45)) : 0);   // letter flies up after "yes"
    const k = ease(seg(t, T_RISE1, T_OUT1));
    const ew = ENV_W * ZOOM_END, eh = ENV_H * ZOOM_END;
    envelope(c, CENTER[0], CENTER[1] + 1000 * k, ew, eh, -1, 0, 0, 1 - k, false);
    const pw0 = 0.88 * ew, ph0 = 0.9 * eh, top0 = CENTER[1] - eh / 2 + 0.06 * eh - ENV_H * 0.75 * ZOOM_END;
    const x0 = lerp(CENTER[0] - pw0 / 2, 80, k), x1 = lerp(CENTER[0] + pw0 / 2, 1000, k);
    const y0 = lerp(top0, 70, k), y1 = lerp(top0 + ph0, 1190, k);
    paint(c, PAPER, 0.24); rect(c, x0, y0, x1 - x0, y1 - y0);
    line(c, [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]], 10, [1, 0.75, 0.8], 0.9);
    c.font = `bold 158px ${SANS}`;
    let lines = LINES, shown = (t - T_TXT0) * 9;
    if (ylap !== null) { lines = YES_LINES; shown = ylap * 9; }
    let n = 0;
    lines.forEach((txt, i) => {
      const tw = c.measureText(txt).width + 8 * (txt.length - 1);
      let xs = 540 - tw / 2; const yb = (300 + i * 258) / 1.55;
      for (const ch of txt) {
        const a = clamp(shown - n); n++;
        if (a > 0 && ch !== ' ') {
          paint(c, [1.0, 0.25, 0.42], a); c.save(); c.scale(1, 1.55); c.fillText(ch, xs, yb + (1 - a) * 20); c.restore();
        }
        xs += c.measureText(ch).width + 8;
      }
    });
    const hp = seg(t, T_TXT1, T_TXT1 + 0.5);
    if (hp > 0) {
      const wt = FILM.choice ? FILM.wall : t;
      const beat = 1 + (wt > 12.5 ? 0.08 * Math.sin(Math.max(0, wt - 12.5) * 7) : 0);
      paint(c, RED, hp); heart(c, 905, 1100, 34 * ease(hp) * beat);
    }
    c.restore();
    if (ylap !== null && FILM.choice.stage === 'pick') drawPickerIcon(c, FILM.wall);
    else if (ylap !== null && ylap > 2.3) { drawCalendar(c, ylap); drawClock(c, ylap); drawCelebration(c, ylap); }
  }
  drawTalk(c);
  const ht = heartsT(t);
  if (ht > T_HEARTS) {
    for (const [x, delay, sz, ph, ci] of END_HEARTS) {
      let u = (ht - T_HEARTS - delay) / 3.2;
      if (FILM.choice) u = ht - T_HEARTS > delay ? ((ht - T_HEARTS - delay) % 5.4) / 3.2 : -1;
      if (u > 0 && u < 1) { paint(c, HEART_COLS[ci], 0.95); heart(c, x + 30 * Math.sin(u * 6 + ph), 1300 - u * 1450, sz); }
    }
  }
}

// ======================================================================== the conversation
const HE_BOX = [30, 110, 640, 330], SHE_BOX = [560, 350, 1050, 500], OPT_BOX = [40, 1000, 1040, 1228];
const OPT_ROW0 = 53, OPT_STEP = 3;
function wrap(text, width) {
  const out = []; let cur = '';
  for (const word of text.split(' ')) {
    if ((cur + ' ' + word).trim().length > width) { if (cur) out.push(cur); cur = word; } else cur = (cur + ' ' + word).trim();
  }
  if (cur) out.push(cur); return out;
}
function bubble(c, [x0, y0, x1, y1], tip, colour) {
  const cx = (x0 + x1) / 2;
  paint(c, [0, 0, 0]); c.beginPath(); c.roundRect(x0, y0, x1 - x0, y1 - y0, 30); c.fill();      // opaque black = blank space
  poly(c, [[cx - 40, y1 - 2], [cx + 40, y1 - 2], tip]);
  c.lineWidth = 9; c.lineJoin = 'round'; paint(c, colour);
  c.beginPath(); c.moveTo(cx - 40, y1); c.lineTo(tip[0], tip[1]); c.lineTo(cx + 40, y1); c.stroke();
  c.beginPath(); c.roundRect(x0, y0, x1 - x0, y1 - y0, 30); c.stroke();
}
function drawTalk(c) {                                 // bubbles and the options box (screen space)
  const d = FILM.dlg; if (!d || !d.active) return;
  if (d.phase === 'card') { paint(c, [0, 0, 0], 0.85); rect(c, 0, 300, 1080, 420); return; }
  const J = boyPose(T_TALK), G = girlPose(T_TALK);
  if (d.he && d.phase !== 'leave' || (d.phase === 'leave' && FILM.gt - d.at < 0.8))
    bubble(c, HE_BOX, [J.head[0] + 10, J.head[1] - 50], [.4, .65, 1]);
  if (d.phase === 'she' || d.phase === 'choose') bubble(c, SHE_BOX, [G.head[0] - 10, G.head[1] - 48], [1, .45, .65]);
  if (d.phase === 'choose') {
    paint(c, [0, 0, 0]); c.beginPath(); c.roundRect(OPT_BOX[0], OPT_BOX[1], OPT_BOX[2] - OPT_BOX[0], OPT_BOX[3] - OPT_BOX[1], 20); c.fill();
    c.lineWidth = 7; paint(c, [1, .45, .65]); c.stroke();
  }
}
function talkOverlay(g) {
  const d = FILM.dlg; if (!d || !d.active) return;
  const wt = FILM.gt, blink = Math.floor(wt * 3) % 2 === 0;
  const A = DIALOGUE[d.attempt];
  if (d.phase === 'card') {
    blockText(g, A.title, 19, 1, 1, [255, 130, 170]);
    g.putC(29, A.subtitle, [255, 220, 120]);
    return;
  }
  const typed = (text, at, cps) => text.slice(0, Math.max(0, Math.floor((wt - at) * cps)));
  const box = (b, lines, colour, name, nameColour) => {
    const c0 = Math.floor(b[0] / CW) + 3, r0 = Math.floor(b[1] / CH) + 1;
    g.put(r0, c0, name, nameColour);
    lines.forEach((ln, i) => g.put(r0 + 2 + i, c0, ln, colour));
  };
  const heW = Math.floor((HE_BOX[2] - HE_BOX[0]) / CW) - 6, sheW = Math.floor((SHE_BOX[2] - SHE_BOX[0]) / CW) - 6;
  if (d.he && !(d.phase === 'leave' && wt - d.at >= 0.8))
    box(HE_BOX, wrap(typed(d.he, d.heAt, 35), heW).slice(0, 4), [225, 235, 255], BOY_NAME.toLowerCase() + ':', [120, 170, 255]);
  if (d.phase === 'choose') box(SHE_BOX, [blink ? '. . .' : '.  .'], [255, 200, 215], GIRL_NAME.toLowerCase() + ':', [255, 120, 160]);
  if (d.phase === 'she') box(SHE_BOX, wrap(typed(d.she, d.at, 40), sheW).slice(0, 4), [255, 225, 235], GIRL_NAME.toLowerCase() + ':', [255, 120, 160]);
  if (d.phase === 'choose') {
    const node = A.nodes[d.node];
    g.put(OPT_ROW0 - 2, 6, 'what do you say?', [255, 220, 120]);
    g.put(OPT_ROW0 - 2, COLS - 30, 'up/down + ENTER, or tap', [110, 105, 130]);
    node.options.forEach((o, i) => {
      const on = i === d.sel, txt = o.she.length > 72 ? o.she.slice(0, 71) + '…' : o.she;
      g.put(OPT_ROW0 + i * OPT_STEP, 6, (on && blink ? '> ' : '  ') + (on ? '[x] ' : '[ ] ') + txt, on ? [255, 150, 185] : [205, 195, 210]);
    });
  }
  if (d.attempt > 0) g.put(1, COLS - 12, `try #${d.attempt + 1}`, [120, 115, 140]);
}
const optionRow = row => { const i = Math.round((row - OPT_ROW0) / OPT_STEP); return Math.abs(row - (OPT_ROW0 + i * OPT_STEP)) <= 1 ? i : -1; };

function filmGrid(t, wall) {
  const wt = FILM.choice ? wall : t;
  return toAscii(c => drawFilm(c, t), wt, g => {
    talkOverlay(g);
    if (t > T_TXT0 - 0.2) {
      const k = seg(t, T_TXT0 - 0.2, T_TXT0 + 0.5), ylap = yesElapsed();
      if (k > 0 && (ylap === null || ylap < 2.0)) { const d = `dear ${DEAR},`; g.put(6, 11, d.slice(0, Math.ceil(k * d.length)), [230, 80, 120]); }
      const kk = seg(t, T_TXT1 + 0.1, T_TXT1 + 0.9);
      if (FILM.choice && kk >= 1) {
        if (ylap === null || ylap < 2.0) drawChoices(g, wt);
        else if (FILM.choice.stage === 'pick') pickerOverlay(g, wt);
        else afterYesOverlays(g, ylap);
      } else if (kk > 0) {
        const s = '[ ] yes      [ ] no'; g.put(CHOICE_ROW, YES_COL, s.slice(0, Math.ceil(kk * s.length)), [220, 60, 100]);
      }
    }
  }, { star_k: 1 - ease(seg(t, T_ZOOM1 + 1.0, T_OUT1)) * 0.6, reveal: ease(seg(t, 0, 1.3)) * 1.15 });
}
function drawChoices(g, wt) {
  const ch = FILM.choice, blink = Math.floor(wt * 2.5) % 2 === 0;
  ch.options().forEach(([r, c, label], i) => {
    const chosen = ch.yesAt !== null && i === ch.chosen, sel = ch.yesAt === null && i === ch.sel;
    g.put(r, c - 1, (sel && blink ? '>' : ' ') + (chosen ? '[x] ' : '[ ] ') + label, (sel || chosen) ? [255, 150, 185] : [200, 60, 100]);
  });
  if (ch.caption) {
    const n = Math.floor((wt - ch.capAt) * 30);
    g.put(CHOICE_ROW + 2, Math.floor((COLS - ch.caption.length) / 2), ch.caption.slice(0, Math.max(0, n)), [255, 200, 120]);
  }
}

// ======================================================================== after "yes": calendar, clock, party
/* Seconds after "yes" (this clock stands still while she is choosing something):
 *   2.5 pick a date type (pause)    2.5 calendar drops    3.6 she picks a day (pause)
 *   3.65 the day gets circled       4.5 clock pops in     5.2 she picks a time (pause)
 *   5.4 ding! celebration */
const T_DROP0 = 2.5, T_DROP1 = 3.5, DAY_AT = 3.6, T_MARK0 = 3.65, T_MARK1 = 4.4, T_CLOCK0 = 4.5, TIME_AT = 5.2, T_CELEBRATE = 5.4;
const CAL_X0 = 60, CAL_X1 = 1020, CAL_Y0 = 60, CELL_H = 90, CELL_W = (CAL_X1 - CAL_X0) / 7, GRID_Y = CAL_Y0 + 240;
const CLOCK_C = [270, 1035], CLOCK_R = 150;
const TIME_X0 = 480, TIME_BASE = 1100;                // where the big "5:00 PM" sits
const TIME_MIN = 6 * 60, TIME_MAX = 23 * 60 + 30, TIME_STEP = 30;
const DAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const WEEKDAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const CONF_COLS = [[1, .3, .45], [1, .85, .3], [.4, .8, 1], [.5, 1, .6], [1, .6, .85], [1, 1, 1], [.75, .5, 1]];

const todayDate = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };
function defaultDate() {                              // where the day cursor starts: ?date=YYYY-MM-DD, else this coming Saturday
  const p = params.get('date');
  if (p) { const [y, m, d] = p.split('-').map(Number); const x = new Date(y, m - 1, d); if (x >= todayDate()) return x; }
  const t = todayDate(); t.setDate(t.getDate() + ((6 - t.getDay()) % 7)); return t;
}
const LAST_DAY = (() => { const t = todayDate(); t.setFullYear(t.getFullYear() + 1); return t; })();   // up to a year ahead
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const clampDay = d => d < todayDate() ? todayDate() : d > LAST_DAY ? new Date(LAST_DAY) : d;

/* the chosen (or currently highlighted) day and time live on the Choice */
const selDate = () => FILM.choice ? FILM.choice.day : defaultDate();
const selMin = () => FILM.choice ? FILM.choice.timeMin : 17 * 60;
const timeText = (m = selMin()) => { const h = Math.floor(m / 60), mm = m % 60; return `${(h + 11) % 12 + 1}:${String(mm).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
const parseTime = t => { const [h, m] = t.split(':').map(Number); return clamp(h * 60 + m, TIME_MIN, TIME_MAX); };

function calWeeks(d = selDate()) {                    // weeks start on Sunday, like the Python version
  const y = d.getFullYear(), m = d.getMonth(), first = new Date(y, m, 1).getDay(), n = new Date(y, m + 1, 0).getDate();
  const weeks = []; let wk = new Array(7).fill(0), col = first;
  for (let k = 1; k <= n; k++) { wk[col] = k; col++; if (col === 7) { weeks.push(wk); wk = new Array(7).fill(0); col = 0; } }
  if (col) weeks.push(wk);
  return weeks;
}
function cellOf(d = selDate()) { const W_ = calWeeks(d); for (let w = 0; w < W_.length; w++) { const i = W_[w].indexOf(d.getDate()); if (i >= 0) return [w, i]; } }
function bounce(x) {
  const n = 7.5625, d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) { x -= 1.5 / d; return n * x * x + 0.75; }
  if (x < 2.5 / d) { x -= 2.25 / d; return n * x * x + 0.9375; }
  x -= 2.625 / d; return n * x * x + 0.984375;
}
const calOffset = y => -1200 * (1 - bounce(seg(y, T_DROP0, T_DROP1)));
const stage = () => FILM.choice ? FILM.choice.stage : null;

function drawCalendar(c, y) {
  const off = calOffset(y); if (off < -1150) return;
  const weeks = calWeeks();
  c.save(); c.translate(0, off);
  const y1 = GRID_Y + weeks.length * CELL_H + 15;
  paint(c, PAPER, 0.2); rect(c, CAL_X0, CAL_Y0, CAL_X1 - CAL_X0, y1 - CAL_Y0);
  paint(c, [0.95, 0.2, 0.32], 0.3); rect(c, CAL_X0, CAL_Y0, CAL_X1 - CAL_X0, 165);
  line(c, [[CAL_X0, CAL_Y0], [CAL_X1, CAL_Y0], [CAL_X1, y1], [CAL_X0, y1], [CAL_X0, CAL_Y0]], 8, [1, .75, .8], .9);
  for (let w = 1; w < weeks.length; w++) line(c, [[CAL_X0 + 10, GRID_Y + w * CELL_H - 8], [CAL_X1 - 10, GRID_Y + w * CELL_H - 8]], 3, [1, .7, .8], .45);
  for (let i = 0; i < 6; i++) { const x = 170 + i * 148; line(c, [[x, CAL_Y0 - 30], [x, CAL_Y0 + 25]], 18, [0.78, 0.78, 0.86]); }
  const [w, i] = cellOf();
  const tx = CAL_X0 + (i + 0.5) * CELL_W, ty = GRID_Y + (w + 0.5) * CELL_H - 8;
  if (stage() === 'day') {                            // the cursor: a soft pulsing highlight
    paint(c, [1, .45, .6], 0.3 + 0.12 * Math.sin(FILM.wall * 6)); rect(c, tx - CELL_W / 2 + 6, ty - CELL_H / 2 + 4, CELL_W - 12, CELL_H - 8);
  } else {
    const hl = ease(seg(y, T_MARK0, T_MARK0 + 0.3));
    if (hl > 0) { paint(c, [1, .45, .6], 0.45 * hl); rect(c, tx - CELL_W / 2 + 6, ty - CELL_H / 2 + 4, CELL_W - 12, CELL_H - 8); }
    const p = ease(seg(y, T_MARK0, T_MARK1));
    if (p > 0) {                                      // hand-drawn marker circle
      c.beginPath(); c.ellipse(tx, ty, CELL_W * 0.6, CELL_H * 0.66, 0, -2.4, -2.4 + 2.2 * PI * p);
      c.lineWidth = 13; c.lineCap = 'round'; paint(c, [1, .15, .3]); c.stroke();
    }
  }
  c.restore();
}
function clockMinutes(y) {                            // what the hands show
  const ch = FILM.choice, target = ch.timeMin;
  if (y < TIME_AT) return target * ease(seg(y, T_CLOCK0 + 0.1, TIME_AT));       // sweep in from 12:00
  return lerp(ch.timeFrom, target, ease(seg(FILM.wall, ch.timeChangedAt, ch.timeChangedAt + 0.3)));   // glide to each new choice
}
function drawClock(c, y) {
  if (y < T_CLOCK0) return;
  const k = bounce(seg(y, T_CLOCK0, T_CLOCK0 + 0.6)), [x, yc] = CLOCK_C, r = CLOCK_R * k;
  paint(c, PAPER, 0.1); disc(c, x, yc, r);
  c.lineWidth = 12; paint(c, [1, .3, .45]); c.beginPath(); c.arc(x, yc, r, 0, TAU); c.stroke();
  for (let h = 0; h < 12; h++) {
    const a = h / 12 * TAU;
    line(c, [[x + 0.78 * r * Math.sin(a), yc - 0.78 * r * Math.cos(a)], [x + 0.92 * r * Math.sin(a), yc - 0.92 * r * Math.cos(a)]], h % 3 ? 6 : 11, [1, .9, .9]);
  }
  const mins = clockMinutes(y), am = mins / 60 * TAU, ah = mins / 720 * TAU;
  line(c, [[x, yc], [x + 0.78 * r * Math.sin(am), yc - 0.78 * r * Math.cos(am)]], 16, [1, 1, 1]);
  line(c, [[x, yc], [x + 0.52 * r * Math.sin(ah), yc - 0.52 * r * Math.cos(ah)]], 24, [1, .85, .3]);
  paint(c, [1, .85, .3]); disc(c, x, yc, 14 * k);
  const q = seg(y, T_CELEBRATE, T_CELEBRATE + 0.8);
  if (q > 0 && q < 1) { c.lineWidth = 8; paint(c, [1, .85, .3], 1 - q); c.beginPath(); c.arc(x, yc, r * (1 + 0.6 * q), 0, TAU); c.stroke(); }
  let text = '';
  if (stage() === 'time') text = timeText();                                     // live while she chooses
  else if (y >= T_CELEBRATE) text = timeText();
  else if (y >= TIME_AT - 0.4) text = timeText().slice(0, Math.floor((y - TIME_AT + 0.4) * 20));
  if (text) {
    c.font = `bold 92px ${SANS}`; paint(c, [1, .3, .45]); c.save(); c.scale(1, 1.5); c.fillText(text, TIME_X0, TIME_BASE / 1.5); c.restore();
  }
}
const R2 = rng(5);
const CONFETTI = Array.from({ length: 150 }, () => [uni(R2, 0, 1080), uni(R2, -1500, -40), uni(R2, 220, 420), uni(R2, 20, 60), uni(R2, 0, TAU), uni(R2, -6, 6), randint(R2, 0, CONF_COLS.length - 1)]);
const FW_PERIOD = 2.4, FW_OFFSETS = [0, 0.8, 1.6];
function burstTimes(a, b) {                          // celebration-relative firework bursts in (a, b]
  const out = [];
  for (let c = Math.max(0, Math.floor(a / FW_PERIOD) - 1); c <= Math.floor(b / FW_PERIOD); c++)
    for (const o of FW_OFFSETS) { const t = c * FW_PERIOD + o; if (t > a && t <= b) out.push(t); }
  return out;
}
function drawCelebration(c, y) {
  const tc = y - T_CELEBRATE; if (tc < 0) return;
  for (const [x0, y0, v, sw, ph, rs, ci] of CONFETTI) {
    let yy = y0 + v * tc;
    if (yy > 1300) yy = ((yy + 1500) % 2800) - 1500;
    if (yy < -40) continue;
    const xx = x0 + sw * Math.sin(tc * 2 + ph), a = ph + rs * tc, ca = Math.cos(a), sa = Math.sin(a);
    paint(c, CONF_COLS[ci]);
    poly(c, [[-13, -7], [13, -7], [13, 7], [-13, 7]].map(([dx, dy]) => [xx + ca * dx - sa * dy, yy + sa * dx + ca * dy]));
  }
  for (let cyc = Math.max(0, Math.floor(tc / FW_PERIOD) - 1); cyc <= Math.floor(tc / FW_PERIOD); cyc++) {
    FW_OFFSETS.forEach((o, j) => {
      const age = tc - (cyc * FW_PERIOD + o);
      if (age < 0 || age >= 1.3) return;
      const r = rng(1000 + cyc * 3 + j), bx = uni(r, 140, 940), by = uni(r, 130, 480), col = CONF_COLS[randint(r, 0, CONF_COLS.length - 1)];
      if (age < 0.25) { paint(c, [1, 1, .9], 1 - age * 4); disc(c, bx, by, 45); }
      const fade = 1 - age / 1.3;
      for (let i = 0; i < 28; i++) {
        const ang = TAU * i / 28 + uni(r, -0.1, 0.1), sp = uni(r, 300, 430);
        const pos = a_ => [bx + Math.cos(ang) * sp * a_ * (1 - 0.3 * a_), by + Math.sin(ang) * sp * a_ * (1 - 0.3 * a_) + 200 * a_ * a_];
        line(c, [pos(Math.max(0, age - 0.1)), pos(age)], 8, col, fade);
      }
    });
  }
}
function afterYesOverlays(g, y) {
  const off = calOffset(y), today = todayDate(), d = selDate(), weeks = calWeeks(), st = stage();
  const [tw, ti] = cellOf(), blink = Math.floor(FILM.wall * 3) % 2 === 0;
  const put = (px, py, text, colour) => g.put(Math.floor(py / CH), Math.floor(px / CW), text, colour);
  if (y > T_DROP0) {
    const title = `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, tr = Math.round((CAL_Y0 + 42 + off) / CH);
    blockText(g, title, tr, 1, 1, [255, 245, 235]);
    if (st === 'day') {                               // month arrows
      const canPrev = new Date(d.getFullYear(), d.getMonth(), 1) > today, canNext = new Date(d.getFullYear(), d.getMonth() + 1, 1) <= LAST_DAY;
      g.put(tr + 3, 7, '<', canPrev ? [255, 220, 120] : [70, 65, 85]); g.put(tr + 3, COLS - 8, '>', canNext ? [255, 220, 120] : [70, 65, 85]);
    }
    DAY_NAMES.forEach((nm, i) => put(CAL_X0 + (i + 0.5) * CELL_W - 18, CAL_Y0 + 185 + off, nm, [255, 215, 225]));
    weeks.forEach((week, w) => week.forEach((day, i) => {
      if (!day || y < 3.0 + 0.015 * day) return;
      const thisDay = new Date(d.getFullYear(), d.getMonth(), day), past = thisDay < today, isSel = w === tw && i === ti;
      const colour = isSel && (st === 'day' || y > T_MARK0) ? [255, 255, 255] : past ? [105, 100, 120] : (i === 0 || i === 6) ? [255, 165, 190] : [235, 225, 215];
      const px = CAL_X0 + i * CELL_W + 18, py = GRID_Y + w * CELL_H + 6 + off;
      put(px, py, String(day).padStart(2, ' '), colour);
      if (isSel && st === 'day' && blink) put(px - 14, py, '>', [255, 150, 185]);
      if (sameDay(thisDay, today) && !(isSel && st !== 'day' && y > T_MARK1)) put(px, py + 40, 'today', [140, 135, 160]);
    }));
    const n = Math.floor((y - T_CELEBRATE) * 14);
    if (n > 0) put(CAL_X0 + ti * CELL_W + 18, GRID_Y + tw * CELL_H + 46 + off, timeText().toLowerCase().replace(' ', '').slice(0, n), [255, 80, 115]);
    if (st === 'day') {
      g.putC(Math.floor((GRID_Y + weeks.length * CELL_H + 40) / CH), 'P I C K   A   D A Y', [255, 220, 120]);
      g.putC(Math.floor((GRID_Y + weeks.length * CELL_H + 80) / CH), 'arrows to move   .   ENTER or tap a day', [130, 125, 150]);
    }
  }
  if (y >= TIME_AT - 0.4) {                           // the chosen day, next to the clock
    let k = st === 'time' || y >= T_CELEBRATE ? 99 : (y - TIME_AT + 0.4) * 40;
    for (const [yy, text] of [[915, WEEKDAYS[d.getDay()]], [955, `${d.getDate()} ${MONTHS[d.getMonth()]}`]]) {
      put(485, yy, text.slice(0, Math.max(0, Math.floor(k))), [255, 215, 120]); k -= text.length + 3;
    }
  }
  if (st === 'time') {                                // the time picker's controls
    const r = Math.floor(1050 / CH);
    g.put(r, Math.floor(TIME_X0 / CW) - 3, '<', [255, 220, 120]); g.put(r, COLS - 6, '>', [255, 220, 120]);
    g.put(Math.floor(1150 / CH), Math.floor(TIME_X0 / CW), blink ? '[ that time works <3 ]' : '[ that time works    ]', [255, 150, 185]);
    g.put(Math.floor(1190 / CH), Math.floor(TIME_X0 / CW) - 2, '< > to change   .   ENTER or tap ok', [130, 125, 150]);
  }
  if (y > T_CELEBRATE) {
    let k = (y - T_CELEBRATE) * 20;
    for (const [yy, text, colour] of [[1150, "it's a date  <3", [255, 120, 160]], [1190, `~ ${planText()} ~`, [140, 220, 255]]]) {
      put(485, yy, text.slice(0, Math.max(0, Math.floor(k))), colour); k -= text.length + 3;
    }
  }
  const ch = FILM.choice;
  if (ch && ch.caption && FILM.wall > ch.capAt) {
    g.put(ROWS - 1, Math.floor((COLS - ch.caption.length) / 2), ch.caption.slice(0, Math.floor((FILM.wall - ch.capAt) * 30)), [255, 200, 120]);
  }
}

// ======================================================================== block font (5 x 7 pixel letters)
const BLOCK_FONT = {
  ' ': '000 000 000 000 000 000 000', '!': '00100 00100 00100 00100 00100 00000 00100',
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01111 10000 10000 10000 10000 10000 01111', D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01111 10000 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001',
  I: '11111 00100 00100 00100 00100 00100 11111', J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10011 10001 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110', V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00010 00100 01000 11111', 3: '11110 00001 00001 01110 00001 00001 11110',
  4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110', 9: '01110 10001 10001 01111 00001 00010 01100',
};
/* big letters: every font pixel becomes sx x sy solid cells */
function blockText(g, text, row0, sx, sy, colour, shift = 0) {
  const width = [...text].reduce((s, ch) => s + (ch === ' ' ? 4 : 6) * sx, 0) - sx;
  let c0 = Math.floor((COLS - width) / 2) + shift;
  for (const ch of text) {
    (BLOCK_FONT[ch] || BLOCK_FONT[' ']).split(' ').forEach((bits, fr) => [...bits].forEach((bit, fc) => {
      if (bit !== '1') return;
      for (let rr = row0 + fr * sy; rr < row0 + (fr + 1) * sy; rr++)
        for (let cc = c0 + fc * sx; cc < c0 + (fc + 1) * sx; cc++)
          if (rr >= 0 && rr < ROWS && cc >= 0 && cc < COLS) {
            const k = rr * COLS + cc; g.ch[k] = '#@&$%W'[(rr * 7 + cc * 3) % 6];
            g.col.set(typeof colour === 'function' ? colour(rr, cc) : colour, k * 3);
          }
    }));
    c0 += (ch === ' ' ? 4 : 6) * sx;
  }
}

// ======================================================================== screens before the film
const R3 = rng(21);
const DRIFT = Array.from({ length: 18 }, () => [uni(R3, 40, 1040), uni(R3, 0, 1400), uni(R3, 14, 34), uni(R3, 25, 60), uni(R3, 0, TAU), randint(R3, 0, 2)]);
function driftingHearts(c, wt, alpha = 0.8) {
  for (const [x, y0, sz, v, ph, ci] of DRIFT) {
    const y = 1300 - ((y0 + v * wt) % 1450);
    paint(c, HEART_COLS[ci], alpha); heart(c, x + 25 * Math.sin(wt * 0.8 + ph), y, sz);
  }
}

// --- 0. tap to start (browsers only allow sound after a click or key press)
function startGrid(wt) {
  return toAscii(c => {
    driftingHearts(c, wt, 0.5);
    const beat = 1 + 0.08 * Math.pow(Math.max(0, Math.sin(wt * 6)), 8);
    paint(c, [1, .25, .42], 0.95); heart(c, 540, 480, 150 * beat);
  }, wt, g => {
    g.putC(38, '~ an ascii love story ~', [255, 190, 210]);
    if (Math.floor(wt * 2) % 2 === 0) g.putC(44, '>>  click, tap or press any key  <<', [255, 220, 120]);
    g.putC(47, '(sound on for the full experience)', [130, 125, 150]);
  });
}

// --- 1. loading screen
const LOAD_STAGES = [[1.2, 0.35, 'loading butterflies...'], [2.0, 0.60, 'ironing the good shirt...'],
  [2.9, 0.87, 'writing the letter (draft #14)...'], [4.6, 0.87, 'gathering courage... (this may take a while)'], [4.9, 1.00, 'courage found!']];
const LOAD_DONE = 4.9;
function loadProgress(u) {
  let t0 = 0, p0 = 0;
  for (const [t1, p1, msg] of LOAD_STAGES) { if (u <= t1) return [lerp(p0, p1, ease(seg(u, t0, t1))), msg]; t0 = t1; p0 = p1; }
  return [1, 'ready!'];
}
const loadStage = u => LOAD_STAGES.filter(s => u > s[0]).length;
function loadingGrid(u, wt) {
  return toAscii(c => {
    const g = c.createRadialGradient(540, 420, 40, 540, 420, 420);
    g.addColorStop(0, 'rgba(255,102,153,0.28)'); g.addColorStop(1, 'rgba(255,102,153,0)');
    c.fillStyle = g; c.fillRect(0, 0, 1080, 1240);
    driftingHearts(c, wt, 0.75);
    const beat = 1 + 0.07 * Math.pow(Math.max(0, Math.sin(wt * 6)), 8);
    paint(c, [1, .25, .42], 0.9); heart(c, 540, 250, 70 * beat);
  }, wt, g => {
    blockText(g, 'DATE', 17, 2, 2, (r) => [255, 90 + 110 * (r - 17) / 14, 140 - 60 * (r - 17) / 14]);
    g.putC(34, '~ a love story, rendered in ascii ~', [255, 190, 210]);
    const [p, msg] = loadProgress(u), filled = Math.round(p * 40);
    g.putC(42, '[' + '#'.repeat(filled) + '.'.repeat(40 - filled) + '] ' + String(Math.floor(p * 100)).padStart(3) + '%', p < 1 ? [255, 120, 160] : [140, 255, 170]);
    const stuck = u > 2.9 && u < 4.6;
    g.putC(44, msg + (stuck ? '.'.repeat(Math.floor(wt * 3) % 4) : ''), [230, 220, 210]);
    if (u >= LOAD_DONE + 0.2 && Math.floor(wt * 2) % 2 === 0) g.putC(50, '>>  press ENTER or tap to start  <<', [255, 220, 120]);
    g.putC(58, "tip: the 'no' button is very shy.", [120, 115, 140]);
  }, { reveal: ease(seg(u, 0, 1)) * 1.15 });
}

// --- 2. character select
const PANELS = [[90, 510], [570, 990]], PANEL_Y0 = 190, PANEL_Y1 = 1180;
const POPUP = () => [[22, '!!  CHARACTER UNAVAILABLE  !!'], [25, `${BOY_NAME.toLowerCase()} is currently busy:`],
  [27, '  - being extremely nervous'], [28, '  - holding a very important letter'], [29, '  - practising the one-knee pose'],
  [31, "he can't ask AND answer the question."], [34, 'please change your character  :)']];
const TYPE_CPS = 60, READ_HOLD = 5.0;
const popupTypeTime = () => 0.15 + POPUP().reduce((s, l) => s + l[1].length, 0) / TYPE_CPS;
const popupDur = () => popupTypeTime() + READ_HOLD;
const lockedLines = () => ['nice try.', "still no. he's busy.", `${BOY_NAME.toLowerCase()}.exe has stopped responding`, `ok seriously, pick ${GIRL_NAME.toLowerCase()} :)`];
const standing = (x, hy, d, k = 1, wave = 0) => pose([x, hy], 0, 0, 0, 0.06, 0.06, 0.12 + wave, 0.08 + wave * 1.6, -0.1, 0, d, k);

function selectGrid(s, u, wt) {
  let shake = 0;
  if (s.errAt !== null && wt - s.errAt < 0.5) shake = 18 * Math.sin((wt - s.errAt) * 60) * (1 - (wt - s.errAt) / 0.5);
  if (wt - s.nagAt < 0.4) shake = 12 * Math.sin((wt - s.nagAt) * 60) * (1 - (wt - s.nagAt) / 0.4);
  const popup = s.errAt !== null && wt - s.errAt >= 0 && wt - s.errAt < popupDur();
  return toAscii(c => {
    driftingHearts(c, wt, 0.35);
    PANELS.forEach(([x0, x1], i) => {
      const dx = i === 0 ? shake : 0, on = s.sel === i;
      paint(c, [1, .5, .7], on ? 0.16 : 0.10); rect(c, x0 + dx, PANEL_Y0, x1 - x0, PANEL_Y1 - PANEL_Y0);
      line(c, [[x0 + dx, PANEL_Y0], [x1 + dx, PANEL_Y0], [x1 + dx, PANEL_Y1], [x0 + dx, PANEL_Y1], [x0 + dx, PANEL_Y0]], on ? 14 : 6, on ? [1, .35, .55] : [.55, .5, .65]);
      const bob = on && !(i === 0 && s.boyLocked) ? 12 * Math.abs(Math.sin(wt * 5)) : 0, xc = (x0 + x1) / 2 + dx;
      c.globalAlpha = (i === 0 && s.boyLocked) ? 0.35 : 1;
      if (i === 0) {
        drawBoy(c, standing(xc - 10, 720 - bob, 1, 1, on && !s.boyLocked ? 0.6 + 0.5 * Math.sin(wt * 8) : 0));
        if (s.boyLocked || popup) for (let j = 0; j < 3; j++) {            // nervous sweat drops
          const ph = (wt * 1.3 + j / 3) % 1; paint(c, [.5, .8, 1], 1 - ph); disc(c, xc + 50 + 12 * j, 470 + ph * 90, 9);
        }
      } else {
        drawGirl(c, standing(xc + 10, 731 - bob, -1, 0.95, on ? 0.6 + 0.5 * Math.sin(wt * 8) : 0), -1, 6 * Math.sin(wt * 1.7));
      }
      c.globalAlpha = 1;
      if (i === 0 && s.boyLocked) {                                        // big red X
        line(c, [[x0 + 40 + dx, PANEL_Y0 + 60], [x1 - 40 + dx, PANEL_Y1 - 260]], 18, [1, .15, .25], 0.9);
        line(c, [[x1 - 40 + dx, PANEL_Y0 + 60], [x0 + 40 + dx, PANEL_Y1 - 260]], 18, [1, .15, .25], 0.9);
      }
    });
    if (s.chosenAt !== null) { const f = 1 - seg(wt, s.chosenAt, s.chosenAt + 0.6); if (f > 0) { paint(c, [1, 1, 1], 0.6 * f); rect(c, PANELS[1][0], PANEL_Y0, 420, PANEL_Y1 - PANEL_Y0); } }
    if (popup) {
      const k = ease(seg(wt, s.errAt, s.errAt + 0.2)), px0 = 100 + shake, px1 = 980 + shake, py0 = 420, py1 = 820;
      paint(c, [0, 0, 0], k); rect(c, px0, py0, px1 - px0, py1 - py0);    // opaque black = a blank box
      line(c, [[px0, py0], [px1, py0], [px1, py1], [px0, py1], [px0, py0]], 14, [1, .2, .3], k);
    }
  }, wt, g => {
    g.putC(3, 'C H O O S E    Y O U R    C H A R A C T E R', [255, 220, 120]);
    g.putC(5, '<- ->  to choose     ENTER or tap to confirm', [130, 125, 150]);
    const sh = Math.round(shake / CW);
    const stats = [[BOY_NAME, 'class:  nervous romantic', 'courage:  ##.......', 'letter:   1 (very important)'],
                   [GIRL_NAME, 'class:  the one being asked', 'patience: #########', 'smile:    #########']];
    PANELS.forEach(([x0], i) => {
      const c0 = Math.floor(x0 / CW) + 3 + (i === 0 ? sh : 0), on = s.sel === i, [name, ...rest] = stats[i];
      g.put(51, c0, (on && Math.floor(wt * 3) % 2 === 0 ? '> ' : '  ') + [...name].join(' '), on ? [255, 150, 185] : [190, 180, 200]);
      rest.forEach((t, j) => g.put(53 + j, c0, t, on ? [200, 190, 205] : [120, 115, 135]));
      if (i === 0 && s.boyLocked) g.put(49, c0 + 4, '[ LOCKED ]', [255, 60, 80]);
    });
    if (popup) {
      const colours = [Math.floor(wt * 4) % 2 === 0 ? [255, 70, 90] : [255, 180, 190], [235, 225, 215], [200, 190, 200], [200, 190, 200], [200, 190, 200], [235, 225, 215], [255, 220, 120]];
      let n = (wt - s.errAt - 0.15) * TYPE_CPS;
      POPUP().forEach(([r, txt], j) => { g.putC(r, txt.slice(0, Math.max(0, Math.floor(n))), colours[j], sh); n -= txt.length; });
      const left = popupDur() - (wt - s.errAt);
      if (left < READ_HOLD) g.putC(37, `(continuing in ${Math.ceil(left)}...)`, [120, 115, 140], sh);
    } else if (s.boyLocked && s.chosenAt === null) {
      if (wt - s.nagAt < 2) g.putC(58, s.nag, [255, 120, 140]);
      else if (Math.floor(wt * 2.5) % 2 === 0) g.putC(58, `>>  select ${GIRL_NAME} to continue  <<`, [255, 220, 120]);
    }
    if (s.chosenAt !== null && wt - s.chosenAt > 0.25) {
      g.putC(15, 'P L A Y E R   1', [255, 220, 120]);
      blockText(g, GIRL_NAME, 18, 2, 2, [255, 130, 170]);
    }
  }, { reveal: ease(seg(u, 0, 0.8)) * 1.15 });
}

// --- 3. POV: he runs straight at you
const POV_DUR = 4.8, HORIZON = 560;
const PFLOWERS = Array.from({ length: 90 }, () => [uni(R3, -1600, 1600), uni(R3, 2.5, 40), randint(R3, 0, 2)]);
const PTUFTS = Array.from({ length: 120 }, () => [uni(R3, -1800, 1800), uni(R3, 2.5, 40)]);
const projS = z => 6.6 / z;                                          // perspective: things shrink with distance
const proj = (X, z) => { const s = projS(z); return [540 + X * s, HORIZON + 400 * s, s]; };
const povZ = u => 6.6 / lerp(0.2, 2.4, Math.min(u, 4.25) / 4.25);     // he grows steadily as he gets closer
const povStepPhase = u => u * TAU * 1.45;

function drawRunnerFront(c, x, feetY, s, u) {
  const shirt = [0.30, 0.58, 1.0], pants = [0.30, 0.36, 0.72], shoe = [0.95, 0.95, 0.95], hair = [0.42, 0.24, 0.12];
  const ph = povStepPhase(u), liftL = Math.max(0, Math.sin(ph)), liftR = Math.max(0, -Math.sin(ph));
  const hipY = feetY - 220 * s - 14 * s * Math.abs(Math.cos(ph)), neckY = hipY - 150 * s;
  for (const [side, lift] of [[-1, liftR], [1, liftL]]) {                  // a lifted knee comes up and out
    const kx = x + side * 26 * s, ky = hipY + 110 * s * (1 - 0.55 * lift), fx = x + side * 30 * s, fy = hipY + 220 * s * (1 - 0.42 * lift);
    line(c, [[x + side * 22 * s, hipY], [kx, ky], [fx, fy]], 34 * s, dim(pants, 0.8 + 0.2 * lift));
    paint(c, shoe); c.beginPath(); c.ellipse(fx, fy + 6 * s, 26 * s, 13 * s, 0, 0, TAU); c.fill();
  }
  line(c, [[x, hipY], [x, neckY]], 84 * s, shirt);
  const hx = x, hy = neckY - 55 * s;
  for (const [side, swing] of [[-1, liftR], [1, liftL]]) {                 // arms swing opposite the legs
    const sx_ = x + side * 44 * s, sy_ = neckY + 16 * s, ex = sx_ + side * 22 * s, ey = sy_ + 80 * s * (1 - 0.3 * swing);
    const wx = ex - side * 6 * s, wy = ey + 78 * s * (1 - 0.55 * swing);
    line(c, [[sx_, sy_], [ex, ey], [wx, wy]], 28 * s, shirt);
    paint(c, SKIN); disc(c, wx, wy, 15 * s);
    if (side === 1) {                                                       // the letter
      paint(c, FRONT_ENV); rect(c, wx - 20 * s, wy - 52 * s, 78 * s, 52 * s);
      line(c, [[wx - 20 * s, wy - 52 * s], [wx + 19 * s, wy - 28 * s], [wx + 58 * s, wy - 52 * s]], 4 * s, dim(PINK_ENV, .7));
      paint(c, RED); heart(c, wx + 19 * s, wy - 26 * s, 7 * s);
    }
  }
  paint(c, SKIN); disc(c, hx, hy, 42 * s);
  paint(c, hair); disc(c, hx, hy - 8 * s, 45 * s, PI, TAU);
  paint(c, [0.15, 0.1, 0.12]); for (const side of [-1, 1]) disc(c, hx + side * 15 * s, hy + 2 * s, 5.5 * s);
  c.lineWidth = 4.5 * s; c.beginPath(); c.arc(hx, hy + 12 * s, 14 * s, 0.2 * PI, 0.8 * PI); c.stroke();
}
function povGrid(u, wt) {
  const z = povZ(u);
  let reveal = ease(seg(u, 0, 0.8)) * 1.15;
  if (u > POV_DUR - 0.6) reveal = 1.15 * (1 - ease(seg(u, POV_DUR - 0.6, POV_DUR)));
  return toAscii(c => {
    const g = c.createRadialGradient(860, 170, 50, 860, 170, 200);
    g.addColorStop(0, 'rgba(255,242,204,0.3)'); g.addColorStop(1, 'rgba(255,242,204,0)');
    c.fillStyle = g; c.fillRect(0, 0, 1080, 1240);
    paint(c, [1, .96, .82]); disc(c, 860, 170, 60);
    const gr = c.createLinearGradient(0, HORIZON, 0, 1240);
    gr.addColorStop(0, 'rgba(51,153,71,0.12)'); gr.addColorStop(1, 'rgba(64,204,82,0.42)');
    c.fillStyle = gr; c.fillRect(0, HORIZON, 1080, 1240 - HORIZON);
    paint(c, [.95, .8, .7], .16); poly(c, [[525, HORIZON], [555, HORIZON], [1000, 1240], [80, 1240]]);   // the path
    for (const [X, zz] of PTUFTS) { const [x, y, s] = proj(X, zz); if (x > -50 && x < 1130) line(c, [[x - 8 * s, y], [x, y - 28 * s], [x + 8 * s, y]], Math.max(2, 5 * s), [.35, .9, .4], .9); }
    const flowers = lst => { for (const [X, zz, ci] of lst) { const [x, y, s] = proj(X, zz); if (x > -50 && x < 1130) { paint(c, [[1, .5, .7], [1, .9, .35], [.7, .7, 1]][ci]); disc(c, x, y, Math.max(3, 9 * s)); } } };
    flowers(PFLOWERS.filter(f => f[1] > z));
    const [x, feet, s] = proj(18 * Math.sin(u * 2.3), z);
    drawRunnerFront(c, x, feet, s, u);
    flowers(PFLOWERS.filter(f => f[1] <= z));
  }, wt, g => {
    const tag = `[ POV: you are ${GIRL_NAME} ]`; g.putC(2, tag.slice(0, Math.floor(u * 30)), [255, 220, 120]);
    if (u > 0.9 && u < 3.4) { const m = `a wild ${BOY_NAME} appears!`; g.putC(7, m.slice(0, Math.floor((u - 0.9) * 30)), Math.floor(wt * 3) % 2 === 0 ? [255, 150, 185] : [255, 220, 230]); }
    if (u > 2.4 && u < 4.2) { const m = "...and he's holding something?"; g.putC(9, m.slice(0, Math.floor((u - 2.4) * 30)), [200, 190, 205]); }
  }, { star_rows: Math.floor(HORIZON / CH), reveal });
}

// ======================================================================== sound
const SOUND_FILES = {
  music: 'music_lofi.wav', step0: 'sfx_step0.wav', step1: 'sfx_step1.wav', kneel: 'sfx_kneel.wav', open: 'sfx_open.wav',
  slide: 'sfx_slide.wav', question: 'sfx_question.wav', happy: 'sfx_happy.wav', sad: 'sfx_sad.wav', dodge: 'sfx_dodge.wav',
  yes: 'sfx_yes.wav', drop: 'sfx_drop.wav', scribble: 'sfx_scribble.wav', ticks: 'sfx_ticks.wav', ding: 'sfx_ding.wav',
  celebrate: 'sfx_celebrate.wav', pop: 'sfx_pop.wav', blip: 'sfx_blip.wav', coin: 'sfx_coin.wav', buzzer: 'sfx_buzzer.wav',
  whoosh: 'sfx_whoosh.wav', loaded: 'sfx_loaded.wav',
};
const Sound = {
  ctx: null, buffers: {}, music: null,
  init() {                                            // needs a user gesture before it can make sound
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ctx = new AC();
    for (const [name, file] of Object.entries(SOUND_FILES)) {
      fetch('sounds/' + file).then(r => r.arrayBuffer()).then(b => new Promise((ok, no) => this.ctx.decodeAudioData(b, ok, no)))
        .then(buf => { this.buffers[name] = buf; if (name === 'music' && this.wantMusic) this.startMusic(); })
        .catch(() => {});                              // e.g. opened as a local file: play silently
    }
  },
  play(name, vol = 1) {
    const b = this.buffers[name]; if (!this.ctx || !b) return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = b; g.gain.value = vol; s.connect(g).connect(this.ctx.destination); s.start();
  },
  startMusic() {
    this.wantMusic = true; if (!this.ctx || !this.buffers.music) return;
    if (this.music) { try { this.music.stop(); } catch (e) {} }
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = this.buffers.music; s.loop = true; g.gain.value = 0.7; s.connect(g).connect(this.ctx.destination); s.start();
    this.music = s;
  },
};

// ======================================================================== after "yes": what kind of date?
const PICK_AT = 2.5;                                  // seconds after "yes" when the picker opens
const PICK_ROW0 = 25, PICK_STEP = 3;
const PAUSES = [[PICK_AT, 'pick'], [DAY_AT, 'day'], [TIME_AT, 'time']];
const planText = () => { const p = FILM.choice && FILM.choice.plan; if (!p) return ''; return p.key === 'custom' ? (p.idea.length > 40 ? p.idea.slice(0, 39) + '…' : p.idea) : p.label; };

function pickerOverlay(g, wt) {
  const ch = FILM.choice, blink = Math.floor(wt * 3) % 2 === 0;
  g.putC(3, 'W H A T   K I N D   O F   D A T E ?', [255, 220, 120]);
  g.putC(5, 'pick one (or suggest your own)', [130, 125, 150]);
  DATE_TYPES.forEach((d, i) => {
    const on = i === ch.pickSel, row = PICK_ROW0 + i * PICK_STEP;
    const text = (on && blink ? '> ' : '  ') + (on ? '[x] ' : '[ ] ') + d.label.padEnd(22) + '~ ' + d.desc;
    g.put(row, 14, text, on ? [255, 150, 185] : (d.key === 'custom' ? [140, 220, 255] : [200, 190, 205]));
  });
  g.putC(PICK_ROW0 + DATE_TYPES.length * PICK_STEP + 2, 'up / down to choose   .   ENTER or tap to pick', [120, 115, 140]);
}
function pickerRow(row) {                             // which option is on this grid row (or -1)
  const i = Math.round((row - PICK_ROW0) / PICK_STEP);
  return i >= 0 && i < DATE_TYPES.length && Math.abs(row - (PICK_ROW0 + i * PICK_STEP)) <= 1 ? i : -1;
}
/* a little picture of the highlighted option, drawn big at the top (it becomes ASCII like everything else) */
function drawPickerIcon(c, wt) {
  const key = DATE_TYPES[FILM.choice.pickSel].key, x = 540, y = 300;
  c.save(); c.translate(x, y);
  if (key === 'drive') {
    const b = 4 * Math.sin(wt * 12);
    for (let i = 0; i < 3; i++) line(c, [[-260 - 30 * i, -30 + 30 * i], [-200 - 30 * i, -30 + 30 * i]], 8, [.7, .8, 1], .6);
    paint(c, [1, .3, .4]); c.beginPath(); c.roundRect(-170, -20 + b, 340, 80, 24); c.fill();
    paint(c, [1, .45, .55]); poly(c, [[-100, -20 + b], [-60, -90 + b], [70, -90 + b], [110, -20 + b]]);
    paint(c, [.6, .85, 1], .8); poly(c, [[-80, -25 + b], [-52, -78 + b], [0, -78 + b], [0, -25 + b]]); poly(c, [[12, -25 + b], [12, -78 + b], [62, -78 + b], [90, -25 + b]]);
    for (const wx of [-95, 95]) { paint(c, [.25, .25, .3]); disc(c, wx, 65, 40); paint(c, [.8, .8, .85]); disc(c, wx, 65, 15); }
  } else if (key === 'vacay') {
    paint(c, [1, .6, .25]); c.beginPath(); c.roundRect(-110, -60, 220, 160, 20); c.fill();
    c.lineWidth = 16; paint(c, [.6, .4, .25]); c.beginPath(); c.arc(0, -60, 45, PI, TAU); c.stroke();
    for (const sx of [-55, 55]) { paint(c, [.6, .4, .25]); rect(c, sx - 8, -60, 16, 160); }
    paint(c, [.5, .9, 1]); disc(c, -20, 20, 22); paint(c, [1, .9, .4]); disc(c, 40, 50, 16);
    paint(c, [1, .95, .5]); disc(c, 190, -120, 34 + 3 * Math.sin(wt * 3));                       // sunshine
  } else if (key === 'stroll') {
    const bs = [[-230, 90, 150], [-140, 70, 230], [-70, 80, 120], [10, 90, 260], [100, 70, 170], [170, 80, 210]];
    for (const [bx, bw, bh] of bs) {
      paint(c, [.35, .4, .65]); rect(c, bx, 110 - bh, bw, bh);
      for (let wy = 120 - bh; wy < 95; wy += 30) for (let wx = bx + 12; wx < bx + bw - 12; wx += 24)
        if (Math.sin(wx * 7.1 + wy * 3.3 + Math.floor(wt * 2)) > -0.2) { paint(c, [1, .9, .45]); rect(c, wx, wy, 10, 12); }
    }
    paint(c, [1, .96, .82]); disc(c, 230, -130, 30);
  } else if (key === 'coffee') {
    for (let i = -1; i <= 1; i++) {                                                               // steam
      const pts = []; for (let k = 0; k <= 10; k++) { const yy = -40 - k * 14; pts.push([i * 40 + 14 * Math.sin(k * 0.8 + wt * 4 + i), yy]); }
      line(c, pts, 8, [1, 1, 1], .55);
    }
    paint(c, [.95, .9, .85]); poly(c, [[-100, -20], [100, -20], [80, 120], [-80, 120]]);
    c.lineWidth = 18; c.beginPath(); c.arc(105, 40, 38, -PI / 2, PI / 2); c.stroke();
    paint(c, [.55, .32, .2]); c.beginPath(); c.ellipse(0, -18, 98, 16, 0, 0, TAU); c.fill();
    paint(c, [1, .4, .55]); heart(c, 0, 55, 22);
  } else if (key === 'dinner') {
    paint(c, [.95, .95, 1]); c.beginPath(); c.ellipse(0, 60, 150, 50, 0, 0, TAU); c.fill();
    paint(c, [.8, .8, .9]); c.beginPath(); c.ellipse(0, 55, 95, 30, 0, 0, TAU); c.fill();
    line(c, [[-200, -10], [-200, 110]], 10, [.8, .8, .85]); line(c, [[200, -20], [200, 110]], 12, [.8, .8, .85]);
    paint(c, [1, .95, .8]); rect(c, 60, -110, 26, 110);                                           // candle
    const f = 1 + 0.15 * Math.sin(wt * 17);
    paint(c, [1, .75, .2]); c.beginPath(); c.ellipse(73, -130, 12 * f, 24 * f, 0, 0, TAU); c.fill();
  } else if (key === 'skating') {
    c.rotate(wt * 0.6);
    for (let k = 0; k < 6; k++) {                                                                 // a slowly turning snowflake
      c.save(); c.rotate(k * PI / 3);
      line(c, [[0, 0], [0, -150]], 14, [.7, .9, 1]);
      line(c, [[0, -70], [-35, -105]], 10, [.7, .9, 1]); line(c, [[0, -70], [35, -105]], 10, [.7, .9, 1]);
      line(c, [[0, -115], [-25, -140]], 8, [.7, .9, 1]); line(c, [[0, -115], [25, -140]], 8, [.7, .9, 1]);
      c.restore();
    }
  } else if (key === 'stars') {
    paint(c, [1, .95, .7]); disc(c, -40, 0, 110);
    paint(c, [0, 0, 0]); disc(c, 5, -30, 100);                                                    // opaque black cuts a crescent
    for (let k = 0; k < 5; k++) {
      const sx = 90 + 40 * k - (k % 2) * 30, sy = -120 + 55 * k * (k % 2 ? 1 : 0.6), tw = 0.5 + 0.5 * Math.sin(wt * 3 + k * 1.7);
      line(c, [[sx - 16, sy], [sx + 16, sy]], 6, [1, 1, .8], tw); line(c, [[sx, sy - 16], [sx, sy + 16]], 6, [1, 1, .8], tw);
    }
  } else {                                                                                        // suggest: a speech bubble
    paint(c, [1, .45, .65]); c.beginPath(); c.roundRect(-170, -120, 340, 200, 40); c.fill(); poly(c, [[-60, 70], [-120, 140], [0, 70]]);
    paint(c, [0, 0, 0]); c.font = `bold 170px ${SANS}`; c.textAlign = 'center'; c.fillText('?', 0, 50); c.textAlign = 'left';
  }
  c.restore();
}

// ======================================================================== email (via Web3Forms) + the text box
async function sendEmail(subject, text) {
  if (!EMAIL.web3formsKey) return { ok: false, reason: 'emailing is not set up' };
  try {
    const r = await fetch('https://api.web3forms.com/submit', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ access_key: EMAIL.web3formsKey, subject, from_name: 'DATE (game_ascii)', message: text }),
    });
    const j = await r.json().catch(() => ({}));
    return { ok: !!j.success, reason: j.message || `HTTP ${r.status}` };
  } catch (e) { return { ok: false, reason: 'no connection' }; }
}
const mailtoLink = (subject, text) => EMAIL.fallbackTo ? `mailto:${EMAIL.fallbackTo}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}` : '';
function summary(ch) {
  const D = ch.day, d = `${cap(WEEKDAYS[D.getDay()])} ${D.getDate()} ${cap(MONTHS[D.getMonth()])} ${D.getFullYear()}, ${timeText(ch.timeMin)}`;
  const plan = !ch.plan ? '(not picked)' : ch.plan.key === 'custom' ? `her own idea: "${ch.plan.idea}"` : ch.plan.label;
  return [`${cap(GIRL_NAME)} said YES!`, '', `When: ${d}`, `Plan: ${plan}`,
          `Times she tried the "no" button: ${ch.tries}`,
          `Attempts it took ${cap(BOY_NAME)}: ${(game && game.dlg ? game.dlg.attempt : 0) + 1} of ${DIALOGUE.length}`,
          '', 'The conversation:', ...(game && game.dlg ? game.dlg.log.map(l => `  [try ${l.attempt}] ${cap(BOY_NAME)}: ${l.he}\n            ${cap(GIRL_NAME)}: ${l.she}${l.warm ? '' : '  (cold)'}`) : []),
          '', `(sent from the DATE game, ${location.href.split('?')[0]})`];
}

/* The text box is real HTML laid over the bottom of the canvas, so phones get their normal keyboard. */
const Panel = {
  el: null, open: false,
  show({ title, placeholder, multiline, sendLabel, skipLabel, onSend, onSkip }) {
    const el = this.el = document.getElementById('panel');
    el.querySelector('.title').textContent = title;
    const old = el.querySelector('.field'); const field = document.createElement(multiline ? 'textarea' : 'input');
    field.className = 'field'; field.placeholder = placeholder; field.maxLength = multiline ? 1500 : 120; old.replaceWith(field);
    const send = el.querySelector('.send'), skip = el.querySelector('.skip'), status = el.querySelector('.status'), mail = el.querySelector('.mail');
    send.textContent = sendLabel; send.disabled = false; skip.textContent = skipLabel || ''; skip.hidden = !skipLabel;
    status.textContent = multiline ? '(ctrl/cmd + enter also sends)' : ''; mail.hidden = true;
    const go = () => { const v = field.value.trim(); if (!v) { field.focus(); return; } onSend(v, this); };
    send.onclick = go; skip.onclick = () => onSkip && onSkip(this);
    field.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && (!multiline || e.metaKey || e.ctrlKey)) { e.preventDefault(); go(); } };
    el.hidden = false; this.open = true; setTimeout(() => field.focus(), 50);
  },
  status(text, mailHref) {
    const s = this.el.querySelector('.status'), m = this.el.querySelector('.mail');
    s.textContent = text; if (mailHref) { m.href = mailHref; m.hidden = false; }
  },
  busy(b) { this.el.querySelector('.send').disabled = b; },
  hide() { if (this.el) this.el.hidden = true; this.open = false; canvas.focus(); },
};

function pickConfirm(game) {
  const ch = game.choice, type = DATE_TYPES[ch.pickSel];
  const finish = idea => ch.finishPick(game.wall(), type, idea);
  if (type.key !== 'custom') { finish(''); return 'coin'; }
  Panel.show({ title: `your idea for our date, ${GIRL_NAME.toLowerCase()}?`, placeholder: 'e.g. bowling, then late-night pancakes',
    multiline: false, sendLabel: 'that one! ->', skipLabel: 'back', onSend: v => { Panel.hide(); finish(v); Sound.play('coin'); },
    onSkip: () => Panel.hide() });
  return 'blip';
}
function dayConfirm(game) { game.choice.resume(game.wall()); return 'coin'; }
function timeConfirm(game) {
  const ch = game.choice, w = game.wall(), D = ch.day;
  ch.resume(w);
  ch.say(`see you ${WEEKDAYS[D.getDay()].toLowerCase()} <3    tap here or press R to replay`, w + (T_CELEBRATE - TIME_AT) + 1.5);
  ch.status = "it's a date <3";
  const what = ch.plan.key === 'custom' ? 'her own idea' : ch.plan.label;
  sendEmail(`💌 ${cap(GIRL_NAME)} said yes! ${what}, ${cap(DAY_NAMES[D.getDay()])} ${D.getDate()} ${cap(MONTHS[D.getMonth()]).slice(0, 3)}, ${timeText(ch.timeMin)}`,
            summary(ch).join('\n')).then(r => { ch.firstEmail = r; });
  return 'coin';
}
function openReply(game) {
  const ch = game.choice; ch.replyOpened = true;
  Panel.show({ title: `leave a little reply for ${BOY_NAME.toLowerCase()}  <3`, placeholder: 'type anything...', multiline: true,
    sendLabel: 'send <3', skipLabel: 'maybe later',
    onSend: async (text, p) => {
      p.busy(true); p.status('sending...');
      const subject = `💌 A reply from ${cap(GIRL_NAME)}`, body = [`${cap(GIRL_NAME)} wrote:`, '', text, '', '---', ...summary(ch)].join('\n');
      const r = await sendEmail(subject, body);
      if (r.ok) { p.status('sent! he will see it soon  <3'); Sound.play('happy'); setTimeout(() => p.hide(), 2200); }
      else { p.busy(false); const href = mailtoLink(subject, body);
             p.status(`couldn't send it (${r.reason}).` + (href ? ' you can send it from your email app instead:' : ''), href); }
    },
    onSkip: p => p.hide() });
}

// ======================================================================== the game
const FILM_CUES = [[T_KNEEL1 - 0.35, 'kneel'], [T_FLAP0, 'open'], [T_FLAP1, 'slide'], [T_TXT0, 'question']];
const YES_CUES = [[T_DROP0, 'drop'], [T_MARK0, 'scribble'], [T_CLOCK0 + 0.1, 'ticks'], [T_CELEBRATE, 'ding'], [T_CELEBRATE + 0.05, 'celebrate']];
const NO_CAPTIONS = ['are you sure? :(', 'pretty please?', 'think about the moon...', 'the no button seems broken  :)'];

class Choice {                                        // the yes / no question
  constructor() { this.sel = 0; this.noPos = [CHOICE_ROW, NO_COL]; this.noLabel = 'no'; this.tries = 0;
                  this.caption = ''; this.capAt = 0; this.yesAt = null; this.chosen = null; this.status = 'running · 30'; this.rand = rng(99);
                  this.stage = null; this.done = new Set(); this.pausedAt = 0; this.pauseStart = 0; this.pauseTotal = 0;
                  this.pickSel = 0; this.plan = null; this.replyOpened = false;
                  this.day = defaultDate(); this.timeMin = parseTime(params.get('time') || '17:00');
                  this.timeFrom = this.timeMin; this.timeChangedAt = -10; }
  /* seconds of the after-"yes" story so far; it stands still while she is choosing (stage is set) */
  elapsed(w) { return this.yesAt === null ? null : this.stage ? this.pausedAt : w - this.yesAt - this.pauseTotal; }
  pause(name, at) { this.stage = name; this.pausedAt = at; this.pauseStart = this.yesAt + this.pauseTotal + at; }
  resume(wall) { this.pauseTotal += wall - this.pauseStart; this.done.add(this.stage); this.stage = null; }
  setTime(m, wall) { this.timeFrom = clockMinutes(TIME_AT); this.timeMin = clamp(m, TIME_MIN, TIME_MAX); this.timeChangedAt = wall; }
  moveDay(n) { const d = clampDay(addDays(this.day, n)); const moved = !sameDay(d, this.day); this.day = d; return moved; }
  moveMonth(n) {
    const t = this.day, x = new Date(t.getFullYear(), t.getMonth() + n, 1), last = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
    x.setDate(Math.min(t.getDate(), last)); const d = clampDay(x); const moved = d.getMonth() !== t.getMonth(); this.day = d; return moved;
  }
  options() { return [[CHOICE_ROW, YES_COL, 'yes'], [this.noPos[0], this.noPos[1], this.noLabel]]; }
  say(text, wall) { this.caption = text; this.capAt = wall; }
  dodge(wall) {                                       // "no" jumps somewhere else; after a few tries it becomes "yes"
    this.tries++; this.say(NO_CAPTIONS[Math.min(this.tries, NO_CAPTIONS.length) - 1], wall);
    if (this.tries >= NO_CAPTIONS.length) { this.noLabel = 'yes'; this.noPos = [CHOICE_ROW, NO_COL]; return; }
    for (;;) { const r = randint(this.rand, 4, CHOICE_ROW), c = randint(this.rand, 6, COLS - 14);
               if (!(Math.abs(r - CHOICE_ROW) <= 1 && c < YES_COL + 12)) { this.noPos = [r, c]; return; } }
  }
  moveTo(i) { if (i === this.sel) return null; this.sel = i; return (i === 0 || this.noLabel === 'yes') ? 'happy' : 'sad'; }
  choose(i, wall) {
    if (this.yesAt !== null) return null;
    if (i === 1 && this.noLabel === 'no') { this.dodge(wall); this.sel = 0; return 'dodge'; }
    this.yesAt = wall; this.chosen = i;
    this.status = "it's a date <3"; return 'yes';
  }
  finishPick(wall, type, idea) {                      // the story carries on from where it paused
    this.plan = { ...type, idea: idea || '' };
    if (!TIME_FROM_LINK) { this.timeMin = this.timeFrom = parseTime(type.time); }
    this.resume(wall);
  }
  hit(row, col) {
    const o = this.options();
    for (let i = 0; i < o.length; i++) { const [r, c, label] = o[i]; if (Math.abs(row - r) <= 1 && col >= c - 2 && col <= c + 4 + label.length) return i; }
    return null;
  }
}

class Game {
  constructor() { this.t0 = performance.now() / 1000; this.reset('start'); }
  reset(phase = 'loading') {
    this.phase = phase; this.phaseAt = this.gt();
    this.sel = { sel: 0, boyLocked: false, errAt: null, nag: '', nagAt: -10, tries: 0, chosenAt: null, boyMoved: false };
    this.choice = new Choice(); this.frame = 0; this.filmStart = null; this.offset = 0;
    this.dlg = { active: false, done: false, attempt: 0, node: null, phase: null, at: 0, heAt: 0, he: '', she: '', sel: 0, score: 0, next: null, log: [] };
    this.lastWall = -1; this.lastStep = 0; this.loadStageN = 0; this.loaded = false; this.povStep = 0; this.lastY = null;
    Panel.hide();
  }
  gt() { return performance.now() / 1000 - this.t0; }
  u() { return this.gt() - this.phaseAt; }
  wall() { return this.filmStart === null ? 0 : this.gt() - this.filmStart + this.offset; }
  go(phase) {
    this.phase = phase; this.phaseAt = this.gt();
    if (phase === 'film') { this.filmStart = this.gt(); this.offset = 0; this.lastWall = -1; this.lastStep = 0; }
  }
  waiting(w) { return this.phase === 'film' && w >= T_WAIT - 1 && this.choice.yesAt === null; }
  skip() {
    if (this.phase === 'loading') { this.phaseAt = Math.min(this.phaseAt, this.gt() - LOAD_DONE); this.loadStageN = 99; }
    else if (this.phase === 'pov') this.go('film');
    else if (this.phase === 'film') {
      const target = this.dlg.done ? T_TXT0 - 0.3 : T_TALK - 0.05;
      if (this.wall() < target) { this.offset += target - this.wall(); this.lastWall = target; this.lastStep = 1e6; }
    }
  }

  // --- input: returns the name of a sound to play
  key(k) {
    if (this.phase === 'start') { this.go('loading'); return 'start'; }
    if (Panel.open) return null;
    if (k === 'r' || k === 'R') { this.reset(); return 'reset'; }
    if (k === 's' || k === 'S') { this.skip(); return null; }
    const move = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Tab'].includes(k), confirm = ['Enter', ' '].includes(k);
    if (this.phase === 'loading') { if (confirm && this.u() >= LOAD_DONE) { this.go('select'); return 'coin'; } return null; }
    if (this.phase === 'select') return this.selectInput(move ? 1 - this.sel.sel : null, confirm);
    if (this.phase === 'film' && this.dlg.active) {
      const d = this.dlg;
      if (d.phase !== 'choose') return null;
      const n = DIALOGUE[d.attempt].nodes[d.node].options.length;
      if (move) { d.sel = (d.sel + (k === 'ArrowUp' || k === 'ArrowLeft' ? n - 1 : 1)) % n; return 'blip'; }
      if (confirm) return this.say(d.sel);
      return null;
    }
    if (this.phase === 'film' && this.choice.stage === 'day') {
      const ch = this.choice, steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
      if (k in steps) return ch.moveDay(steps[k]) ? 'blip' : null;
      if (k === 'PageUp' || k === '[') return ch.moveMonth(-1) ? 'whoosh' : null;
      if (k === 'PageDown' || k === ']') return ch.moveMonth(1) ? 'whoosh' : null;
      if (confirm) return dayConfirm(this);
      return null;
    }
    if (this.phase === 'film' && this.choice.stage === 'time') {
      const ch = this.choice, w = this.wall();
      if (k === 'ArrowRight' || k === 'ArrowUp') { ch.setTime(ch.timeMin + TIME_STEP, w); return 'step0'; }
      if (k === 'ArrowLeft' || k === 'ArrowDown') { ch.setTime(ch.timeMin - TIME_STEP, w); return 'step1'; }
      if (confirm) return timeConfirm(this);
      return null;
    }
    if (this.phase === 'film' && this.choice.stage === 'pick') {
      const n = DATE_TYPES.length, ch = this.choice;
      if (k === 'ArrowDown' || k === 'ArrowRight' || k === 'Tab') { ch.pickSel = (ch.pickSel + 1) % n; return 'blip'; }
      if (k === 'ArrowUp' || k === 'ArrowLeft') { ch.pickSel = (ch.pickSel + n - 1) % n; return 'blip'; }
      if (confirm) return pickConfirm(this);
      return null;
    }
    if (this.phase === 'film' && this.waiting(this.wall())) {
      if (move) return this.choice.moveTo(1 - this.choice.sel);
      if (confirm) return this.choice.choose(this.choice.sel, this.wall());
    }
    return null;
  }
  pointer(x, y, down) {                                 // x, y in 1080 x 1920 canvas pixels
    if (this.phase === 'start') { if (down) { this.go('loading'); return 'start'; } return null; }
    if (Panel.open || y >= SH) return null;
    const row = Math.floor(y / CH), col = Math.floor(x / CW);
    if (this.phase === 'loading') { if (down && this.u() >= LOAD_DONE) { this.go('select'); return 'coin'; } return null; }
    if (this.phase === 'select') {
      const hit = PANELS.findIndex(([x0, x1]) => x >= x0 && x <= x1 && y >= PANEL_Y0 && y <= PANEL_Y1);
      if (hit < 0) return null;
      return this.selectInput(hit !== this.sel.sel ? hit : null, down);
    }
    if (this.phase === 'film') {
      const w = this.wall(), ch = this.choice;
      if (this.dlg.active) {
        const d = this.dlg; if (d.phase !== 'choose') return null;
        const i = optionRow(row), n = DIALOGUE[d.attempt].nodes[d.node].options.length;
        if (i < 0 || i >= n) return null;
        if (down) { d.sel = i; return this.say(i); }
        if (i !== d.sel) { d.sel = i; return 'blip'; }
        return null;
      }
      if (ch.stage === 'day') {
        if (!down) return null;
        if (y >= CAL_Y0 && y <= CAL_Y0 + 165) {           // tap the month arrows
          if (x < 220) return ch.moveMonth(-1) ? 'whoosh' : null;
          if (x > 860) return ch.moveMonth(1) ? 'whoosh' : null;
          return null;
        }
        const i = Math.floor((x - CAL_X0) / CELL_W), wk = Math.floor((y - GRID_Y + 8) / CELL_H), weeks = calWeeks(ch.day);
        if (i < 0 || i > 6 || wk < 0 || wk >= weeks.length || !weeks[wk][i]) return null;
        const d = new Date(ch.day.getFullYear(), ch.day.getMonth(), weeks[wk][i]);
        if (d < todayDate() || d > LAST_DAY) return 'sad';
        ch.day = d; return dayConfirm(this);
      }
      if (ch.stage === 'time') {
        if (!down) return null;
        if (Math.hypot(x - CLOCK_C[0], y - CLOCK_C[1]) < CLOCK_R + 30 || (y > 1120 && y < 1175 && x > TIME_X0 - 20)) return timeConfirm(this);
        if (y > 940 && y < 1120) {
          if (x > TIME_X0 - 80 && x < TIME_X0 + 160) { ch.setTime(ch.timeMin - TIME_STEP, w); return 'step1'; }
          if (x > 860) { ch.setTime(ch.timeMin + TIME_STEP, w); return 'step0'; }
        }
        return null;
      }
      if (ch.stage === 'pick') {
        const i = pickerRow(row);
        if (i < 0) return null;
        if (down) { ch.pickSel = i; return pickConfirm(this); }
        if (i !== ch.pickSel) { ch.pickSel = i; return 'blip'; }
        return null;
      }
      if (ch.done.has('time') && down && row >= ROWS - 3 && ch.elapsed(w) > T_CELEBRATE + 1.5) { this.reset(); return 'reset'; }
      if (!this.waiting(w)) return null;
      const i = ch.hit(row, col);
      if (!down && i === 1 && ch.noLabel === 'no') { ch.dodge(w); ch.sel = 0; return 'sad'; }   // "no" runs from the mouse
      if (i === null) return null;
      if (down) return ch.choose(i, w);
      return ch.moveTo(i);
    }
    return null;
  }
  selectInput(newSel, confirm) {
    const s = this.sel, gt = this.gt();
    if (s.chosenAt !== null || (s.errAt !== null && gt - s.errAt < popupDur())) return null;
    let snd = null;
    if (newSel !== null) { s.sel = newSel; snd = 'blip'; }
    if (!confirm) return snd;
    if (s.sel === 0) {                                  // sangram: unavailable, in a funny way
      if (!s.boyLocked) { s.errAt = gt; s.boyLocked = true; }
      else { s.nag = lockedLines()[s.tries % 4]; s.nagAt = gt; s.tries++; }
      return 'buzzer';
    }
    s.chosenAt = gt; return 'coin';
  }

  // --- the conversation
  say(i) {                                            // she picks option i
    const d = this.dlg, A = DIALOGUE[d.attempt], o = A.nodes[d.node].options[i];
    d.she = o.she; d.score += o.warm ? 1 : 0; d.next = o.next; d.phase = 'she'; d.at = this.gt();
    d.log.push({ attempt: d.attempt + 1, he: A.nodes[d.node].he, she: o.she, warm: !!o.warm });
    return o.warm ? 'happy' : 'sad';
  }
  talk(out) {                                         // advance the conversation; called every frame
    const d = this.dlg, gt = this.gt(), A = DIALOGUE[d.attempt];
    const lineDone = (text, at, cps) => gt - at >= text.length / cps;
    if (d.phase === 'he' && lineDone(d.he, d.heAt, 35) && gt - d.heAt > 0.4) {
      if (d.node === null) {                          // that was his win / lose line
        if (gt - d.heAt < d.he.length / 35 + 1.6) return;
        if (d.won) {                                  // on with the proposal
          d.active = false; d.done = true;
          this.offset -= this.wall() - T_TALK; this.lastWall = T_TALK;
          return;
        }
        d.phase = 'leave'; d.at = gt; out.push(['whoosh', 0.7]); return;
      }
      d.phase = 'choose'; d.sel = 0; return;
    }
    if (d.phase === 'she' && lineDone(d.she, d.at, 40) && gt - d.at > d.she.length / 40 + 1.0) {
      if (d.next !== 'end') { d.node = d.next; d.he = A.nodes[d.node].he; d.heAt = gt; d.she = ''; d.phase = 'he'; out.push(['blip', 0.7]); return; }
      d.won = d.score >= A.pass || d.attempt >= DIALOGUE.length - 1;
      d.node = null; d.he = d.won ? A.win : (A.lose || '...'); d.heAt = gt; d.she = ''; d.phase = 'he';
      out.push([d.won ? 'coin' : 'buzzer', 1]); return;
    }
    if (d.phase === 'leave' && gt - d.at >= 1.5) {
      d.attempt = Math.min(d.attempt + 1, DIALOGUE.length - 1); d.phase = 'card'; d.at = gt; out.push(['loaded', 0.8]); return;
    }
    if (d.phase === 'card' && gt - d.at >= 2.6) {    // start the film again: he runs in with the new plan
      d.active = false; d.score = 0; d.node = null; d.he = d.she = '';
      this.filmStart = gt; this.offset = 0; this.lastWall = -1; this.lastStep = 0;
    }
  }

  // --- things that happen on their own: returns [sound, volume] pairs
  update() {
    const out = [], u = this.u(), gt = this.gt();
    if (this.phase === 'loading') {
      const st = loadStage(u);
      if (st > this.loadStageN && this.loadStageN < 99) out.push(['blip', 0.6]);
      this.loadStageN = Math.max(this.loadStageN, st);
      if (u >= LOAD_DONE && !this.loaded) { this.loaded = true; out.push(['loaded', 1]); }
    } else if (this.phase === 'select') {
      const s = this.sel;
      if (s.errAt !== null && gt - s.errAt >= popupDur() && !s.boyMoved) { s.boyMoved = true; s.sel = 1; out.push(['blip', 1]); }
      if (s.chosenAt !== null && gt - s.chosenAt >= 2) { this.go('pov'); out.push(['whoosh', 1]); }
    } else if (this.phase === 'pov') {
      const step = Math.floor(povStepPhase(u) / PI);
      if (step > this.povStep && u < 4.3) out.push(['step' + (step % 2), clamp(0.15 + 0.85 * (1 - povZ(u) / 33))]);
      this.povStep = Math.max(this.povStep, step);
      if (u >= POV_DUR) this.go('film');
    } else if (this.phase === 'film') {
      const d = this.dlg;
      if (!d.done && !d.active && this.wall() >= T_TALK && DIALOGUE.length) {   // he has reached her: talk
        const A = DIALOGUE[d.attempt];
        d.active = true; d.node = A.start; d.he = A.nodes[A.start].he; d.heAt = this.gt(); d.she = ''; d.phase = 'he'; d.score = 0;
        out.push(['blip', 0.8]);
      }
      if (d.active) { this.talk(out); this.lastWall = Math.min(this.wall(), T_TALK); return out; }
      const a = this.lastWall, b = this.wall();
      for (const [t, n] of FILM_CUES) if (a < t && t <= b) out.push([n, 1]);
      if (b < T_RUN1) {
        const step = Math.floor(stridePhase(b) / PI);
        if (step > this.lastStep && b > T_RUN0) out.push(['step' + (step % 2), 1]);
        this.lastStep = Math.max(this.lastStep, step);
      }
      const ch = this.choice;
      if (ch.yesAt !== null) {
        if (!ch.stage) for (const [at, name] of PAUSES)
          if (!ch.done.has(name) && b - ch.yesAt - ch.pauseTotal >= at) { ch.pause(name, at); if (name === 'pick') out.push(['whoosh', 0.6]); break; }
        const ya = this.lastY ?? 0, yb = ch.elapsed(b);
        for (const [t, n] of YES_CUES) if (ya < t && t <= yb) out.push([n, 1]);
        const ca = ya - T_CELEBRATE, cb = yb - T_CELEBRATE;
        if (cb > 0 && burstTimes(ca, cb).length) out.push(['pop', 0.8]);
        if (ch.done.has('time') && !ch.replyOpened && yb >= T_CELEBRATE + 2.5) openReply(this);
        this.lastY = yb;
      }
      this.lastWall = b;
    }
    return out;
  }

  // --- one frame
  render() {
    const gt = this.gt(), u = this.u(); this.frame++;
    let grid, status, hearts = 0, codeFrac = 0;
    if (this.phase === 'film') {
      const w = this.wall(), c = this.choice;
      if (this.waiting(w) && c.status.startsWith('running')) c.status = 'waiting for your answer_';
      FILM = { choice: c, wall: w, dlg: this.dlg, gt };
      const t = this.dlg.active ? T_TALK : Math.min(w, T_WAIT);
      if (this.dlg.active) c.status = this.dlg.phase === 'choose' ? 'your turn_' : 'talking...';
      else if (c.status === 'your turn_' || c.status === 'talking...') c.status = 'running · 30';
      grid = filmGrid(t, w); status = c.status; codeFrac = t / DUR;
      const ht = heartsT(t); hearts = ht < T_HEARTS ? 0 : Math.min(99, Math.floor((ht - T_HEARTS) * 9));
    } else {
      status = { start: 'press start_', loading: 'loading_', select: 'choose your character_', pov: 'running · 30' }[this.phase];
      grid = this.phase === 'start' ? startGrid(gt) : this.phase === 'loading' ? loadingGrid(u, gt)
           : this.phase === 'select' ? selectGrid(this.sel, u, gt) : povGrid(u, gt);
    }
    paintGrid(grid);
    paintPanel(this.frame, status, hearts, gt, codeFrac);
  }
}

// ======================================================================== wiring
let game;
function toCanvas(e) {
  const r = canvas.getBoundingClientRect();
  // the canvas keeps its 9:16 shape inside its box (object-fit: contain)
  const scale = Math.min(r.width / W, r.height / H), ox = r.left + (r.width - W * scale) / 2, oy = r.top + (r.height - H * scale) / 2;
  return [(e.clientX - ox) / scale, (e.clientY - oy) / scale];
}
function handle(snd) {
  if (!snd) return;
  if (snd === 'start') { Sound.init(); Sound.startMusic(); Sound.play('blip'); return; }
  if (snd === 'reset') { Sound.startMusic(); return; }
  Sound.play(snd);
}
window.addEventListener('keydown', e => {
  if (e.target && /^(INPUT|TEXTAREA|BUTTON|A)$/.test(e.target.tagName)) return;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Tab', ' '].includes(e.key)) e.preventDefault();
  if (e.repeat) return;
  Sound.init(); handle(game.key(e.key));
});
canvas.addEventListener('pointerdown', e => { Sound.init(); const [x, y] = toCanvas(e); handle(game.pointer(x, y, true)); });
canvas.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { const [x, y] = toCanvas(e); handle(game.pointer(x, y, false)); } });

let lastFrame = 0;
function loop(now) {
  requestAnimationFrame(loop);
  if (now - lastFrame < 1000 / 31) return;            // about 30 frames a second, like the original
  lastFrame = now;
  for (const [n, v] of game.update()) Sound.play(n, v);
  game.render();
}
async function boot() {
  try { await document.fonts.load(GRID_FONT); } catch (e) {}
  buildRamp(); buildCode();
  game = new Game();
  window.__game = game;                               // handy for debugging in the console
  canvas.focus();
  requestAnimationFrame(loop);
}
boot();
