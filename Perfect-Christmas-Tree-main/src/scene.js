/* =========================================================================
   scene.js  —  粒子几何生成（移植自 perfect_christmas_tree.py build_scene）
   每个粒子 10 个 float：x y z | r g b | size | phase | kind | speed
   坐标系：Z 轴向上（与原版一致）
   ========================================================================= */
'use strict';

const TAU = Math.PI * 2;

/* ---------- 可复现随机（mulberry32 + 正态/指数） ---------- */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class RNG {
  constructor(seed) { this._n = mulberry32(seed); this._spare = null; }
  r() { return this._n(); }
  u(a, b) { return a + (b - a) * this._n(); }
  int(n) { return Math.floor(this._n() * n) | 0; }
  nrm(m, s) {
    if (this._spare !== null) { const v = this._spare; this._spare = null; return m + s * v; }
    let u = 0; while (u === 0) u = this._n();
    const v = this._n();
    const R = Math.sqrt(-2 * Math.log(u));
    this._spare = R * Math.sin(TAU * v);
    return m + s * R * Math.cos(TAU * v);
  }
  exp(scale) { return -scale * Math.log(1 - this._n()); }
}

class Palette {
  constructor(colors, weights) { this.c = colors; this.w = weights || null; }
  pick(rng, out) {
    const n = this.c.length;
    let idx;
    if (this.w) {
      const t = rng.r(); let acc = 0; idx = n - 1;
      for (let i = 0; i < n; i++) { acc += this.w[i]; if (t <= acc) { idx = i; break; } }
    } else idx = (rng.r() * n) | 0;
    const c = this.c[idx];
    out[0] = c[0]; out[1] = c[1]; out[2] = c[2];
    return idx;
  }
}

/* ---------- 几何参数（与原版一致） ---------- */
const TREE_H = 9.30, TREE_R = 4.90, TAPER = 0.86;

const clamp = (x, a, b) => x < a ? a : (x > b ? b : x);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

class SceneBuilder {
  constructor() { this.parts = []; this.count = 0; }
  addBlock(n, fill) {
    const a = new Float32Array(n * 10);
    for (let i = 0; i < n; i++) fill(a, i * 10, i);
    this.parts.push(a); this.count += n;
  }
  finish() {
    const out = new Float32Array(this.count * 10);
    let o = 0;
    for (const p of this.parts) { out.set(p, o); o += p.length; }
    this.parts.length = 0;
    return out;
  }
}

/* ---------- “Merry Christmas” 点阵字样：使用烘焙好的字形蒙版 ---------- */
async function buildGreeting(rng, q, dpiScale) {
  dpiScale = dpiScale || 1;
  const img = new Image();
  img.src = GREETING_MASK;
  try { await img.decode(); } catch (e) { return null; }
  const cv = document.createElement('canvas');
  cv.width = img.width; cv.height = img.height;
  const ctx = cv.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const w = cv.width, h = cv.height;

  const pixels = ctx.getImageData(0, 0, w, h).data;
  const xs = [], ys = [];
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (pixels[(y * w + x) * 4 + 3] > 115) {
        xs.push(x); ys.push(y);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  const total = xs.length;
  if (!total) return null;
  const tw = Math.max(1, maxX - minX + 1);
  const th = Math.max(1, maxY - minY + 1);
  const take = Math.min(total, Math.round(12000 * q));
  const ndcW = 0.53;
  const ndcH = ndcW * (th / tw) * 1.55;
  const pal = new Palette([[2.30, 2.55, 2.45], [1.80, 2.20, 2.10]], [0.55, 0.45]);
  const c = [0, 0, 0];
  // 无放回抽样（与 np.random.choice(..., replace=False) 一致）
  const order = new Int32Array(total);
  for (let i = 0; i < total; i++) order[i] = i;
  for (let i = 0; i < take; i++) {
    const j = i + ((rng.r() * (total - i)) | 0);
    const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
  }
  const b = new SceneBuilder();
  b.addBlock(take, (a, o, i) => {
    const k = order[i];
    const tx = ((xs[k] - minX) / tw - 0.5) * ndcW - 0.62;
    const tz = (0.5 - (ys[k] - minY) / th) * ndcH + 0.60;
    pal.pick(rng, c);
    a[o] = tx; a[o + 1] = 0; a[o + 2] = tz;
    a[o + 3] = c[0]; a[o + 4] = c[1]; a[o + 5] = c[2];
    a[o + 6] = rng.u(0.018, 0.032);
    a[o + 7] = rng.u(0, TAU);
    a[o + 8] = 16;
    a[o + 9] = rng.u(0.25, 1.10);
  });
  return b.finish();
}

/* ---------- 主体场景 ---------- */
async function buildScene(q, onProgress) {
  const b = new SceneBuilder();
  const rng = new RNG(2026);
  const c = [0, 0, 0];
  let step = 0;
  const tick = async (label) => {
    step++;
    if (onProgress) onProgress(step / 24, label);
    await new Promise(r => setTimeout(r, 0));
  };

  /* 1. 地面宽环带 ---------------------------------------------------- */
  await tick('地面星环');
  {
    const rings = [2.0, 2.7, 3.5, 4.4, 5.4, 6.5, 7.7, 9.0, 10.4, 11.9, 13.5, 15.3];
    const wts = rings.map(r => Math.pow(r, 0.8));
    const sum = wts.reduce((s, v) => s + v, 0);
    const cum = []; let acc = 0;
    for (const wv of wts) { acc += wv / sum; cum.push(acc); }
    const pal = new Palette([[2.25, 1.78, .93], [1.62, 1.26, .63], [2.55, 2.14, 1.30]], [.42, .30, .28]);
    const palCool = new Palette([[2.14, 1.28, 1.75], [1.72, .96, 1.49]]);
    const n = Math.round(84000 * q);
    b.addBlock(n, (a, o) => {
      let t = rng.r(), rid = rings.length - 1;
      for (let i = 0; i < cum.length; i++) { if (t <= cum[i]) { rid = i; break; } }
      const base = rings[rid];
      const ang = rng.u(0, TAU);
      let r = base + .075 * Math.sin(3 * ang + base * .8) + .04 * Math.sin(7 * ang - base);
      r += rng.nrm(0, .10 + .007 * base);
      if ((rid % 4) === 2) palCool.pick(rng, c); else pal.pick(rng, c);
      const jit = rng.u(.85, 1.15);
      const broken = .30 + .70 * Math.pow(.5 + .5 * Math.sin(ang * 3 + base * .76), .65);
      const inner = clamp((base - 1.0) / 4.3, .18, 1.0);
      const k = broken * inner * rng.u(.40, 1.10) * jit;
      a[o] = r * Math.cos(ang); a[o + 1] = r * Math.sin(ang); a[o + 2] = rng.nrm(.02, .035);
      a[o + 3] = c[0] * k; a[o + 4] = c[1] * k; a[o + 5] = c[2] * k;
      a[o + 6] = rng.u(.050, .104); a[o + 7] = rng.u(0, TAU); a[o + 8] = 0; a[o + 9] = 0;
    });
  }

  /* 2. 整盘细碎金尘 -------------------------------------------------- */
  await tick('地面金尘');
  {
    const n = Math.round(65000 * q);
    const pal = new Palette([[1.48, 1.17, .62], [1.90, 1.49, .82], [1.65, .91, 1.38]], [.40, .33, .27]);
    b.addBlock(n, (a, o) => {
      const r = Math.sqrt(rng.u(4, 16.6 * 16.6));
      const ang = rng.u(0, TAU);
      pal.pick(rng, c);
      const k = rng.u(.16, .62) * rng.u(.85, 1.15);
      a[o] = r * Math.cos(ang); a[o + 1] = r * Math.sin(ang); a[o + 2] = rng.nrm(.01, .05);
      a[o + 3] = c[0] * k; a[o + 4] = c[1] * k; a[o + 5] = c[2] * k;
      a[o + 6] = rng.u(.044, .096); a[o + 7] = rng.u(0, TAU); a[o + 8] = 0; a[o + 9] = 0;
    });
  }

  /* 3. 四条旋臂 ------------------------------------------------------ */
  await tick('银河旋臂');
  {
    const n = Math.round(30000 * q);
    const pal = new Palette([[2.1, 1.68, .85], [2.55, 2.08, 1.16]]);
    const palCool = new Palette([[2.15, 1.17, 1.69], [1.85, 1.13, 1.63]]);
    b.addBlock(n, (a, o) => {
      const arm = rng.int(4);
      const r = rng.u(2.5, 16);
      const ang = arm * Math.PI / 2 + r * .33 + rng.nrm(0, .10);
      if (arm === 1) palCool.pick(rng, c); else pal.pick(rng, c);
      const k = rng.u(.18, .68) * rng.u(.85, 1.15);
      a[o] = r * Math.cos(ang); a[o + 1] = r * Math.sin(ang); a[o + 2] = rng.nrm(.04, .035);
      a[o + 3] = c[0] * k; a[o + 4] = c[1] * k; a[o + 5] = c[2] * k;
      a[o + 6] = rng.u(.050, .102); a[o + 7] = rng.u(0, TAU); a[o + 8] = 0; a[o + 9] = 0;
    });
  }

  /* 4. 星芒大光斑 ---------------------------------------------------- */
  await tick('星芒');
  {
    const n = Math.round(5000 * q);
    const pal = new Palette([[3.65, 2.95, 1.65], [3.45, 2.72, 1.15], [3.65, 2.12, 2.83]], [.45, .29, .26]);
    b.addBlock(n, (a, o) => {
      const r = Math.sqrt(rng.u(6.25, 256));
      const ang = rng.u(0, TAU);
      pal.pick(rng, c);
      const jit = rng.u(.85, 1.15);
      a[o] = r * Math.cos(ang); a[o + 1] = r * Math.sin(ang); a[o + 2] = rng.u(.03, .12);
      a[o + 3] = c[0] * jit; a[o + 4] = c[1] * jit; a[o + 5] = c[2] * jit;
      a[o + 6] = rng.u(.09425, .21025); a[o + 7] = rng.u(0, TAU); a[o + 8] = 7; a[o + 9] = 0;
    });
  }

  /* 5. 树脚暖色喷泉 -------------------------------------------------- */
  await tick('树脚暖光');
  {
    const n = Math.round(950 * q);
    const pal = new Palette([[2.95, 2.06, .95], [3.2, 2.5, 1.3], [2.5, 1.5, .62]]);
    b.addBlock(n, (a, o) => {
      const r = Math.abs(rng.nrm(.20, .11));
      const ang = rng.u(0, TAU);
      pal.pick(rng, c);
      const jit = rng.u(.85, 1.15);
      a[o] = r * Math.cos(ang); a[o + 1] = r * Math.sin(ang); a[o + 2] = rng.nrm(.40, .18);
      a[o + 3] = c[0] * jit; a[o + 4] = c[1] * jit; a[o + 5] = c[2] * jit;
      a[o + 6] = rng.u(.055, .11); a[o + 7] = rng.u(0, TAU); a[o + 8] = 7; a[o + 9] = 0;
    });
    const pts = [[0, 0, .35, 1.12, .68, .26, 1.45], [0, 0, .39, 2.4, 1.55, .72, .52]];
    b.addBlock(2, (a, o, i) => {
      const p = pts[i];
      a[o] = p[0]; a[o + 1] = p[1]; a[o + 2] = p[2];
      a[o + 3] = p[3]; a[o + 4] = p[4]; a[o + 5] = p[5];
      a[o + 6] = p[6]; a[o + 7] = rng.u(0, TAU); a[o + 8] = 6; a[o + 9] = 0;
    });
  }

  /* 6. 十三层下垂针叶枝（树体） ------------------------------------- */
  await tick('冷杉针叶');
  const tierH = [], tierR = [], tierA = [], tierB = [];
  {
    for (let tier = 0; tier < 13; tier++) {
      const height = .018 + tier * .071;
      const count = Math.max(3, Math.round(19 - tier * 1.12));
      for (let index = 0; index < count; index++) {
        tierA.push((index + (rng.r() - .5) * .73) * TAU / count + tier * 1.41);
        tierH.push(height + (rng.r() - .5) * .034);
        tierR.push(TREE_R * Math.pow(1 - height, TAPER) * (.86 + .17 * rng.r()));
        tierB.push(.10 + .09 * rng.r());
      }
    }
  }
  const tierN = tierH.length;
  {
    const n = Math.round(250000 * q);
    const pal = new Palette([[0.95, 1.55, 2.05], [0.72, 1.28, 1.78], [1.18, 1.80, 2.30]], [.42, .34, .24]);
    b.addBlock(n, (a, o) => {
      const pk = (rng.r() * tierN) | 0;
      const tip = tierH[pk];
      const radius = tierR[pk] * (1.0 + 0.30 * Math.exp(-tip * 9.0));
      const angle = tierA[pk];
      const bend = tierB[pk];
      const len = .24 + .76 * Math.pow(rng.r(), .73);
      const along = radius * len;
      const spread = radius * (.70 - len * .56);
      const side = (rng.r() + rng.r() - 1) * spread * .52;
      const tuft = (rng.r() + rng.r() - 1) * spread * .092;
      const a2 = angle + (1 - len) * .22 * Math.sin(angle * 3);
      const x = Math.cos(a2) * along - Math.sin(a2) * side;
      const z = Math.sin(a2) * along + Math.cos(a2) * side;
      const y = TREE_H * (tip + bend * Math.pow(1 - len, 1.6) + .020 * Math.pow(len, 5)) + tuft;
      const shade = (.34 + .66 * Math.pow(len, 1.4)) * rng.u(.50, 1.05);
      pal.pick(rng, c);
      const k = shade * (1.0 + 0.40 * Math.exp(-tip * 8.0)) * rng.u(.85, 1.15);
      a[o] = x; a[o + 1] = z; a[o + 2] = y;
      a[o + 3] = c[0] * k; a[o + 4] = c[1] * k; a[o + 5] = c[2] * k;
      a[o + 6] = rng.u(.042, .080); a[o + 7] = rng.u(0, TAU); a[o + 8] = 1; a[o + 9] = 0;
    });
  }

  /* 7. 树体内部填充 -------------------------------------------------- */
  await tick('树体填充');
  {
    const n = Math.round(30000 * q);
    const pal = new Palette([[0.62, 1.05, 1.42], [0.48, 0.85, 1.20], [0.38, 0.70, 1.00]]);
    b.addBlock(n, (a, o) => {
      const level = rng.r();
      const upper = rng.r() < .42;
      const height = upper ? .490 + .464 * (1 - Math.pow(1 - level, .69))
                           : .012 + .55 * Math.pow(level, .82);
      const ang = rng.r() * TAU;
      const env = TREE_R * Math.pow(1 - height, TAPER);
      const pocket = rng.r() < .65 ? .64 + .30 * Math.pow(rng.r(), .84)
                                   : .20 + .57 * Math.sqrt(rng.r());
      const grain = .976 + .023 * Math.sin(ang * 9 + height * 49);
      const rr = env * pocket * grain;
      pal.pick(rng, c);
      const k = rng.u(.22, .70) * rng.u(.85, 1.15);
      a[o] = Math.cos(ang) * rr; a[o + 1] = Math.sin(ang) * rr; a[o + 2] = height * TREE_H;
      a[o + 3] = c[0] * k; a[o + 4] = c[1] * k; a[o + 5] = c[2] * k;
      a[o + 6] = rng.u(.036, .075); a[o + 7] = rng.u(0, TAU); a[o + 8] = 3; a[o + 9] = 0;
    });
  }

  /* 8. 外缘光晕 ------------------------------------------------------ */
  await tick('外缘光晕');
  {
    const n = Math.round(30000 * q);
    const pal = new Palette([[0.52, 0.92, 1.28], [0.66, 1.10, 1.45]]);
    b.addBlock(n, (a, o) => {
      const height = rng.r() < .30 ? rng.r() : 1 - Math.pow(rng.r(), .65);
      const ang = rng.r() * TAU;
      const halo = .75 + .307 * Math.pow(rng.r(), .72);
      const tex = 1 + .055 * Math.sin(height * 26 * Math.PI + Math.sin(ang * 3) * .8);
      const rr = TREE_R * Math.pow(1 - height, TAPER) * halo * tex;
      pal.pick(rng, c);
      const k = rng.u(.16, .52) * rng.u(.85, 1.15);
      a[o] = Math.cos(ang) * rr; a[o + 1] = Math.sin(ang) * rr; a[o + 2] = height * TREE_H;
      a[o + 3] = c[0] * k; a[o + 4] = c[1] * k; a[o + 5] = c[2] * k;
      a[o + 6] = rng.u(.048, .100); a[o + 7] = rng.u(0, TAU); a[o + 8] = 8; a[o + 9] = 0;
    });
  }

  /* 9. 枝头闪烁星 ------------------------------------------------ */
  await tick('枝头闪烁');
  {
    const n = Math.round(2600 * q);
    const pal = new Palette([[1.85, 2.60, 3.10], [1.45, 2.20, 2.75]]);
    b.addBlock(n, (a, o) => {
      const height = 1 - Math.pow(rng.r(), .70);
      const ang = rng.r() * TAU;
      const rr = TREE_R * Math.pow(1 - height, TAPER) * rng.u(.86, 1.06);
      pal.pick(rng, c);
      const jit = rng.u(.85, 1.15);
      a[o] = Math.cos(ang) * rr; a[o + 1] = Math.sin(ang) * rr; a[o + 2] = height * TREE_H;
      a[o + 3] = c[0] * jit; a[o + 4] = c[1] * jit; a[o + 5] = c[2] * jit;
      a[o + 6] = rng.u(.080, .175); a[o + 7] = rng.u(0, TAU); a[o + 8] = 10; a[o + 9] = rng.u(.2, 1.1);
    });
  }

  /* 10. 蓝色灯带（7 圈） -------------------------------------------- */
  await tick('蓝色灯带');
  {
    const n = Math.round(45000 * q);
    const pal = new Palette([[2.45, 2.95, 3.25], [2.10, 2.60, 2.95], [2.80, 3.20, 3.50]], [.40, .34, .26]);
    b.addBlock(n, (a, o) => {
      const tu = rng.r();
      const [r, ang, z] = helixPath(tu);
      const rad = r + rng.nrm(0, .012);
      pal.pick(rng, c);
      const jit = rng.u(.85, 1.15);
      a[o] = Math.cos(ang) * rad; a[o + 1] = Math.sin(ang) * rad;
      a[o + 2] = z + rng.nrm(0, .012);
      a[o + 3] = c[0] * jit; a[o + 4] = c[1] * jit; a[o + 5] = c[2] * jit;
      a[o + 6] = rng.u(.030, .050); a[o + 7] = clamp(tu, 0, 1); a[o + 8] = 2; a[o + 9] = 0;
    });
  }

  /* 11. 彩球挂饰 ---------------------------------------------------- */
  await tick('彩球挂饰');
  {
    const n = Math.round(64 * q);
    const pal = new Palette([[2.60, .55, .72], [2.45, 1.75, .60], [2.40, 2.10, 1.55]], [.36, .40, .24]);
    b.addBlock(n, (a, o) => {
      const pk = (rng.r() * tierN) | 0;
      const len = rng.u(.35, .92);
      const radius = tierR[pk] * (1.0 + 0.30 * Math.exp(-tierH[pk] * 9.0)) * len;
      const angle = tierA[pk];
      const y = TREE_H * (tierH[pk] + tierB[pk] * Math.pow(1 - len, 1.6));
      pal.pick(rng, c);
      const jit = rng.u(.85, 1.15);
      a[o] = Math.cos(angle) * radius; a[o + 1] = Math.sin(angle) * radius;
      a[o + 2] = y + rng.nrm(0, .05);
      a[o + 3] = c[0] * jit; a[o + 4] = c[1] * jit; a[o + 5] = c[2] * jit;
      a[o + 6] = rng.u(.22, .40); a[o + 7] = rng.u(0, TAU); a[o + 8] = 11; a[o + 9] = rng.u(.2, .7);
    });
  }

  /* 12. 远景尘埃 / 落雪 / 大光斑 ------------------------------------ */
  await tick('远景雪尘');
  {
    const n = Math.round(12500 * q);
    const pal = new Palette([[1.9, 1.52, .85], [2.30, 1.97, 1.28], [2.2, 1.25, 1.85]], [.43, .32, .25]);
    b.addBlock(n, (a, o) => {
      pal.pick(rng, c);
      const k = rng.u(.40, 1.20) * rng.u(.85, 1.15);
      a[o] = rng.u(-45, 45); a[o + 1] = rng.u(-45, 45); a[o + 2] = rng.u(-7, 33);
      a[o + 3] = c[0] * k; a[o + 4] = c[1] * k; a[o + 5] = c[2] * k;
      a[o + 6] = rng.u(.090, .216); a[o + 7] = rng.u(0, TAU); a[o + 8] = 4; a[o + 9] = 0;
    });
  }
  {
    const n = Math.round(2600 * q);
    const pal = new Palette([[2.65, 2.20, 1.3], [2.95, 2.66, 1.95], [2.80, 1.75, 2.40]], [.42, .32, .26]);
    b.addBlock(n, (a, o) => {
      pal.pick(rng, c);
      const k = rng.u(.62, 1.28) * rng.u(.85, 1.15);
      a[o] = rng.u(-18, 18); a[o + 1] = rng.u(-18, 18); a[o + 2] = rng.u(-4, 27);
      a[o + 3] = c[0] * k; a[o + 4] = c[1] * k; a[o + 5] = c[2] * k;
      a[o + 6] = rng.u(.1125, .275); a[o + 7] = rng.u(0, TAU); a[o + 8] = 5; a[o + 9] = rng.u(.45, 1.15);
    });
  }
  {
    const n = Math.round(65 * q);
    const pal = new Palette([[.50, .40, .19], [.44, .34, .20], [.47, .23, .37]], [.42, .32, .26]);
    b.addBlock(n, (a, o) => {
      pal.pick(rng, c);
      const jit = rng.u(.85, 1.15);
      a[o] = rng.u(-16, 16); a[o + 1] = rng.u(-10, 12); a[o + 2] = rng.u(-3, 20);
      a[o + 3] = c[0] * jit; a[o + 4] = c[1] * jit; a[o + 5] = c[2] * jit;
      a[o + 6] = rng.u(.50, 1.12); a[o + 7] = rng.u(0, TAU); a[o + 8] = 12; a[o + 9] = rng.u(.35, .85);
    });
  }

  /* 13. 第二随机流：地面中颗粒 / 外盘 / 高空过渡 -------------------- */
  const extra = new RNG(0x5EED2026 ^ 820);
  await tick('地面中颗粒');
  {
    const n = Math.round(11000 * q);
    const pal = new Palette([[3.40, 2.65, 1.45], [3.55, 3.00, 1.85], [3.40, 1.80, 2.70]], [.44, .30, .26]);
    b.addBlock(n, (a, o) => {
      const r = Math.sqrt(extra.u(3.8 * 3.8, 16.5 * 16.5));
      const ang = extra.u(0, TAU);
      pal.pick(extra, c);
      const k = extra.u(.65, 1.10) * extra.u(.85, 1.15);
      a[o] = r * Math.cos(ang); a[o + 1] = r * Math.sin(ang); a[o + 2] = extra.u(.025, .10);
      a[o + 3] = c[0] * k; a[o + 4] = c[1] * k; a[o + 5] = c[2] * k;
      a[o + 6] = extra.u(.105, .220); a[o + 7] = extra.u(0, TAU); a[o + 8] = 13; a[o + 9] = 0;
    });
  }
  await tick('外盘星尘');
  {
    const n = Math.round(15000 * q);
    const pal = new Palette([[1.85, 1.46, .78], [2.0, 1.64, 1.0], [1.95, 1.08, 1.62]], [.44, .30, .26]);
    b.addBlock(n, (a, o) => {
      const r = Math.sqrt(extra.u(3.2 * 3.2, 16.6 * 16.6));
      const ang = extra.u(0, TAU);
      pal.pick(extra, c);
      const k = extra.u(.20, .58) * extra.u(.85, 1.15);
      a[o] = r * Math.cos(ang); a[o + 1] = r * Math.sin(ang); a[o + 2] = extra.nrm(.025, .04);
      a[o + 3] = c[0] * k; a[o + 4] = c[1] * k; a[o + 5] = c[2] * k;
      a[o + 6] = extra.u(.055, .110); a[o + 7] = extra.u(0, TAU); a[o + 8] = 0; a[o + 9] = 0;
    });
  }
  {
    const n = Math.round(5000 * q);
    const pal = new Palette([[2.20, 1.80, 1.14], [2.60, 2.30, 1.62], [2.40, 1.50, 2.10]], [.43, .32, .25]);
    b.addBlock(n, (a, o) => {
      pal.pick(extra, c);
      const k = extra.u(.45, 1.20) * extra.u(.85, 1.15);
      a[o] = extra.u(-45, 45); a[o + 1] = extra.u(-45, 45); a[o + 2] = extra.u(-7, 33);
      a[o + 3] = c[0] * k; a[o + 4] = c[1] * k; a[o + 5] = c[2] * k;
      a[o + 6] = extra.u(.090, .216); a[o + 7] = extra.u(0, TAU); a[o + 8] = 4; a[o + 9] = 0;
    });
  }
  {
    const n = Math.round(1040 * q);
    const pal = new Palette([[2.80, 2.35, 1.45], [3.05, 2.75, 2.05], [2.95, 1.90, 2.55]], [.42, .32, .26]);
    b.addBlock(n, (a, o) => {
      pal.pick(extra, c);
      const k = extra.u(.62, 1.28) * extra.u(.85, 1.15);
      a[o] = extra.u(-18, 18); a[o + 1] = extra.u(-18, 18); a[o + 2] = extra.u(-4, 27);
      a[o + 3] = c[0] * k; a[o + 4] = c[1] * k; a[o + 5] = c[2] * k;
      a[o + 6] = extra.u(.1125, .275); a[o + 7] = extra.u(0, TAU); a[o + 8] = 5; a[o + 9] = extra.u(.45, 1.15);
    });
  }
  await tick('高空过渡');
  {
    const n = Math.round(5000 * q);
    const pal = new Palette([[2.80, 2.20, 1.28], [2.85, 2.45, 1.65], [2.65, 1.50, 2.20]], [.45, .30, .25]);
    b.addBlock(n, (a, o) => {
      const r = Math.sqrt(extra.u(49, 484));
      const ang = extra.u(0, TAU);
      const z = extra.exp(1.0) + .08;
      const edge = clamp((r - 10.0) / 13.0, 0, 1);
      const fade = (1.0 - edge * edge * (3.0 - 2.0 * edge)) * Math.exp(-z * .13);
      pal.pick(extra, c);
      const k = fade * extra.u(.30, .72) * extra.u(.85, 1.15);
      a[o] = r * Math.cos(ang); a[o + 1] = r * Math.sin(ang); a[o + 2] = z;
      a[o + 3] = c[0] * k; a[o + 4] = c[1] * k; a[o + 5] = c[2] * k;
      a[o + 6] = extra.u(.085, .205); a[o + 7] = extra.u(0, TAU); a[o + 8] = 14; a[o + 9] = extra.u(.20, .65);
    });
  }

  /* 14. 祝福字样 ---------------------------------------------------- */
  await tick('节日字样');
  const greeting = await buildGreeting(rng, q, window.__dpiScale || 1);

  /* 15. 地面外缘淡出 + 色带 --------------------------------------- */
  await tick('地面收边');
  let data = b.finish();
  const nAll = data.length / 10;
  for (let i = 0; i < nAll; i++) {
    const o = i * 10;
    const kind = Math.round(data[o + 8]);
    const z = data[o + 2];
    const ground = (kind === 0) || (kind === 13) || (((kind === 7) || (kind === 10)) && (z < .25));
    if (ground) {
      const x = data[o], y = data[o + 1];
      const radius = Math.hypot(x, y);
      const edge = clamp((radius - 10.5) / 6.5, 0, 1);
      const fade = 1.0 - edge * edge * (3.0 - 2.0 * edge);
      data[o + 3] *= fade; data[o + 4] *= fade; data[o + 5] *= fade;
      const spread = .10 * Math.max(radius - 10.0, 0) * Math.max(radius - 10.0, 0);
      const k = 1.0 + spread / Math.max(radius, 1e-4);
      data[o] = x * k; data[o + 1] = y * k;
    }
  }
  for (let i = 0; i < nAll; i++) {
    const o = i * 10;
    const kind = Math.round(data[o + 8]);
    if (kind === 0 || kind === 4 || kind === 5 || kind === 7 || kind === 12 || kind === 13 || kind === 14) {
      const radius = Math.hypot(data[o], data[o + 1]);
      const band = Math.floor(radius / 2.2) % 3;
      let tr, tg, tb;
      if (band === 0) { tr = 0.52; tg = 0.88; tb = 1.12; }
      else if (band === 1) { tr = 0.52; tg = 1.10; tb = 0.86; }
      else { tr = 1.06; tg = 0.94; tb = 0.74; }
      tr = tr * 0.60 + 1.00 * 0.40;
      tg = tg * 0.60 + 0.985 * 0.40;
      tb = tb * 0.60 + 0.94 * 0.40;
      const lum = Math.max(data[o + 3], Math.max(data[o + 4], data[o + 5]));
      data[o + 3] = tr * lum * 0.70;
      data[o + 4] = tg * lum * 0.70;
      data[o + 5] = tb * lum * 0.70;
    }
  }

  /* 16. 拼上字样 */
  if (greeting) {
    const merged = new Float32Array(data.length + greeting.length);
    merged.set(data, 0); merged.set(greeting, data.length);
    data = merged;
  }
  await tick('完成');
  return data;
}

/* 丝带的柔光、灯珠和开场星尖沿同一条七圈螺线前进。 */
function helixPath(t) {
  const level = .015 + .965 * t;
  return [TREE_R * Math.pow(1 - level, TAPER) + .06, TAU * 7 * t + .90, .55 + 8.95 * level];
}
function buildSilkRibbon(samples) {
  samples = samples || 1800;
  const verts = new Float32Array(samples * 2 * 8 * 2);
  const idx = [];
  for (let track = 0; track < 2; track++) {
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -1 : 1;
      for (let i = 0; i < samples; i++) {
        const t = i / (samples - 1);
        const [r, a, z] = helixPath(t);
        const w = (track ? .048 : .22) * Math.sqrt(1.06 - t);
        const rr = r - sign * w * .52;
        const col = track ? [1.2, 1.65, 2.0] : [.38, .72, 1.15];
        const o = (track * samples * 2 + i * 2 + side) * 8;
        verts[o] = rr * Math.cos(a);
        verts[o + 1] = rr * Math.sin(a);
        verts[o + 2] = z + sign * w;
        verts[o + 3] = col[0]; verts[o + 4] = col[1]; verts[o + 5] = col[2];
        verts[o + 6] = sign;
        verts[o + 7] = t;
      }
    }
    const base = track * samples * 2;
    for (let i = 0; i < samples - 1; i++) {
      const k = base + i * 2;
      idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
    }
  }
  return { verts, indices: new Uint16Array(idx) };
}

/* 雪橇队的局部坐标，朝 +X 飞行。只采样一次，运动在顶点着色器中计算。
   沿用十浮点格式，z 为车/鹿编号，kind 为部件，speed 为关节或缰绳参数。 */
function buildSleigh() {
  const rng = new RNG(1225), data = [];
  // 远处雪橇用低饱和的银杏色和灰玫瑰色，把最亮的暖金留给树上的流光。
  const gold = [1.23,1.10,.93], ivory = [1.33,1.35,1.40], frost = [.75,.94,1.13];
  const red = [.89,.35,.33], fur = [.76,.67,.56], pine = [.32,.59,.59];
  let actor = 0;
  function point(x,y,col,gain,size=3.7,part=0,param=0) {
    gain *= rng.u(.45,1.55);
    data.push(x,y,actor, col[0]*gain,col[1]*gain,col[2]*gain,
              size*rng.u(.84,1.16),rng.r()*TAU,part,param);
  }
  function oval(x,y,rx,ry,col,gain=1,angle=0) {
    const c=Math.cos(angle), s=Math.sin(angle);
    const n=Math.ceil(Math.PI*rx*ry*.39);
    for(let i=0;i<n;i++){
      const a=rng.r()*TAU, r=Math.sqrt(rng.r());
      const u=rx*r*Math.cos(a), v=ry*r*Math.sin(a);
      point(x+c*u-s*v,y+s*u+c*v,col,gain*(.84+.4*r));
    }
  }
  // 沿折线按弧长撒点，线端可逐渐收细。
  function stroke(col,gain,width,coords,endWidth=width) {
    for(let k=2;k<coords.length;k+=2) {
      const x=coords[k-2], y=coords[k-1], dx=coords[k]-x, dy=coords[k+1]-y;
      const len=Math.hypot(dx,dy);
      const n=Math.ceil(len*(.96+.21*width));
      for(let i=0;i<n;i++){
        const f=(i+rng.r())/n, w=width+(endWidth-width)*(k-2+2*f)/(coords.length-2);
        const d=rng.nrm(0,w*.31)/len;
        point(x+dx*f-dy*d,y+dy*f+dx*d,col,gain,3.25);
      }
    }
  }
  function jewel(x,y,col,size) {
    point(x,y,col,2.2,size,6);
  }
  // 细金滑轨和卷起的橇头。
  stroke(gold,1.4,1.6,[-81,-38, 48,-38, 67,-35, 79,-29, 85,-20, 84,-12, 78,-9, 73,-13, 76,-18]);
  for (const x of [-49,23]) stroke(gold,.9,2,[x,-26,x+9,-37]);
  // 后座的礼物袋和礼盒
  oval(-45,16,25,28,fur,.98,-.42);
  stroke(gold,1.1,5,[-55,38,-66,51,-50,48,-47,52,-52,38]);
  stroke(red,1.4,2,[-60,38,-51,35]);
  stroke(pine,1,17,[-27,15,-27,40]);
  stroke(ivory,.8,1.5,[-27,17,-27,43]);
  stroke(gold,.85,1.5,[-38,36,-18,36]);
  // 红衣、尖帽、白绒边和飘落的帽球。
  oval(6,21,23,26,red,1.2,.18);
  oval(11,52,15,14,[.91,.68,.56],1);
  stroke(red,1.55,26,[12,64,5,72,-8,75,-22,65,-26,57],2);
  stroke(ivory,1.5,4,[-6,58,3,63,15,64,25,60]);
  oval(-26,56,5,5,ivory,1.6);
  oval(27,52,4,3,[1.04,.55,.43],1.1);
  oval(15,40,12,14,ivory,1.36,.25);
  stroke(ivory,1.4,8,[21,45,29,37,25,30,15,27],1);
  stroke(red,1.35,11,[10,22,26,15,44,26]);
  stroke(frost,1.5,4,[38,19,44,28]);
  oval(48,27,5,5,gold,1.3);
  // 酒红橇身和镶金边
  for(let i=0;i<1600;i++){
    const x=rng.u(-76,65), t=(x+76)/141;
    const low=-27+41*Math.pow(2*t-1,4);
    const high=4+25*Math.exp(-t*7)+10*t*t*t*t;
    point(x,rng.u(low,high),red,.86);
  }
  stroke(gold,1.35,2.1,[-76,28,-62,14,-43,7,-17,4,32,5,52,9,66,16]);
  stroke(gold,1.15,2.1,[-76,27,-68,0,-54,-17,-33,-25,25,-25,43,-19,56,-9,66,16]);
  stroke(ivory,.8,1,[-23,-6,-7,-17,9,-6,24,-17,40,-6]);
  jewel(67,16,gold,16); jewel(-77,28,frost,11); jewel(-7,-17,gold,12);
  // 三只驯鹿。每条腿的纵向坐标交给关节插值，近侧和远侧错开步幅。
  for(actor=1;actor<=3;actor++){
    oval(-3,1,30,12,fur,1.12);
    oval(-23,0,12,12,fur);
    oval(19,2,12,14,fur,1.12);
    stroke(ivory,.77,6,[-29,3,-39,9,-43,14],.6);
    stroke(ivory,.66,1.5,[-28,10,-14,13,14,12,23,21,30,35]);
    stroke(fur,1.2,15,[18,4,27,19,35,32],8);
    stroke(ivory,.88,4,[28,6,35,16,38,26],1);
    oval(38,33,11,8,fur,1.35);
    stroke(ivory,.86,6,[40,33,50,29,55,30],3);
    oval(52,30,5,3,fur,1.22);
    stroke(gold,1.15,4,[33,35,20,41],.3);
    // 鹿角主枝与分叉
    stroke(ivory,1.05,2.3,[36,38,30,47,18,52,12,59,10,68],.5);
    stroke(gold,.98,1.55,[29,47,26,56,28,64],.45);
    stroke(gold,1.05,1.65,[20,51,17,62,19,68],.35);
    stroke(ivory,.94,1.4,[33,42,37,49,37,56],.5);
    stroke(ivory,.9,1.4,[16,54,7,56,1,63],.35);
    stroke(gold,1.1,2,[32,43,23,45,8,45,2,50],.5);
    stroke(red,1.5,3,[21,20,35,13]);
    jewel(34,12,gold,12);
    jewel(56,30,actor===3 ? [1.65,.38,.30] : ivory,actor===3 ? 14 : 6);
    jewel(10,68,frost,7);
    jewel(-21,11,ivory,8);
    for(let leg=1;leg<=4;leg++){
      for(let i=0;i<96;i++){
        const f=i/95;
        point(f,rng.nrm(0,2.4-2*f),f>.93 ? ivory : gold,leg%2 ? .89 : .48,3.1,leg);
      }
    }
    for(let i=0;i<154;i++) point(0,0,gold,.55,2.45,5,i/153);
  }
  // 从滑轨飘散的余光。每粒星尘循自己的周期运动。
  actor=0;
  for(let i=0;i<940;i++) point(rng.nrm(0,1),rng.nrm(0,1),
    rng.r()<.62?gold:frost,rng.u(.38,1.5),rng.u(2.7,7.1),7,rng.r());
  return new Float32Array(data);
}

/* ---------- 礼物盒（kind 17） / 铃铛（kind 18）——默认不生成，按需生成 ---------- */
const GIFT_PALETTE = [
  [[0.62, 0.20, 0.26], [0.80, 0.30, 0.36]],
  [[0.78, 0.52, 0.20], [0.95, 0.66, 0.28]],
  [[0.24, 0.42, 0.46], [0.34, 0.56, 0.58]],
  [[0.66, 0.58, 0.46], [0.84, 0.74, 0.58]],
  [[0.40, 0.30, 0.50], [0.54, 0.40, 0.62]],
  [[0.30, 0.44, 0.34], [0.44, 0.60, 0.44]]
];

function concatBlocks(blocks) {
  let total = 0;
  for (const b of blocks) total += b.length;
  const out = new Float32Array(total);
  let o = 0;
  for (const b of blocks) { out.set(b, o); o += b.length; }
  return out;
}

function buildGiftCluster(rng, q) {
  const gold = [0.95, 0.72, 0.28];
  const blocks = [];
  const count = 24;
  const E = 5.0;
  const KK = Math.pow(2, 1 / E);
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * TAU + rng.u(-0.14, 0.14);
    const rad = rng.u(5.2, 7.6);
    const cx = Math.cos(ang) * rad, cy = Math.sin(ang) * rad;
    const half = rng.u(0.16, 0.40);
    const yaw = rng.u(0, TAU);
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    const pair = GIFT_PALETTE[rng.int(GIFT_PALETTE.length)];
    const bs = rng.u(.85, 1.10), ls = rng.u(.85, 1.10);
    const base = [pair[0][0] * bs, pair[0][1] * bs, pair[0][2] * bs];
    const lid = [pair[1][0] * ls, pair[1][1] * ls, pair[1][2] * ls];

    const n = Math.round(34000 * q * Math.pow(Math.max(0.35, half / 0.62), 2));
    const bowM = 1500;
    const arr = new Float32Array((n + bowM * 2) * 10);

    for (let j = 0; j < n; j++) {
      let dx = rng.nrm(0, 1), dy = rng.nrm(0, 1), dz = rng.nrm(0, 1);
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;
      const k = Math.pow(Math.pow(Math.abs(dx), E) + Math.pow(Math.abs(dy), E) + Math.pow(Math.abs(dz), E), 1 / E);
      const u = dx / k * half * KK;
      const v = dy / k * half * KK;
      const w = dz / k * half * KK;
      const bw = half * 0.24;
      const goldMask = Math.abs(u) < bw || Math.abs(w) < bw;
      let cr, cg, cb;
      if (goldMask) { cr = gold[0]; cg = gold[1]; cb = gold[2]; }
      else if (v > half * 0.55) { cr = lid[0]; cg = lid[1]; cb = lid[2]; }
      else { cr = base[0]; cg = base[1]; cb = base[2]; }
      const jit = rng.u(.80, 1.15);
      const x = u, y = -w, z = v;
      const o = j * 10;
      arr[o] = x * ca - y * sa + cx;
      arr[o + 1] = x * sa + y * ca + cy;
      arr[o + 2] = z + half;
      arr[o + 3] = cr * jit; arr[o + 4] = cg * jit; arr[o + 5] = cb * jit;
      arr[o + 6] = 0.092 * rng.u(.90, 1.10);
      arr[o + 7] = rng.u(0, TAU); arr[o + 8] = 17; arr[o + 9] = 0;
    }

    const tube = half * 0.070;
    let oi = n;
    const rx = half * 0.46, rz = half * 0.62;
    for (const sign of [-1.0, 1.0]) {
      for (let j = 0; j < bowM; j++) {
        const a = Math.PI * rng.r(), b = TAU * rng.r();
        const bu = sign * (half * 0.10 + Math.cos(a) * rx) + Math.cos(b) * tube;
        const bv = half * 0.92 + Math.sin(a) * rz + Math.sin(b) * tube;
        const bwv = Math.cos(a) * rx * 0.22 + Math.sin(b) * tube;
        const x = bu, y = -bwv, z = bv;
        const o = oi * 10; oi++;
        arr[o] = x * ca - y * sa + cx;
        arr[o + 1] = x * sa + y * ca + cy;
        arr[o + 2] = z + half;
        arr[o + 3] = gold[0] * 1.05; arr[o + 4] = gold[1] * 1.05; arr[o + 5] = gold[2] * 1.05;
        arr[o + 6] = 0.050;
        arr[o + 7] = rng.u(0, TAU); arr[o + 8] = 17; arr[o + 9] = 0;
      }
    }
    blocks.push(arr);
  }
  return concatBlocks(blocks);
}

const BELL_PROFILE = [
  [0.00, 0.00], [0.30, 0.015], [0.41, 0.055], [0.44, 0.115],
  [0.44, 0.19], [0.40, 0.30], [0.33, 0.44], [0.29, 0.56],
  [0.275, 0.66], [0.26, 0.74], [0.20, 0.82], [0.13, 0.89],
  [0.09, 0.94], [0.055, 0.99], [0.03, 1.03]
];

function makeBellPoints(rng, h) {
  const brass = [0.95, 0.68, 0.26];
  const hi = [1.35, 1.00, 0.44];
  const lo = [0.52, 0.34, 0.12];
  const out = [];
  const push = (x, y, z, r, g, b, s) => out.push([x, y, z, r, g, b, s]);
  const prof = BELL_PROFILE.map(([r, z]) => [r * h, z * h]);
  const seg = 56;
  for (let i = 0; i < prof.length - 1; i++) {
    const [r0, z0] = prof[i], [r1, z1] = prof[i + 1];
    for (let j = 0; j < seg; j++) {
      const a0 = TAU * j / seg;
      for (let n = 0; n < 12; n++) {
        const tt = rng.r();
        const aa = a0 + (TAU / seg) * rng.r();
        const rr = r0 + (r1 - r0) * tt;
        const zz = z0 + (z1 - z0) * tt;
        let shade = 0.72 + 0.55 * Math.pow(Math.min(Math.max(zz / h, 0), 1), 0.8);
        if (zz < 0.09 * h) shade *= 1.35;
        const band = (zz > 0.50 * h) && (zz < 0.64 * h);
        let cr = (band ? lo[0] : brass[0]) * shade;
        let cg = (band ? lo[1] : brass[1]) * shade;
        let cb = (band ? lo[2] : brass[2]) * shade;
        if (zz < 0.055 * h) { cr = hi[0] * 0.95; cg = hi[1] * 0.95; cb = hi[2] * 0.95; }
        push(Math.cos(aa) * rr, Math.sin(aa) * rr, zz, cr, cg, cb, 0.050);
      }
    }
  }
  const capR = prof[prof.length - 1][0], capZ = prof[prof.length - 1][1];
  for (let m = 0; m < 420; m++) {
    let dx = rng.nrm(0, 1), dy = rng.nrm(0, 1), dz = rng.nrm(0, 1);
    const dl = Math.hypot(dx, dy, dz) || 1;
    const rr = capR * 1.2 / dl;
    push(dx * rr, dy * rr, dz * rr + capZ, hi[0] * 0.95, hi[1] * 0.95, hi[2] * 0.95, 0.045);
  }
  for (let m = 0; m < 800; m++) {
    let dx = rng.nrm(0, 1), dy = rng.nrm(0, 1), dz = rng.nrm(0, 1);
    const dl = Math.hypot(dx, dy, dz) || 1;
    const rr = 0.085 * h / dl;
    push(dx * rr, dy * rr, dz * rr - 0.02 * h, hi[0], hi[1], hi[2], 0.048);
  }
  const R = 0.085 * h, tb = 0.022 * h;
  for (let m = 0; m < 360; m++) {
    const a = rng.u(0, TAU), b = rng.u(0, TAU);
    push((R + tb * Math.cos(b)) * Math.cos(a),
         (R + tb * Math.cos(b)) * Math.sin(a),
         capZ + tb * Math.sin(b) + 0.03 * h,
         hi[0] * 1.05, hi[1] * 1.05, hi[2] * 1.05, 0.042);
  }
  for (let m = 0; m < 120; m++) {
    const zz = (capZ + 0.06 * h) + ((capZ + 0.60 * h) - (capZ + 0.06 * h)) * (m / 119);
    const jit = rng.u(0.8, 1.15);
    push(rng.nrm(0, 0.012), rng.nrm(0, 0.012), zz,
         0.58 * jit, 0.42 * jit, 0.24 * jit, 0.034);
  }
  return out;
}

function rotatePoints(pts, axis, ang) {
  const kl = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  const kx = axis[0] / kl, ky = axis[1] / kl, kz = axis[2] / kl;
  const c = Math.cos(ang), s = Math.sin(ang);
  for (const p of pts) {
    const x = p[0], y = p[1], z = p[2];
    const dot = x * kx + y * ky + z * kz;
    p[0] = x * c + (ky * z - kz * y) * s + kx * dot * (1 - c);
    p[1] = y * c + (kz * x - kx * z) * s + ky * dot * (1 - c);
    p[2] = z * c + (kx * y - ky * x) * s + kz * dot * (1 - c);
  }
}

function buildBells(rng, q, size) {
  size = size || 0.24;
  const count = 9;
  const placed = [];
  const bands = [];
  for (let i = 0; i < count; i++) bands.push(i);
  for (let i = bands.length - 1; i > 0; i--) {
    const j = (rng.r() * (i + 1)) | 0;
    const t = bands[i]; bands[i] = bands[j]; bands[j] = t;
  }
  let tries = 0;
  while (placed.length < count && tries < 4000) {
    tries++;
    const band = bands[Math.min(placed.length, count - 1)];
    const ang = rng.u(0, TAU);
    const z = 1.15 + (band + rng.u(0.15, 0.85)) * (6.45 / count);
    const outer = rng.r() < 0.45;
    const low = z < 4.2;
    const fill = (outer || low) ? rng.u(1.02, 1.16) : rng.u(0.55, 0.86);
    const rad = 4.90 * (1.0 - z / 9.35) * fill;
    const pos = [Math.cos(ang) * rad, Math.sin(ang) * rad, z];
    let ok = true;
    for (const q2 of placed) {
      if (Math.hypot(pos[0] - q2[0], pos[1] - q2[1], pos[2] - q2[2]) < 1.45) { ok = false; break; }
    }
    if (ok) placed.push(pos);
  }

  const blocks = [];
  for (const pos of placed) {
    const sc = rng.u(0.72, 1.08);
    const h = size * sc;
    const pts = makeBellPoints(rng, h);
    const radial = [pos[0], pos[1], 0];
    const rl = Math.max(Math.hypot(radial[0], radial[1]), 1e-6);
    radial[0] /= rl; radial[1] /= rl;
    const axis = [-radial[1], radial[0], 0];
    let lean = rng.u(0.18, 0.32);
    // 让铃铛朝树干方向倾斜
    const probe = [0, 0, 1];
    const kx = axis[0], ky = axis[1], kz = axis[2];
    const c = Math.cos(lean), s = Math.sin(lean);
    const px = probe[0] * c + (ky * probe[2] - kz * probe[1]) * s + kx * 0 * (1 - c);
    const py = probe[1] * c + (kz * probe[0] - kx * probe[2]) * s + ky * 0 * (1 - c);
    if (px * radial[0] + py * radial[1] > 0.0) lean = -lean;
    rotatePoints(pts, axis, lean);

    const arr = new Float32Array(pts.length * 10);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const o = i * 10;
      arr[o] = p[0] + pos[0];
      arr[o + 1] = p[1] + pos[1];
      arr[o + 2] = p[2] + pos[2];
      arr[o + 3] = p[3]; arr[o + 4] = p[4]; arr[o + 5] = p[5];
      arr[o + 6] = p[6] * sc;
      arr[o + 7] = rng.u(0, TAU);
      arr[o + 8] = 18;
      arr[o + 9] = 0;
    }
    blocks.push(arr);
  }
  return concatBlocks(blocks);
}

/** 礼物盒 + 铃铛，独立缓冲；默认不生成，用户开启时才调用 */
function buildExtras(q, withGifts, withBells) {
  const parts = [];
  if (withGifts) parts.push(buildGiftCluster(new RNG(37), q));
  if (withBells) parts.push(buildBells(new RNG(53), q));
  return concatBlocks(parts);
}

/* ---------- 极光圆柱 ---------- */
function buildAuroraCylinder(segments, rows, radius, zBase, height) {
  segments = segments || 360; rows = rows || 10;
  radius = radius || 72; zBase = typeof zBase === 'number' ? zBase : 7.6;
  height = typeof height === 'number' ? height : 26.0;
  const cols = segments + 1;
  const verts = new Float32Array(cols * (rows + 1) * 5);
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let i = 0; i < cols; i++) {
      const u = i / segments;
      const a = u * TAU;
      const k = (r * cols + i) * 5;
      verts[k] = Math.cos(a) * radius;
      verts[k + 1] = Math.sin(a) * radius;
      verts[k + 2] = zBase + v * height;
      verts[k + 3] = u;
      verts[k + 4] = v;
    }
  }
  const idx = [];
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < segments; i++) {
      const a0 = r * cols + i, a1 = r * cols + i + 1;
      const b0 = (r + 1) * cols + i, b1 = (r + 1) * cols + i + 1;
      idx.push(a0, a1, b0, b0, a1, b1);
    }
  }
  return { verts, indices: new Uint16Array(idx) };
}
