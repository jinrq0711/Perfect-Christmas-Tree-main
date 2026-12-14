/* =========================================================================
   app.js — WebGL2 渲染循环 / 交互 / 自适应画质
   ========================================================================= */
'use strict';

(function () {
  const TAU = Math.PI * 2;
  const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  const isMobile = /Android|iPhone|iPod|iPad|Windows Phone|Mobile/i.test(navigator.userAgent)
    || (isTouch && Math.min(screen.width, screen.height) <= 820);

  const CAM_YAW = -Math.PI / 2, CAM_PITCH = -0.08, CAM_DIST = 17.0;
  const AUTO_ORBIT = .065;
  const INTRO_SECONDS = 8.8;
  const CRYSTAL_TIME = INTRO_SECONDS * .17; // 六瓣长齐，金光尚未释放
  const snowHeart = document.getElementById('snow-heart');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DEFAULT_EXPOSURE = 0.90, DEFAULT_BLOOM = 0.44, BLOOM_THRESHOLD = 0.57;
  const FOV = 47;

  const canvas = document.getElementById('gl');
  const score = document.getElementById('score');
  const codeButton = document.getElementById('btn-code');
  const santaButton = document.getElementById('btn-santa');
  const loading = document.getElementById('loading');
  const loadingText = document.getElementById('loading-text');
  const loadingBar = document.getElementById('loading-bar');
  const toastEl = document.getElementById('toast');

  const gl = canvas.getContext('webgl2', {
    alpha: false, antialias: false, depth: false, stencil: false,
    premultipliedAlpha: false, powerPreference: 'high-performance',
    preserveDrawingBuffer: false
  });
  if (!gl) {
    document.getElementById('nogl').style.display = 'flex';
    loading.style.display = 'none';
    document.getElementById('bar').style.display = 'none';
    document.getElementById('hint').style.display = 'none';
    return;
  }

  /* ================= 基础 GL 工具 ================= */
  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error('shader compile error:\n' + gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => (i + 1) + ': ' + l).join('\n'));
      throw new Error(gl.getShaderInfoLog(s));
    }
    return s;
  }
  function program(vsSrc, fsSrc) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc));
    gl.bindAttribLocation(p, 0, 'a_pos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(p));
      throw new Error(gl.getProgramInfoLog(p));
    }
    p._u = new Map();
    return p;
  }
  function U(p, name) {
    if (p._u.has(name)) return p._u.get(name);
    const l = gl.getUniformLocation(p, name);
    p._u.set(name, l);
    return l;
  }
  const u1f = (p, n, v) => { const l = U(p, n); if (l) gl.uniform1f(l, v); };
  const u2f = (p, n, a, b) => { const l = U(p, n); if (l) gl.uniform2f(l, a, b); };
  const u3f = (p, n, a, b, c) => { const l = U(p, n); if (l) gl.uniform3f(l, a, b, c); };
  const u4f = (p, n, a, b, c, d) => { const l = U(p, n); if (l) gl.uniform4f(l, a, b, c, d); };
  const u1i = (p, n, v) => { const l = U(p, n); if (l) gl.uniform1i(l, v); };
  const uM4 = (p, n, m) => { const l = U(p, n); if (l) gl.uniformMatrix4fv(l, false, m); };

  function mul4(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    }
    return o;
  }

  function buildCamera(aspect, distance, yaw, pitch, targetZ, roll) {
    const tz = targetZ;
    const ex = distance * Math.cos(pitch) * Math.cos(yaw);
    const ey = distance * Math.cos(pitch) * Math.sin(yaw);
    const ez = tz + distance * Math.sin(pitch);
    let fx = -ex, fy = -ey, fz = tz - ez;
    const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
    let rx = fy, ry = -fx, rz = 0;
    const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
    let ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx;
    if (roll) {
      const cr = Math.cos(roll), sr = Math.sin(roll);
      const nrx = rx * cr + ux * sr, nry = ry * cr + uy * sr, nrz = rz * cr + uz * sr;
      const nux = ux * cr - rx * sr, nuy = uy * cr - ry * sr, nuz = uz * cr - rz * sr;
      rx = nrx; ry = nry; rz = nrz; ux = nux; uy = nuy; uz = nuz;
    }
    const view = new Float32Array(16);
    view[0] = rx; view[1] = ux; view[2] = -fx; view[3] = 0;
    view[4] = ry; view[5] = uy; view[6] = -fy; view[7] = 0;
    view[8] = rz; view[9] = uz; view[10] = -fz; view[11] = 0;
    view[12] = -(rx * ex + ry * ey + rz * ez);
    view[13] = -(ux * ex + uy * ey + uz * ez);
    view[14] = (fx * ex + fy * ey + fz * ez);
    view[15] = 1;
    const near = 0.1, far = 180;
    const s = 1 / Math.tan(FOV * Math.PI / 360);
    const P = new Float32Array(16);
    P[0] = s / aspect; P[5] = s;
    P[10] = (far + near) / (near - far);
    P[11] = -1;
    P[14] = 2 * near * far / (near - far);
    return {
      mvp: mul4(P, view),
      eye: [ex, ey, ez], right: [rx, ry, rz], up: [ux, uy, uz], fwd: [fx, fy, fz],
      tanHalf: Math.tan(FOV * Math.PI / 360)
    };
  }

  /* ================= 渲染目标 ================= */
  const extCBF = gl.getExtension('EXT_color_buffer_float');
  const extCBHF = gl.getExtension('EXT_color_buffer_half_float');
  let useHDR = !!(extCBF || extCBHF);
  const maxPoint = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] || 64;

  function makeTex(w, h) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    const internal = useHDR ? gl.RGBA16F : gl.RGBA8;
    const type = useHDR ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function makeFB(tex) {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return ok ? f : null;
  }

  const RT = { w: 0, h: 0, scene: null, sceneFB: null, a: null, af: null, b: null, bf: null, bw: 0, bh: 0 };

  function buildTargets(w, h) {
    [RT.sceneFB, RT.af, RT.bf].forEach(f => f && gl.deleteFramebuffer(f));
    [RT.scene, RT.a, RT.b].forEach(t => t && gl.deleteTexture(t));
    RT.w = w; RT.h = h;
    RT.scene = makeTex(w, h);
    RT.sceneFB = makeFB(RT.scene);
    if (!RT.sceneFB && useHDR) {
      useHDR = false;
      RT.scene = makeTex(w, h);
      RT.sceneFB = makeFB(RT.scene);
    }
    RT.bw = Math.max(1, w >> 2); RT.bh = Math.max(1, h >> 2);
    RT.a = makeTex(RT.bw, RT.bh); RT.af = makeFB(RT.a);
    RT.b = makeTex(RT.bw, RT.bh); RT.bf = makeFB(RT.b);
    if (!RT.af || !RT.bf) { RT.af = RT.bf = null; RT.a = RT.b = RT.scene; }
  }

  /* ================= 程序与缓冲 ================= */
  const P = {};
  let quadVAO, particleVAO, ribbonVAO, cylVAO, starVAO, fwVAO, fwBuf, particleBuf, meteorVAO, meteorBuf;
  let sceneData = null, particleCount = 0;
  let panoTex, panoFB;
  const PANO_W = isMobile ? 1024 : 1536, PANO_H = isMobile ? 256 : 384;

  function initGL() {
    P.sky = program(VS_QUAD, FS_SKY);
    P.pano = program(VS_QUAD, FS_PANO);
    P.cyl = program(VS_CYL, FS_CYL);
    P.aurora = program(VS_QUAD, FS_AURORA);
    P.particle = program(VS_PARTICLE, FS_PARTICLE);
    P.frost = program(VS_FROST, FS_FROST);
    P.plus = program(VS_PLUS, FS_FROST);
    P.sleigh = program(VS_SLEIGH, FS_SLEIGH);
    P.star = program(VS_STAR, FS_STAR);
    P.ribbon = program(VS_RIBBON, FS_RIBBON);
    P.extract = program(VS_QUAD, FS_EXTRACT);
    P.blur = program(VS_QUAD, FS_BLUR);
    P.comp = program(VS_QUAD, FS_COMPOSITE);
    P.fw = program(VS_FIREWORK, FS_FIREWORK);
    P.duet = program(VS_DUET, FS_DUET);

    quadVAO = gl.createVertexArray();
    gl.bindVertexArray(quadVAO);
    const qb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    P._quadPos = gl.getAttribLocation(P.sky, 'a_pos');
    gl.enableVertexAttribArray(P._quadPos);
    gl.vertexAttribPointer(P._quadPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    starVAO = gl.createVertexArray();
    gl.bindVertexArray(starVAO);
    const sb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, sb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const sl = gl.getAttribLocation(P.star, 'a_corner');
    gl.enableVertexAttribArray(sl);
    gl.vertexAttribPointer(sl, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    fwBuf = gl.createBuffer();
    fwVAO = gl.createVertexArray();
    gl.bindVertexArray(fwVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, fwBuf);
    gl.bufferData(gl.ARRAY_BUFFER, fireworks.max * 7 * 4, gl.DYNAMIC_DRAW);
    const fL = [
      [gl.getAttribLocation(P.fw, 'a_pos'), 3, 28],
      [gl.getAttribLocation(P.fw, 'a_color'), 3, 28],
      [gl.getAttribLocation(P.fw, 'a_size'), 1, 28]
    ];
    let off = 0;
    for (const [l, n, stride] of fL) {
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, n, gl.FLOAT, false, stride, off);
      off += n * 4;
    }
    gl.bindVertexArray(null);

    // 流星（世界空间，用烟花那套点精灵程序）
    meteorBuf = gl.createBuffer();
    meteorVAO = gl.createVertexArray();
    gl.bindVertexArray(meteorVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, meteorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, (2600 + 8) * 7 * 4, gl.DYNAMIC_DRAW);
    const mL = [
      [gl.getAttribLocation(P.fw, 'a_pos'), 3, 28],
      [gl.getAttribLocation(P.fw, 'a_color'), 3, 28],
      [gl.getAttribLocation(P.fw, 'a_size'), 1, 28]
    ];
    let mOff = 0;
    for (const [l, n, stride] of mL) {
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, n, gl.FLOAT, false, stride, mOff);
      mOff += n * 4;
    }
    gl.bindVertexArray(null);

    panoTex = makeTex(PANO_W, PANO_H);
    // 水平方向循环，极光漂移时才不会在接缝处断开
    gl.bindTexture(gl.TEXTURE_2D, panoTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    if (!panoTex) { }
    panoFB = makeFB(panoTex);
  }

  function makeParticleVAO(buf, data, shader = P.particle) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const spec = [
      ['a_pos', 3], ['a_color', 3], ['a_size', 1], ['a_phase', 1], ['a_kind', 1], ['a_speed', 1]
    ];
    let off = 0;
    for (const [name, n] of spec) {
      const l = gl.getAttribLocation(shader, name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, n, gl.FLOAT, false, 40, off);
      off += n * 4;
    }
    gl.bindVertexArray(null);
    return vao;
  }

  function buildParticleVAO() {
    if (particleVAO) gl.deleteVertexArray(particleVAO);
    if (particleBuf) gl.deleteBuffer(particleBuf);
    particleBuf = gl.createBuffer();
    particleVAO = makeParticleVAO(particleBuf, sceneData);
  }

  function buildRibbon() {
    const { verts, indices } = buildSilkRibbon(1800);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    const spec = [['a_pos', 3], ['a_color', 3], ['a_edge', 1], ['a_progress', 1]];
    let off = 0;
    for (const [name, n] of spec) {
      const l = gl.getAttribLocation(P.ribbon, name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, n, gl.FLOAT, false, 32, off);
      off += n * 4;
    }
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: indices.length };
  }

  function buildCylinder() {
    const { verts, indices } = buildAuroraCylinder(240, 8);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    const lp = gl.getAttribLocation(P.cyl, 'a_pos');
    const lu = gl.getAttribLocation(P.cyl, 'a_uv');
    gl.enableVertexAttribArray(lp);
    gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(lu);
    gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 20, 12);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: indices.length };
  }

  let ribbonObj = null, cylObj = null;

  /* ================= 烟花（CPU 模拟，移植自原版） ================= */
  const FW_MAX = 30000;
  // 只有点天空和 F 键单发抽取彩蛋，齐射固定为普通烟花。
  const DUET_CHANCE = .25;
  const DUET_PALETTES = [
    [[1.45, 1.05, .58], [1.54, .24, .43]], // 香槟金、玫瑰红
    [[.30, .88, 1.70], [.91, .48, 1.74]],  // 冰蓝、薰衣草紫
    [[.91, .48, 1.74], [1.45, 1.05, .58]], // 浅紫、香槟金
    [[1.54, .24, .43], [1.45, .72, .24]]   // 绯红、暖金
  ];
  class Fireworks {
    constructor(rng) {
      this.rng = rng;
      this.pos = new Float32Array(FW_MAX * 3);
      this.vel = new Float32Array(FW_MAX * 3);
      this.col = new Float32Array(FW_MAX * 3);
      this.life = new Float32Array(FW_MAX);
      this.ttl = new Float32Array(FW_MAX);
      this.size = new Float32Array(FW_MAX);
      this.grav = new Float32Array(FW_MAX);
      this.head = 0;
      this.max = FW_MAX;
      this.rockets = [];
      this.duets = [];
      this.out = new Float32Array(FW_MAX * 7);
      this.lastHue = null;
      this._idx = new Int32Array(FW_MAX);
    }
    take(n) {
      const start = this.head;
      this.head = (this.head + n) % FW_MAX;
      return start;
    }
    hue(rgb) {
      const mx = Math.max(rgb[0], rgb[1], rgb[2], 1e-6);
      const r = rgb[0] / mx, g = rgb[1] / mx, b = rgb[2] / mx;
      const M = Math.max(r, g, b), m = Math.min(r, g, b);
      let h = 0;
      if (M === m) h = 0;
      else if (M === r) h = ((g - b) / (M - m)) % 6;
      else if (M === g) h = (b - r) / (M - m) + 2;
      else h = (r - g) / (M - m) + 4;
      h *= 60; if (h < 0) h += 360;
      return [h, M === 0 ? 0 : (M - m) / M];
    }
    launch(center, style, palettes, allowDuet = true) {
      const rng = this.rng;
      const target = [center[0], center[1], center[2]];
      const rise = 5.5 + 2.5 * rng.r();
      const start = [target[0], target[1], target[2] - rise];
      const tFlight = 1.15, g = 1.6;
      const vz = (rise + 0.5 * g * tFlight * tFlight) / tFlight;
      const w = FIREWORK_WEIGHTS.slice(0, palettes.length);
      const sum = w.reduce((a, b) => a + b, 0);
      let idx = 0;
      const pick = () => {
        let t = rng.r() * sum, acc = 0;
        for (let i = 0; i < w.length; i++) { acc += w[i]; if (t <= acc) return i; }
        return w.length - 1;
      };
      idx = pick();
      if (palettes.length > 1) {
        for (let k = 0; k < 12; k++) {
          const [h, s] = this.hue(palettes[idx][0]);
          if (this.lastHue === null) break;
          let dh = Math.abs(h - this.lastHue) % 360;
          dh = Math.min(dh, 360 - dh);
          if (dh > 38 || s < 0.12) break;
          idx = pick();
        }
      }
      this.lastHue = this.hue(palettes[idx][0])[0];
      const duet = allowDuet && Math.random() < DUET_CHANCE
        ? DUET_PALETTES[Math.floor(Math.random() * DUET_PALETTES.length)] : null;
      const color = duet ? duet[0] : palettes[idx][0];
      this.rockets.push({ pos: start, vel: [0, 0, vz], timer: tFlight, target, color, style, duet });
    }
    burst(c, color, style) {
      const rng = this.rng;
      let n, lo, hi;
      if (style === 0) { n = 520; lo = 2.0; hi = 4.4; }
      else if (style === 1) { n = 620; lo = 2.4; hi = 5.2; }
      else if (style === 2) { n = 430; lo = 1.5; hi = 3.4; }
      else { n = 560; lo = 2.2; hi = 4.8; }
      const reps = style === 3 ? 2 : 1;
      for (let rep = 0; rep < reps; rep++) {
        const start = this.take(n);
        for (let j = 0; j < n; j++) {
          const i = (start + j) % FW_MAX;
          let dx = rng.nrm(0, 1), dy = rng.nrm(0, 1), dz = rng.nrm(0, 1);
          const dl = Math.hypot(dx, dy, dz) || 1;
          dx /= dl; dy /= dl; dz /= dl; dz *= 1.15;
          const sp = rng.u(lo, hi) * 1.35;
          this.pos[i * 3] = c[0] + dx * 0.05;
          this.pos[i * 3 + 1] = c[1] + dy * 0.05;
          this.pos[i * 3 + 2] = c[2] + dz * 0.05;
          this.vel[i * 3] = dx * sp;
          this.vel[i * 3 + 1] = dy * sp;
          this.vel[i * 3 + 2] = dz * sp;
          const l = rng.u(2.2, 3.6);
          this.life[i] = l; this.ttl[i] = l;
          const jit = rng.u(0.85, 1.25);
          this.col[i * 3] = color[0] * jit;
          this.col[i * 3 + 1] = color[1] * jit;
          this.col[i * 3 + 2] = color[2] * jit;
          this.size[i] = rng.u(0.050, 0.105);
          this.grav[i] = 1.0;
        }
        c = [c[0] + rng.nrm(0, .3), c[1] + rng.nrm(0, .3), c[2] + rng.nrm(0, .3)];
      }
    }
    update(dt) {
      const rng = this.rng;
      for (let i = this.duets.length - 1; i >= 0; i--) {
        const d = this.duets[i];
        d.age += dt;
        if (d.age >= 2.6) this.duets.splice(i, 1);
      }
      const still = [];
      for (const rk of this.rockets) {
        rk.timer -= dt;
        rk.vel[2] -= 1.6 * dt;
        rk.pos[0] += rk.vel[0] * dt;
        rk.pos[1] += rk.vel[1] * dt;
        rk.pos[2] += rk.vel[2] * dt;
        const m = 26;
        const start = this.take(m);
        for (let j = 0; j < m; j++) {
          const i = (start + j) % FW_MAX;
          this.pos[i * 3] = rk.pos[0] + rng.nrm(0, 0.045);
          this.pos[i * 3 + 1] = rk.pos[1] + rng.nrm(0, 0.045);
          this.pos[i * 3 + 2] = rk.pos[2] + rng.nrm(0, 0.045);
          this.vel[i * 3] = rng.nrm(0, 0.18);
          this.vel[i * 3 + 1] = rng.nrm(0, 0.18);
          this.vel[i * 3 + 2] = rng.nrm(0, 0.18);
          const l = rng.u(0.35, 0.75);
          this.life[i] = l; this.ttl[i] = l;
          const jit = rng.u(0.75, 1.05);
          this.col[i * 3] = rk.color[0] * jit;
          this.col[i * 3 + 1] = rk.color[1] * jit;
          this.col[i * 3 + 2] = rk.color[2] * jit;
          this.size[i] = rng.u(0.035, 0.060);
          this.grav[i] = 0.0;
        }
        if (rk.timer > 0) still.push(rk);
        else if (rk.duet) {
          this.duets.push({
            center: rk.target, colors: rk.duet, age: -rk.timer,
            seed: Math.random()*1000, radius: 2.15 + .45*Math.random(),
            drop: [.245, .16, .09][rk.style % 3]
          });
        } else this.burst(rk.target, rk.color, rk.style);
      }
      this.rockets = still;

      let aliveCount = 0;
      for (let i = 0; i < FW_MAX; i++) if (this.life[i] > 0) aliveCount++;
      if (aliveCount === 0) return 0;

      // 尾迹
      const candidates = [];
      for (let i = 0; i < FW_MAX; i++) if (this.life[i] > 0 && this.grav[i] > 0.5) candidates.push(i);
      const nTrail = Math.min(Math.floor(candidates.length / 3), 900);
      if (nTrail > 0) {
        const start = this.take(nTrail);
        for (let j = 0; j < nTrail; j++) {
          const pick = candidates[(rng.r() * candidates.length) | 0];
          const i = (start + j) % FW_MAX;
          this.pos[i * 3] = this.pos[pick * 3];
          this.pos[i * 3 + 1] = this.pos[pick * 3 + 1];
          this.pos[i * 3 + 2] = this.pos[pick * 3 + 2];
          this.vel[i * 3] = this.vel[pick * 3] * 0.10;
          this.vel[i * 3 + 1] = this.vel[pick * 3 + 1] * 0.10;
          this.vel[i * 3 + 2] = this.vel[pick * 3 + 2] * 0.10;
          const l = rng.u(0.65, 1.30);
          this.life[i] = l; this.ttl[i] = l;
          this.col[i * 3] = this.col[pick * 3] * 0.55;
          this.col[i * 3 + 1] = this.col[pick * 3 + 1] * 0.55;
          this.col[i * 3 + 2] = this.col[pick * 3 + 2] * 0.55;
          this.size[i] = this.size[pick] * 0.55;
          this.grav[i] = 0.0;
        }
      }

      const drag = 1.0 - 0.42 * dt;
      for (let i = 0; i < FW_MAX; i++) {
        if (this.life[i] <= 0) continue;
        this.life[i] -= dt;
        if (this.grav[i] > 0.5) {
          this.vel[i * 3 + 2] -= 1.35 * dt;
          this.vel[i * 3] *= drag;
          this.vel[i * 3 + 1] *= drag;
          this.vel[i * 3 + 2] *= drag;
        }
        this.pos[i * 3] += this.vel[i * 3] * dt;
        this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
        this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      }

      let outN = 0;
      const out = this.out;
      for (let i = 0; i < FW_MAX; i++) {
        if (this.life[i] <= 0) continue;
        const k = Math.min(Math.max(this.life[i] / Math.max(this.ttl[i], 1e-3), 0), 1);
        const twinkle = 0.80 + 0.20 * Math.sin(this.life[i] * 26.0);
        const kk = Math.pow(k, 0.55) * twinkle;
        out[outN * 7] = this.pos[i * 3];
        out[outN * 7 + 1] = this.pos[i * 3 + 1];
        out[outN * 7 + 2] = this.pos[i * 3 + 2];
        out[outN * 7 + 3] = this.col[i * 3] * kk;
        out[outN * 7 + 4] = this.col[i * 3 + 1] * kk;
        out[outN * 7 + 5] = this.col[i * 3 + 2] * kk;
        out[outN * 7 + 6] = this.size[i] * (0.30 + 0.70 * k);
        outN++;
        if (outN >= FW_MAX) break;
      }
      return outN;
    }
  }

  const FIREWORK_WEIGHTS = [0.10, 0.18, 0.28, 0.30, 0.12, 0.02];
  const FIREWORK_PALETTES = [
    [[0.55, 1.15, 0.95], [0.38, 0.95, 0.80]],
    [[0.70, 0.90, 1.25], [0.50, 0.75, 1.10]],
    [[1.15, 0.85, 0.80], [0.95, 0.62, 0.66]],
    [[1.05, 1.00, 0.70], [0.85, 0.82, 0.52]],
    [[0.90, 0.78, 1.20], [0.72, 0.60, 1.05]],
    [[0.85, 1.10, 0.80], [0.65, 0.95, 0.70]]
  ];

  const fw = new Fireworks(new RNG(97));
  const fwRng = new RNG(4242);
  const fireworks = fw;

  /* ================= 状态 ================= */
  const S = {
    yaw: CAM_YAW, pitch: CAM_PITCH, baseDist: CAM_DIST,
    auto: true, intro: true, crystalLit: false,
    exposure: DEFAULT_EXPOSURE, bloom: DEFAULT_BLOOM,
    keep: 1.0, qScale: 1.0, bloomOn: true,
    giftsFade: 0, bellsFade: 0, giftsOn: false, bellsOn: false,
    quality: 'medium', busy: false, meteors: true,
    flowOn: false, flowProgress: 0, launch: null,
    flight: {enabled: true, age: -4, duration: 11.4, direction: -1, route: null},
    sleighDust: [],
    shots: [], pending: [], queue: [],
    elapsed: 0, introT: 0, uIntro: 0, uFade: 0, uFlash: 0,
    starSX: 0, starSY: 0, aspect: 1,
    started: false, running: true
  };

  // 画质档位：低 / 中（默认） / 高（选中时才生成）
  const QC = { low: 0.54, medium: 1.0, high: 1.65 };
  const QC_LABEL = { low: '低', medium: '中', high: '高' };

  // 首次进入等四秒。之后只在用户点亮按钮时出发，飞完一趟即熄灭。
  let sleighVAO, sleighCount;
  function setFlight(enabled, delay = 0) {
    const f = S.flight;
    f.enabled = enabled;
    f.age = -delay;
    f.route = null;
    santaButton.classList.toggle('on', enabled);
    santaButton.setAttribute('aria-pressed', String(enabled));
    santaButton.title = enabled ? '取消本次飞行' : '让圣诞老人再飞一趟';
  }
  santaButton.addEventListener('click', () => {
    if (S.intro) return;
    cue = '';
    const f = S.flight;
    // 仅手动取消时留住最后一帧的姿态。新一趟可立即出发，不打断余尘。
    if (f.enabled && f.route) {
      S.sleighDust.push({...f, elapsed: 0});
    }
    setFlight(!f.enabled);
  });

  // 按基准距离投影树顶，只取俯仰导致的纵向位移。横转或缩放不改变航线。
  function projectedTip(pitch) {
    const dz = 9.93 - 4.65;
    return dz*Math.cos(pitch) / ((CAM_DIST-dz*Math.sin(pitch))*2*Math.tan(FOV*Math.PI/360));
  }
  const defaultTip = projectedTip(CAM_PITCH);
  function flightShift() {
    const shift = projectedTip(S.pitch)-defaultTip;
    // 平板竖屏的树顶更靠近祝福语，俯视时少降一点。
    const tablet = S.aspect < .85 ? smoothstep(.48,.8,S.aspect) : 0;
    return shift*(shift > 0 ? .8+.2*tablet : .8-.13*tablet);
  }

  function drawSleigh(dt, h) {
    for (let i = S.sleighDust.length - 1; i >= 0; i--) {
      const dust = S.sleighDust[i];
      dust.elapsed += dt;
      const fade = dust.elapsed / (reducedMotion ? .45 : 1.45);
      if (fade < 1) renderSleigh(dust, h, fade);
      else S.sleighDust.splice(i, 1);
    }
    const f = S.flight;
    if (!f.enabled) return;
    f.age += dt;
    if (f.age < 0) return;
    if (f.age >= f.duration) {
      setFlight(false);
      f.duration = 10.8 + Math.random()*2.7;
      f.direction *= -1;
      return;
    }
    if (!f.route) {
      f.route = {
        lift: (Math.random()-.5)*.012,
        left: .015 + Math.random()*.021,
        right: (f.direction < 0 ? .12 : .074) + Math.random()*.04
      };
    }
    renderSleigh(f, h, 0);
  }

  function renderSleigh(f, h, fade) {
    const portrait = S.aspect < .85;
    const pitch = (S.pitch-CAM_PITCH)/(1.12-CAM_PITCH);
    const team = Math.min(.57*S.aspect,.39);
    const span = .5*S.aspect + .61*team;
    // 镜头越高，队伍越远。两端的视差大于中央，短距离拖动也能看见弧度改变。
    const unit = team/(560*(1+.40*pitch));
    // 竖屏祝福语固定在树顶上方，给它留出一行的间距。
    const clearance = .393 + .019*smoothstep(.48,.75,S.aspect);
    const peak = Math.max(portrait ? clearance : 0,
      Math.min(.445,(portrait ? clearance + .002 : .424) + f.route.lift + flightShift()));
    const bank = Math.sin(Math.PI*pitch);
    const left = portrait ? .24*f.route.left
                          : Math.min(Math.max(0,f.route.left-.025*bank), peak-.38);
    const right = f.route.right*(portrait ? .24 : 1)*(1-.65*bank);
    if (!sleighVAO) {
      const points = buildSleigh();
      sleighVAO = makeParticleVAO(gl.createBuffer(), points, P.sleigh);
      sleighCount = points.length / 10;
    }
    gl.useProgram(P.sleigh);
    u2f(P.sleigh, 'u_view', S.aspect, h);
    u4f(P.sleigh, 'u_path', span, peak, left, right);
    u1f(P.sleigh, 'u_unit', unit);
    u1f(P.sleigh, 'u_age', f.age);
    u1f(P.sleigh, 'u_dir', f.direction);
    u1f(P.sleigh, 'u_duration', f.duration);
    u1f(P.sleigh, 'u_dissolve', reducedMotion ? -fade : fade);
    gl.bindVertexArray(sleighVAO);
    gl.drawArrays(gl.POINTS, 0, sleighCount);
  }

  /* ---------- 流星（世界空间：旋转视角时会跟着转，和烟花一致） ---------- */
  const METEORS = { list: [], next: 3.0, max: 4, lastSide: 0 };
  const M_SPARK_MAX = 2600;
  const M_PAL = [[0.72, 0.88, 1.00], [1.00, 0.84, 0.58], [0.86, 0.76, 1.00]];
  const M_SPARK = {
    x: new Float32Array(M_SPARK_MAX), y: new Float32Array(M_SPARK_MAX), z: new Float32Array(M_SPARK_MAX),
    vx: new Float32Array(M_SPARK_MAX), vy: new Float32Array(M_SPARK_MAX), vz: new Float32Array(M_SPARK_MAX),
    life: new Float32Array(M_SPARK_MAX), ttl: new Float32Array(M_SPARK_MAX),
    size: new Float32Array(M_SPARK_MAX),
    r: new Float32Array(M_SPARK_MAX), g: new Float32Array(M_SPARK_MAX), b: new Float32Array(M_SPARK_MAX),
    head: 0, count: 0,
    out: new Float32Array((M_SPARK_MAX + 8) * 7)   // 前面几行留给流星头
  };

  function meteorGap() {
    const f = parseFloat(devParams.get('mt') || '');
    if (isFinite(f) && f > 0) return f;          // 调试：?mt=3 手动指定间隔
    return 4.5 + Math.random() * 5.5;            // 平均约 7.3 秒一颗
  }

  function spawnMeteor() {
    if (METEORS.list.length >= METEORS.max) return;
    // 生成在相机正对的那片天区，否则大概率在身后看不见
    const phi = S.yaw + Math.PI + (Math.random() - 0.5) * 0.85;
    const R = 78 + Math.random() * 26;           // 远处天空
    const z = 23 + Math.random() * 9;            // 上半天空
    // 左右交替为主（85%），偶尔连一颗同向：既均匀又不会显得机械
    let side;
    if (METEORS.lastSide === 0) side = Math.random() < 0.5 ? 1 : -1;
    else side = Math.random() < 0.85 ? -METEORS.lastSide : METEORS.lastSide;
    METEORS.lastSide = side;
    const tilt = -(0.05 + Math.random() * 0.10);
    let dx = -Math.sin(phi) * side, dy = Math.cos(phi) * side;
    const len = Math.hypot(dx, dy, tilt);
    dx /= len; dy /= len;
    const r = Math.random();
    METEORS.list.push({
      x: Math.cos(phi) * R, y: Math.sin(phi) * R, z,
      dx: dx, dy: dy, dz: tilt / len,
      speed: 17 + Math.random() * 9,             // 世界单位/秒
      t: 0,
      dur: 2.4 + Math.random() * 1.6,
      pal: r < 0.62 ? 0 : (r < 0.86 ? 1 : 2),
      emitAcc: 0
    });
  }

  function emitMeteorSpark(m) {
    const j = M_SPARK.head;
    M_SPARK.head = (M_SPARK.head + 1) % M_SPARK_MAX;
    const c = M_PAL[m.pal];
    const back = 0.8 + Math.random() * 1.6;
    M_SPARK.x[j] = m.x + (Math.random() - 0.5) * 0.7;
    M_SPARK.y[j] = m.y + (Math.random() - 0.5) * 0.7;
    M_SPARK.z[j] = m.z + (Math.random() - 0.5) * 0.7;
    M_SPARK.vx[j] = -m.dx * back + (Math.random() - 0.5) * 0.7;
    M_SPARK.vy[j] = -m.dy * back + (Math.random() - 0.5) * 0.7;
    M_SPARK.vz[j] = -m.dz * back + (Math.random() - 0.5) * 0.5 - 0.15;
    const l = 0.9 + Math.random() * 0.9;
    M_SPARK.life[j] = l; M_SPARK.ttl[j] = l;
    const k = 0.75 + Math.random() * 0.5;
    M_SPARK.r[j] = c[0] * k; M_SPARK.g[j] = c[1] * k; M_SPARK.b[j] = c[2] * k;
    M_SPARK.size[j] = 0.20 + Math.random() * 0.26;
  }

  function updateMeteors(dt) {
    if (!S.meteors) {
      METEORS.list.length = 0;
    } else {
      METEORS.next -= dt;
      if (METEORS.next <= 0) {
        METEORS.next = meteorGap();
        if (S.uIntro > 0.85) spawnMeteor();     // 开场动画期间先不打扰
      }
      for (const m of METEORS.list) {
        m.t += dt;
        if (m.t < 0.05) continue;
        m.x += m.dx * m.speed * dt;
        m.y += m.dy * m.speed * dt;
        m.z += m.dz * m.speed * dt;
        m.emitAcc += dt * 340;
        const n = Math.min(24, Math.floor(m.emitAcc));
        if (n > 0) {
          m.emitAcc -= n;
          for (let i = 0; i < n; i++) emitMeteorSpark(m);
        }
      }
      if (METEORS.list.length) METEORS.list = METEORS.list.filter(m => m.t < m.dur);
    }

    // 星尘推进 + 打包
    let n = 0;
    const out = M_SPARK.out;
    const heads = Math.min(8, METEORS.list.length);
    for (let i = 0; i < heads; i++) {
      const m = METEORS.list[i];
      const c = M_PAL[m.pal];
      out[n * 7] = m.x; out[n * 7 + 1] = m.y; out[n * 7 + 2] = m.z;
      out[n * 7 + 3] = c[0] * 1.2; out[n * 7 + 4] = c[1] * 1.2; out[n * 7 + 5] = c[2] * 1.2;
      out[n * 7 + 6] = 0.62;                       // 头：小颗
      n++;
    }
    for (let i = 0; i < M_SPARK_MAX; i++) {
      if (M_SPARK.life[i] <= 0) continue;
      M_SPARK.life[i] -= dt;
      if (M_SPARK.life[i] <= 0) continue;
      M_SPARK.x[i] += M_SPARK.vx[i] * dt;
      M_SPARK.y[i] += M_SPARK.vy[i] * dt;
      M_SPARK.z[i] += M_SPARK.vz[i] * dt;
      const k = M_SPARK.life[i] / M_SPARK.ttl[i];
      const a = (0.12 + 0.88 * k * k) * k;
      out[n * 7] = M_SPARK.x[i]; out[n * 7 + 1] = M_SPARK.y[i]; out[n * 7 + 2] = M_SPARK.z[i];
      out[n * 7 + 3] = M_SPARK.r[i] * a;
      out[n * 7 + 4] = M_SPARK.g[i] * a;
      out[n * 7 + 5] = M_SPARK.b[i] * a;
      out[n * 7 + 6] = M_SPARK.size[i];
      n++;
      if (n >= M_SPARK_MAX + 8) break;
    }
    M_SPARK.count = n;
  }

  /* ================= 尺寸 / 画质 ================= */
  let cssW = 1, cssH = 1, drawW = 1, drawH = 1;
  let pendingResize = true;
  const budgetPixels = isMobile ? 1500 * 1000 : 2300 * 1300;
  const devParams = new URLSearchParams(location.search);
  const forceW = parseInt(devParams.get('vw') || '0', 10);
  const forceH = parseInt(devParams.get('vh') || '0', 10);
  const forceDpr = parseFloat(devParams.get('dpr') || '0');

  function resize() {
    const fixed = forceW > 0 && forceH > 0;
    const fullWidth = fixed ? forceW : window.innerWidth;
    cssH = fixed ? forceH : window.innerHeight;
    const padX = Math.max(0, (window.innerWidth - fullWidth) / 2);
    const padY = Math.max(0, (window.innerHeight - cssH) / 2);
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--full-width', fullWidth + 'px');
    rootStyle.setProperty('--outer-left', padX + 'px');
    rootStyle.setProperty('--outer-top', padY + 'px');
    document.body.classList.toggle('two-rows', fullWidth < cssH || fullWidth < 490);
    cssW = fullWidth;
    canvas.style.left = padX + 'px';
    canvas.style.top = padY + 'px';
    const dpr = forceDpr > 0 ? forceDpr : Math.min(window.devicePixelRatio || 1, 2);
    let scale = dpr * S.qScale;
    const pix = cssW * cssH * scale * scale;
    if (pix > budgetPixels) scale *= Math.sqrt(budgetPixels / pix);
    drawW = Math.max(2, Math.round(cssW * scale));
    drawH = Math.max(2, Math.round(cssH * scale));
    canvas.width = drawW;
    canvas.height = drawH;
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    S.aspect = drawW / drawH;
    // 让界面跟着画布走（正常手机上画布=窗口，这里是给测试/窄窗口用的）
    rootStyle.setProperty('--vw', cssW + 'px');
    rootStyle.setProperty('--pad-l', padX + 'px');
    rootStyle.setProperty('--pad-r', padX + 'px');
    rootStyle.setProperty('--bar-height', document.getElementById('bar').offsetHeight + 'px');
    buildTargets(drawW, drawH);
    pendingResize = false;
  }

  /* ================= 尺寸自适应相机 ================= */
  function fitDistance(aspect) {
    const need = 5.35 / (Math.tan(FOV * Math.PI / 360) * Math.max(aspect, 0.26));
    return Math.max(CAM_DIST, need);
  }
  function effectiveDistance(aspect) {
    const fit = fitDistance(aspect);
    return Math.max(S.baseDist, aspect < 0.85 ? Math.max(21.8, fit * 0.92) : fit * 0.82);
  }

  /* ================= 渲染 ================= */
  let lastPanoTime = -1;
  let statsEl = null;

  function renderPano(t) {
    if (!panoFB) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, panoFB);
    gl.viewport(0, 0, PANO_W, PANO_H);
    gl.disable(gl.BLEND);
    gl.useProgram(P.pano);
    u1f(P.pano, 'u_time', t);
    gl.bindVertexArray(quadVAO);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindTexture(gl.TEXTURE_2D, panoTex);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }

  function drawScene(t) {
    const aspect = S.aspect;
    const w = drawW, h = drawH;
    const dist = effectiveDistance(aspect);

    // 开场相机
    let camDist = dist, camPitch = S.pitch, camRoll = 0;
    let targetZ = 4.65, orbit = 0;
    if (S.intro) {
      const ct = S.uIntro;
      const lift = smoothstep(.19, .73, ct);
      const release = smoothstep(.19, .325, ct);
      const settle = smoothstep(.69, .94, ct);
      const start = 12.75 - 1.25*smoothstep(0,.19,ct) + 3.4*release;
      const near = start / Math.min(1,aspect);
      camDist = near + (dist-near)*settle + 1.85*Math.sin(Math.PI*smoothstep(.77,1,ct));
      camPitch = 1.46 + (S.pitch-1.46)*lift;
      targetZ = .685 + 3.965*smoothstep(.28, .80, ct);
      orbit = .85*(1-smoothstep(.12, .87, ct));
      camRoll = -.13*(1-lift);
    }

    const cam = buildCamera(aspect, camDist, S.yaw + orbit, camPitch, targetZ, camRoll);
    const mvp = cam.mvp;
    const pixelScale = h * 0.5 / Math.tan(FOV * Math.PI / 360);

    // 星星屏幕坐标（点星切换亮度用）
    const sx = mvp[8] * 9.93 + mvp[12];
    const sy = mvp[9] * 9.93 + mvp[13];
    const sw = mvp[11] * 9.93 + mvp[15];
    if (Math.abs(sw) > 1e-6) { S.starSX = sx / sw; S.starSY = sy / sw; }

    // 极光贴图只烘焙一次（重绘会带来“抽搐”，改为着色器里连续漂移）
    if (lastPanoTime < 0) {
      renderPano(0.0);
      lastPanoTime = t;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, RT.sceneFB);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // 天空
    gl.disable(gl.BLEND);
    gl.useProgram(P.sky);
    u1f(P.sky, 'u_time', t);
    u1f(P.sky, 'u_aspect', aspect);
    u1f(P.sky, 'u_mobile', isTouch ? 1 : 0);
    u1f(P.sky, 'u_intro', S.uIntro);
    u1f(P.sky, 'u_fade', 0.45 + 0.45 * S.uFade);
    u1f(P.sky, 'u_pitch', camPitch);
    gl.bindVertexArray(quadVAO);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // 粒子
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (!S.intro) drawSleigh(S.dt, h);
    if (S.uIntro < 1) {
      gl.useProgram(P.frost);
      uM4(P.frost, 'u_mvp', mvp);
      u1f(P.frost, 'u_pixel_scale', pixelScale);
      u1f(P.frost, 'u_time', t);
      u1f(P.frost, 'u_intro', S.uIntro);
      u3f(P.frost, 'u_right', ...cam.right);
      gl.bindVertexArray(null);
      // 每瓣左右各 16 段，每段 80 粒，外加 1800 粒飘雪。
      const frost = 6*2*16*80;
      const count = S.uIntro < .48 ? frost + 1800 : S.uIntro < .86 ? frost/5 : frost;
      gl.drawArrays(gl.POINTS, 0, count);
    }
    if (S.uIntro >= .205) drawTreeParticles(t, mvp, pixelScale, camDist, camPitch);

    if (S.launch) {
      gl.useProgram(P.plus);
      u2f(P.plus,'u_start',S.launch.x,S.launch.y);
      u2f(P.plus,'u_end',S.starSX,S.starSY);
      u2f(P.plus,'u_res',w,h);
      u1f(P.plus,'u_scale',w/cssW);
      u1f(P.plus,'u_age',S.launch.age);
      gl.bindVertexArray(null);
      gl.drawArrays(gl.POINTS,0,280);
    }

    // 树顶星
    gl.useProgram(P.star);
    uM4(P.star, 'u_mvp', mvp);
    u2f(P.star, 'u_viewport', w, h);
    u1f(P.star, 'u_intro', S.uIntro);
    const spark = S.flowOn && !S.intro ? Math.sin(Math.PI*Math.min(1, S.flowProgress/.23)) : 0;
    u1f(P.star, 'u_flash', S.uFlash + spark);
    u1f(P.star, 'u_time', t);
    u1f(P.star, 'u_pixel_scale', pixelScale);
    u1f(P.star, 'u_size', 1.62 + .18*spark);
    gl.bindVertexArray(starVAO);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 烟花
    const nfw = fw.update(S.dt);
    S.fwAlive = nfw;
    if (nfw > 0) {
      gl.useProgram(P.fw);
      uM4(P.fw, 'u_mvp', mvp);
      u1f(P.fw, 'u_pixel', pixelScale);
      gl.bindVertexArray(fwVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, fwBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, fw.out.subarray(0, nfw * 7));
      gl.drawArrays(gl.POINTS, 0, nfw);
    }

    // 彩蛋独立绘制，不占用普通烟花的粒子池。
    if (fw.duets.length) {
      gl.useProgram(P.duet);
      gl.bindVertexArray(null);
      uM4(P.duet, 'u_mvp', mvp);
      u1f(P.duet, 'u_pixel', pixelScale);
      const rays = isMobile || S.quality === 'low' ? 165 : 245;
      for (const d of fw.duets) {
        u3f(P.duet, 'u_center', ...d.center);
        u3f(P.duet, 'u_outer', ...d.colors[0]);
        u3f(P.duet, 'u_inner', ...d.colors[1]);
        u4f(P.duet, 'u_burst', d.age, d.seed, d.radius, d.drop);
        gl.drawArrays(gl.POINTS, 0, rays * DUET_STRIDE);
      }
    }

    // 流星 + 星尘拖尾（世界坐标，旋转视角会跟着转）
    if (M_SPARK.count > 0) {
      gl.useProgram(P.fw);
      uM4(P.fw, 'u_mvp', mvp);
      u1f(P.fw, 'u_pixel', pixelScale);
      gl.bindVertexArray(meteorVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, meteorBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, M_SPARK.out.subarray(0, M_SPARK.count * 7));
      gl.drawArrays(gl.POINTS, 0, M_SPARK.count);
    }

    // 丝带
    gl.useProgram(P.ribbon);
    uM4(P.ribbon, 'u_mvp', mvp);
    u1f(P.ribbon, 'u_time', t);
    u1f(P.ribbon, 'u_intro', S.uIntro);
    u2f(P.ribbon, 'u_flow', S.flowProgress, S.flowOn ? 1 : 0);
    u1f(P.ribbon, 'u_spin', 0.065);
    gl.bindVertexArray(ribbonObj.vao);
    gl.drawElements(gl.TRIANGLES, ribbonObj.count, gl.UNSIGNED_SHORT, 0);

    // 极光圆柱（贴图只烘焙一次，着色器里连续漂移）
    gl.useProgram(P.cyl);
    u1f(P.cyl, 'u_time', t);
    u1f(P.cyl, 'u_fade', smoothstep(0.20, 0.95, S.uIntro));
    u1f(P.cyl, 'u_occ', 0.88 * Math.pow(smoothstep(0.60, 1.25, S.uIntro), 1.15));
    u4f(P.cyl, 'u_zone', 0.0, 0.66, 0.02, 0.09);
    u4f(P.cyl, 'u_zone2', 0.30, 0.0, 0.0, 0.0);
    u2f(P.cyl, 'u_res', w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, panoTex);
    u1i(P.cyl, 'u_tex', 0);
    uM4(P.cyl, 'u_mvp', mvp);
    gl.bindVertexArray(cylObj.vao);
    gl.drawElements(gl.TRIANGLES, cylObj.count, gl.UNSIGNED_SHORT, 0);

    composite(w, h);
  }

  function drawTreeParticles(t, mvp, pixelScale, camDist, camPitch) {
    const h = drawH;
    gl.useProgram(P.particle);
    uM4(P.particle, 'u_mvp', mvp);
    u1f(P.particle, 'u_time', t);
    u1f(P.particle, 'u_intro', S.uIntro);
    u2f(P.particle, 'u_flow', S.flowProgress, S.flowOn ? 1 : 0);
    u1f(P.particle, 'u_pixel_scale', pixelScale);
    u1f(P.particle, 'u_keep', S.keep);
    u1f(P.particle, 'u_hud_scale', Math.min(2.6, Math.max(1, h / 800)));
    u1f(P.particle, 'u_density_normalizer', 1.0 / S.buildScale);
    u2f(P.particle, 'u_text_scale', ...S.textScale);
    u4f(P.particle, 'u_text_path', ...S.textPath);
    u2f(P.particle, 'u_text_motion', S.textTravel, S.aspect);
    if (S.textTravel > 0 && S.textTravel < 1) {
      u4f(P.particle, 'u_text_view', camDist, Math.cos(camPitch), Math.sin(camPitch), h/(2*pixelScale));
    }
    gl.bindVertexArray(particleVAO);
    gl.drawArrays(gl.POINTS, 0, particleCount);

    // 礼物盒 / 铃铛（独立缓冲，默认不存在；开启后渐显）
    if (extrasVAO && (S.giftsFade > 0.002 || S.bellsFade > 0.002)) {
      u1f(P.particle, 'u_gifts', S.giftsFade);
      u1f(P.particle, 'u_bells', S.bellsFade);
      gl.bindVertexArray(extrasVAO);
      gl.drawArrays(gl.POINTS, 0, extrasCount);
      u1f(P.particle, 'u_gifts', 0);
      u1f(P.particle, 'u_bells', 0);
    }

  }

  function composite(w, h) {
    // 泛光
    gl.disable(gl.BLEND);
    const doBloom = S.bloomOn && RT.af;
    if (doBloom) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, RT.af);
      gl.viewport(0, 0, RT.bw, RT.bh);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(P.extract);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, RT.scene);
      u1i(P.extract, 'u_scene', 0);
      u1f(P.extract, 'u_threshold', useHDR ? BLOOM_THRESHOLD : 0.32);
      gl.bindVertexArray(quadVAO);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.useProgram(P.blur);
      gl.bindFramebuffer(gl.FRAMEBUFFER, RT.bf);
      gl.viewport(0, 0, RT.bw, RT.bh);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, RT.a);
      u1i(P.blur, 'u_tex', 0);
      u2f(P.blur, 'u_step', 1 / RT.bw, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, RT.af);
      gl.viewport(0, 0, RT.bw, RT.bh);
      gl.bindTexture(gl.TEXTURE_2D, RT.b);
      u2f(P.blur, 'u_step', 0, 1 / RT.bh);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // 合成到屏幕
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(P.comp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, RT.scene);
    u1i(P.comp, 'u_scene', 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, doBloom ? RT.b : RT.scene);
    u1i(P.comp, 'u_bloom', 1);
    u1f(P.comp, 'u_bloom_strength', doBloom ? S.bloom : 0);
    u1f(P.comp, 'u_exposure', S.exposure);
    u1f(P.comp, 'u_aspect', S.aspect);
    u1f(P.comp, 'u_fade', S.uFade);
    gl.bindVertexArray(quadVAO);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function smoothstep(a, b, x) { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); }

  /* ================= 主循环 ================= */
  let lastNow = 0, fpsAcc = 0, fpsFrames = 0, qTimer = 0;
  S.dt = 0.016;
  S.buildScale = 1;
  S.textScale = [1, 1];
  S.textPath = [-.62, .60, .62, .60];
  S.textTravel = 0;

  function frame(now) {
    if (!S.running) return;
    requestAnimationFrame(frame);
    if (!lastNow) lastNow = now;
    let dt = (now - lastNow) / 1000;
    lastNow = now;
    if (!(dt > 0)) dt = 0.016;
    dt = Math.min(dt, 0.08);
    S.dt = dt;
    S.elapsed += dt;

    if (pendingResize) resize();

    // 开场
    if (S.intro) {
      // 只暂停开场时间轴，等待期间仍渲染星光与雪花的缓慢自转。
      S.introT = Math.min(S.introT + dt, S.crystalLit ? INTRO_SECONDS : CRYSTAL_TIME);
      const waiting = !S.crystalLit && S.introT >= CRYSTAL_TIME;
      if (waiting && snowHeart.hidden) snowHeart.hidden = false;
      S.uIntro = Math.min(1, S.introT / INTRO_SECONDS);
      S.uFade = smoothstep(0.0, 0.45, S.introT);
      const fb = Math.max(0.0, 1.0 - Math.abs(S.uIntro - 0.90) * 10.0);
      S.uFlash = fb * fb * (3 - 2 * fb);
      if (S.uIntro >= 1) finishIntro();
    } else {
      S.uIntro = 1; S.uFade = 1; S.uFlash = 0;
    }

    if (!S.intro) {
      if (S.launch) {
        S.launch.age += dt;
        if (S.launch.age >= 1.04) S.launch = null;
      }
      if (!S.flowOn) S.flowProgress = Math.max(0, S.flowProgress - dt/.48);
      else if (!S.launch || S.launch.age >= .57) {
        S.flowProgress = Math.min(1, S.flowProgress + dt/1.45);
      }
    }
    if (S.auto && !(reducedMotion && S.intro && !S.crystalLit)) S.yaw += dt * AUTO_ORBIT;

    // 字样布局：始终按屏幕宽高比做等比缩放，字形不会被拉长压扁
    const asp = S.aspect;
    const isPortrait = asp < 0.85;
    const k = isPortrait
      ? 1.55
      : Math.min(1.15, Math.max(0.86, 1.6 / asp));
    const sy = k * asp / 1.55;      // 1.55 = 点阵烘焙时的纵向系数
    S.textScale[0] = k;
    S.textScale[1] = sy;
    // 只有横屏切换代码时才移动祝福语。转成竖屏时立即恢复原来的完整字形。
    const portraitView = cssW <= cssH;
    const target = score.hidden || portraitView ? 0 : 1;
    const step = dt / 2.45;
    S.textTravel = portraitView || reducedMotion || S.intro ? target :
      target ? Math.min(1,S.textTravel+step) : Math.max(0,S.textTravel-step);
    S.textPath[0] = isPortrait ? 0 : -.62;
    S.textPath[1] = isPortrait ? .66 : .60;
    S.textPath[2] = portraitView ? S.textPath[0] : .62;
    S.textPath[3] = portraitView ? S.textPath[1] :
      Math.max(.60 - .39*smoothstep(1.08,1.7,asp), Math.min(.54,.045 + 150/cssH));

    // 烟花发射队列
    if (S.queue.length) {
      const keepQ = [];
      for (const q of S.queue) {
        q.t -= dt;
        if (q.t <= 0) S.pending.push(q.n); else keepQ.push(q);
      }
      S.queue = keepQ;
    }
    if (S.pending.length) {
      const cam = buildCamera(S.aspect, effectiveDistance(S.aspect), S.yaw, S.pitch, 4.65, 0);
      const eye = cam.eye, right = cam.right, up = cam.up, fwd = cam.fwd;
      const tanH = cam.tanHalf, aspect = S.aspect;
      for (const [sx, sy, allowDuet] of S.pending) {
        let dx = fwd[0] + sx * tanH * aspect * right[0] + sy * tanH * up[0];
        let dy = fwd[1] + sx * tanH * aspect * right[1] + sy * tanH * up[1];
        let dz = fwd[2] + sx * tanH * aspect * right[2] + sy * tanH * up[2];
        const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
        const star = [0, 0, 9.05];
        const den = dx * fwd[0] + dy * fwd[1] + dz * fwd[2];
        if (Math.abs(den) < 1e-5) continue;
        const t = ((star[0] - eye[0]) * fwd[0] + (star[1] - eye[1]) * fwd[1] + (star[2] - eye[2]) * fwd[2]) / den;
        if (t <= 0.5) continue;
        const center = [eye[0] + dx * t, eye[1] + dy * t, eye[2] + dz * t];
        fw.launch(center, fwRng.int(5), FIREWORK_PALETTES, allowDuet);
      }
      S.pending.length = 0;
    }

    if (!S.intro) updateMeteors(dt);

    // 礼物盒 / 铃铛 渐显渐隐
    const kg = Math.min(1, dt * 5.0);
    S.giftsFade += ((S.giftsOn ? 1 : 0) - S.giftsFade) * kg;
    S.bellsFade += ((S.bellsOn ? 1 : 0) - S.bellsFade) * kg;
    if (Math.abs(S.giftsFade - (S.giftsOn ? 1 : 0)) < 0.002) S.giftsFade = S.giftsOn ? 1 : 0;
    if (Math.abs(S.bellsFade - (S.bellsOn ? 1 : 0)) < 0.002) S.bellsFade = S.bellsOn ? 1 : 0;

    drawScene(S.elapsed);
    if (!score.hidden) updateScore();
    captureIfNeeded();

    // 自适应画质
    fpsAcc += dt; fpsFrames++; qTimer += dt;
    if (statsEl && fpsAcc > 0.4) {
      statsEl.textContent =
        `${(fpsFrames / fpsAcc).toFixed(0)} FPS  ${drawW}x${drawH}  ` +
        `粒子 ${(particleCount / 1000).toFixed(0)}k  keep ${S.keep.toFixed(2)}  ` +
        `dpr ${(window.devicePixelRatio || 1).toFixed(2)}  HDR ${useHDR ? 'Y' : 'N'}  ` +
        `q${S.buildScale.toFixed(2)} qs${S.qScale.toFixed(2)} touch${isTouch ? 1 : 0}`;
    }
    if (fpsAcc >= 2.0 && qTimer > 4.0) {
      const fps = fpsFrames / fpsAcc;
      let changed = false;
      if (fps < 34 && S.qScale > 0.58) { S.qScale = Math.max(0.58, S.qScale - 0.12); changed = true; }
      else if (fps < 30 && S.keep > 0.42) { S.keep = Math.max(0.42, S.keep - 0.12); changed = true; }
      else if (fps > 55 && S.keep < 0.999) { S.keep = Math.min(1, S.keep + 0.06); changed = true; }
      else if (fps > 58 && S.qScale < 0.999) { S.qScale = Math.min(1, S.qScale + 0.08); changed = true; }
      if (changed) {
        pendingResize = true; qTimer = 0;
      }
      fpsAcc = 0; fpsFrames = 0;
      S.fps = fps;
    }
  }

  /* ================= 截图 ================= */
  let wantShot = false;
  function captureIfNeeded() {
    if (!wantShot) return;
    wantShot = false;
    try {
      const w = drawW, h = drawH;
      const buf = new Uint8Array(w * h * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const c2 = cv.getContext('2d');
      const img = c2.createImageData(w, h);
      // 上下翻转
      for (let y = 0; y < h; y++) {
        const srcRow = (h - 1 - y) * w * 4;
        img.data.set(buf.subarray(srcRow, srcRow + w * 4), y * w * 4);
      }
      c2.putImageData(img, 0, 0);
      const a = document.createElement('a');
      a.download = 'ChristmasTree_' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.png';
      a.href = cv.toDataURL('image/png');
      a.click();
      toast('截图已保存');
    } catch (e) { toast('截图失败：' + e.message); }
  }

  /* ================= 交互 ================= */
  let dragging = false, dragMoved = 0, lastX = 0, lastY = 0, downX = 0, downY = 0, downT = 0;
  const pointers = new Map();
  let pinchStart = 0, pinchDist0 = 0;

  function ndcFromEvent(e) {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    return [x * 2 - 1, 1 - y * 2, x, y];
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (S.intro) return;
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      dragging = true; dragMoved = 0;
      lastX = downX = e.clientX; lastY = downY = e.clientY; downT = performance.now();
    } else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      pinchStart = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchDist0 = S.baseDist;
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2) {
      const pts = [...pointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchStart > 0) {
        S.baseDist = Math.min(40, Math.max(fitDistance(S.aspect) * 0.78, pinchDist0 * pinchStart / Math.max(d, 1)));
        dragMoved = 11;
      }
      return;
    }
    if (!dragging) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    dragMoved += Math.abs(dx) + Math.abs(dy);
    if (dragMoved > 6) {
      S.yaw -= dx * 0.006;
      S.pitch = Math.min(1.12, Math.max(-0.08, S.pitch + dy * 0.0045));
    }
  });

  function endPointer(e) {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size === 0) {
      const wasDrag = dragMoved > 6 || (performance.now() - downT) > 700;
      dragging = false;
      if (!wasDrag) handleTap(e);
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); dragging = false; });

  function handleTap(e) {
    const [nx, ny] = ndcFromEvent(e);
    const asp = S.aspect;
    const dx = (nx - S.starSX) * asp, dy = ny - S.starSY;
    if (dx * dx + dy * dy < 0.0055) {
      toggleLight();
      return;
    }
    showCue('fire');
    S.pending.push([nx, ny]);
  }

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (S.intro) return;
    const fit = fitDistance(S.aspect);
    // 滚轮向上（deltaY < 0）= 拉近，和原版 pygame 的滚轮方向一致
    S.baseDist = Math.min(40, Math.max(fit * 0.78, S.baseDist + e.deltaY * 0.012));
  }, { passive: false });

  /* ================= 按钮 ================= */
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toastEl.classList.remove('show'), 1600);
  }

  /* ---------- 生成中提示（复用载入层，半透明） ---------- */
  const busyEl = document.getElementById('busy');
  const busyText = document.getElementById('busy-text');
  const busyBar = document.getElementById('busy-bar');
  function showBusy(text) {
    busyText.textContent = text;
    busyBar.style.width = '0%';
    busyEl.classList.add('show');
  }
  function busyProgress(p, label) {
    busyBar.style.width = Math.round(p * 100) + '%';
    if (label) busyText.textContent = label;
  }
  function hideBusy() { busyEl.classList.remove('show'); }
  const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

  /* ---------- 画质切换：默认中；选“高”时才生成 ---------- */
  function updateQualityUI() {
    document.querySelectorAll('#quality button').forEach((b) => {
      b.classList.toggle('on', b.dataset.q === S.quality);
    });
  }

  async function applyQuality(level) {
    if (S.busy || level === S.quality || !QC[level]) return;
    const q = QC[level];
    S.busy = true;
    showBusy('正在生成「' + QC_LABEL[level] + '」画质粒子…');
    await nextFrame();
    try {
      const data = await buildScene(q, (p, label) => busyProgress(p, label));
      sceneData = data;
      particleCount = data.length / 10;
      buildParticleVAO();
      S.buildScale = q;
      S.keep = 1.0;
      S.quality = level;
      updateQualityUI();
      toast('画质：' + QC_LABEL[level] + ' · ' + (particleCount / 1000).toFixed(0) + 'k 粒子');
    } catch (err) {
      console.error(err);
      toast('切换画质失败');
    } finally {
      S.busy = false;
      hideBusy();
    }
  }

  /* ---------- 礼物盒 + 铃铛：默认不生成，开启时才建缓冲 ---------- */
  let extrasVAO = null, extrasBuf = null, extrasCount = 0, extrasBuilt = false;

  async function ensureExtras() {
    if (extrasBuilt) return;
    showBusy('正在生成礼物盒与铃铛…');
    await nextFrame();
    const qe = isMobile ? 0.55 : 1.0;
    const data = buildExtras(qe, true, true);
    if (extrasVAO) gl.deleteVertexArray(extrasVAO);
    if (extrasBuf) gl.deleteBuffer(extrasBuf);
    extrasBuf = gl.createBuffer();
    extrasVAO = makeParticleVAO(extrasBuf, data);
    extrasCount = data.length / 10;
    extrasBuilt = true;
    hideBusy();
  }

  async function togglePart(part) {
    showCue(part);
    if (part === 'gifts') S.giftsOn = !S.giftsOn;
    else S.bellsOn = !S.bellsOn;
    if ((S.giftsOn || S.bellsOn) && !extrasBuilt) await ensureExtras();
    document.getElementById('btn-gift').classList.toggle('on', S.giftsOn);
    document.getElementById('btn-bell').classList.toggle('on', S.bellsOn);
    toast(part === 'gifts'
      ? (S.giftsOn ? '礼物盒：显示' : '礼物盒：隐藏')
      : (S.bellsOn ? '铃铛：显示' : '铃铛：隐藏'));
  }

  const hint = document.getElementById('hint');
  let showHint = true;
  snowHeart.addEventListener('click', () => {
    if (!S.intro || snowHeart.hidden) return;
    S.crystalLit = true;
    snowHeart.hidden = true;
  });
  // 夜空中的代码只展示已播到的部分。连续追加片段，场景变化时不跳页。
  const scoreLines = document.getElementById('score-lines');
  const followButton = document.getElementById('score-follow');
  const chapters = new Map();
  let following = true, scoreTick = 0, lastKey = '', lastIndex = -1, lineNo = 0;
  let cue = '', cueStart = 0;

  function addChapter(key, name, source, start, length) {
    const lines = String(source).trim().split('\n');
    const first = start ? Math.max(0, lines.findIndex(line => line.includes(start))) : 0;
    const rows = lines.slice(first, first+length).filter(line => line.trim())
      .map(line => line.replace(/^ +/, spaces => ' '.repeat(Math.ceil(spaces.length/2))));
    const file = ['orbit','meteor','fire'].includes(key) ? 'app.js' :
                 ['pine','gifts','bells'].includes(key) ? 'scene.js' : 'shaders.js';
    chapters.set(key, {name, file, rows});
  }

  function buildScore() {
    addChapter('frost', '六瓣冰晶', VS_FROST, 'vec2 facet', 19);
    addChapter('rise', '星光盘旋', INTRO_PATH, null, 12);
    addChapter('star', '树顶亮星', FS_STAR, 'vec3 emission', 15);
    addChapter('greeting', '星光成字', VS_PARTICLE, 'vec2 weaveGreeting', 18);
    addChapter('sky', '冬夜星空', FS_SKY, 'float starfield', 8);
    addChapter('pine', '七圈丝带', helixPath + '\n' + buildSilkRibbon, null, 16);
    addChapter('santa', '驯鹿雪橇', VS_SLEIGH, 'vec2 route', 31);
    addChapter('aurora', '极光流动', FS_PANO, 'vec3 strand', 15);
    addChapter('orbit', '环绕镜头', buildCamera, null, 13);
    addChapter('flow', '流光丝带', RIBBON_FLOW, null, 14);
    addChapter('meteor', '流星划过', spawnMeteor, null, 16);
    addChapter('gifts', '树下礼物', buildGiftCluster, null, 14);
    addChapter('bells', '金色铃铛', makeBellPoints, null, 14);
    addChapter('fire', '夜空烟花', volley, null, 10);
    addChapter('light', '星光辉映', FS_COMPOSITE, 'void main', 16);
  }

  function setFollowing(on) {
    following = on;
    score.classList.toggle('paused', !on);
    followButton.setAttribute('aria-pressed', String(!on));
    followButton.title = on ? '暂停跟随' : '继续跟随';
    followButton.setAttribute('aria-label', followButton.title);
    scoreLines.tabIndex = on ? -1 : 0;
    if (on) scoreTick = 0;
    scoreLines.scrollTop = scoreLines.scrollHeight;
  }
  function resetScore() {
    scoreLines.replaceChildren();
    lastKey = '';
    lastIndex = -1;
    lineNo = 0;
    setFollowing(true);
  }
  function toggleScore() {
    if (score.hidden && !chapters.size) buildScore();
    score.hidden = !score.hidden;
    codeButton.classList.toggle('on', !score.hidden);
    codeButton.setAttribute('aria-expanded', String(!score.hidden));
    codeButton.title = score.hidden ? '打开左侧程序列' : '关闭左侧程序列';
    hint.classList.remove('show');
    resetScore();
  }
  codeButton.addEventListener('click', toggleScore);
  followButton.addEventListener('click', () => setFollowing(!following));

  function showCue(key) {
    if (!score.hidden) { cue = key; cueStart = S.elapsed; }
  }
  function appendScore(text, heading = false) {
    const row = document.createElement('div');
    if (heading) row.className = 'chapter';
    row.dataset.no = String(++lineNo).padStart(2,'0');
    row.textContent = text;
    scoreLines.append(row);
    if (scoreLines.childElementCount > 100) scoreLines.firstElementChild.remove();
  }
  function updateScore() {
    if (!following || S.elapsed < scoreTick) return;
    scoreTick = S.elapsed + .12;
    const f = S.flight;
    let key, progress;
    if (S.intro) {
      const t = S.uIntro;
      key = t < .21 ? 'frost' : t < .80 ? 'rise' : 'star';
      progress = t < .21 ? t/.21 : t < .80 ? (t-.21)/.59 : (t-.80)/.20;
    } else if (cue && S.elapsed - cueStart < 3.6) {
      key = cue; progress = (S.elapsed - cueStart)/3.6;
    } else if (S.textTravel > 0 && S.textTravel < 1) {
      key = 'greeting'; progress = S.textTravel;
    } else if (f.enabled && f.age >= 0) {
      key = 'santa'; progress = f.age/f.duration;
    } else {
      const sequence = ['sky','pine','aurora','orbit','light'];
      const phase = S.elapsed/6;
      key = sequence[Math.floor(phase) % sequence.length];
      progress = phase % 1;
    }
    const {name, file, rows} = chapters.get(key);
    const index = Math.min(rows.length-1,Math.floor(progress*rows.length));
    if (key === lastKey && index === lastIndex) return;
    if (key !== lastKey || index < lastIndex) {
      followButton.textContent = file;
      score.dataset.scene = name;
      appendScore('// ' + name, true);
      lastKey = key;
      lastIndex = Math.max(-1,index-9);
    }
    while (lastIndex < index) appendScore(rows[++lastIndex]);
    scoreLines.scrollTo({top: scoreLines.scrollHeight, behavior: reducedMotion ? 'instant' : 'smooth'});
  }

  function finishIntro() {
    snowHeart.hidden = true;
    S.intro = false;
    S.uIntro = S.uFade = 1;
    S.uFlash = 0;
    document.body.classList.remove('opening');
    if (showHint) {
      showHint = false;
      hint.classList.add('show');
      setTimeout(() => hint.classList.remove('show'), 6200);
    }
  }
  document.getElementById('skip').addEventListener('click', finishIntro);

  function replayIntro() {
    cue = '';
    if (!score.hidden) resetScore();
    hint.classList.remove('show');
    toastEl.classList.remove('show');
    document.getElementById('help').classList.remove('open');
    tuneEl.classList.remove('show');
    tuneBtn.classList.remove('on');
    document.body.classList.add('opening');
    pointers.clear();
    dragging = false;
    S.crystalLit = false;
    snowHeart.hidden = true;
    S.pitch = CAM_PITCH;
    S.baseDist = CAM_DIST;
    S.intro = true;
    S.introT = 0;
    S.sleighDust.length = 0;
    if (S.flight.enabled) setFlight(true, 4);
    S.launch = null;
    S.flowProgress = S.flowOn ? 1 : 0;
    S.pending.length = S.queue.length = 0;
    fw.rockets.length = 0;
    fw.duets.length = 0;
    fw.life.fill(0);
    METEORS.list.length = 0;
    M_SPARK.life.fill(0);
    M_SPARK.count = 0;
    METEORS.next = 3;
  }

  document.querySelectorAll('#quality button').forEach((b) => {
    b.addEventListener('click', (e) => { e.stopPropagation(); applyQuality(b.dataset.q); });
  });
  document.getElementById('btn-gift').addEventListener('click', (e) => {
    e.stopPropagation(); togglePart('gifts');
  });
  document.getElementById('btn-bell').addEventListener('click', (e) => {
    e.stopPropagation(); togglePart('bells');
  });
  document.getElementById('btn-replay').addEventListener('click', (e) => {
    e.stopPropagation(); replayIntro();
  });

  const flowButton = document.getElementById('btn-flow');
  flowButton.addEventListener('click', () => {
    if (S.intro) return;
    S.flowOn = !S.flowOn;
    showCue(S.flowOn ? 'flow' : 'pine');
    S.launch = null;
    if (S.flowOn && !reducedMotion && S.flowProgress===0 && Math.abs(S.starSY)<1) {
      const icon = flowButton.querySelector('.plus-star').getBoundingClientRect();
      const [x,y] = ndcFromEvent({clientX:icon.left+icon.width/2,clientY:icon.top+icon.height/2});
      S.launch = { x, y, age: 0 };
    }
    flowButton.setAttribute('aria-pressed', String(S.flowOn));
    flowButton.title = S.flowOn ? '关闭流光丝带' : '开启流光丝带';
  });

  // 清屏：把底栏 / 右上角 / 提示都收起来，只看画面
  function toggleClean(force) {
    const btn = document.getElementById('btn-clean');
    const hide = (force === undefined) ? !document.body.classList.contains('ui-hidden') : force;
    document.body.classList.toggle('ui-hidden', hide);
    btn.textContent = hide ? '⬆' : '⬇';
    btn.title = hide ? '显示按钮' : '清屏（隐藏所有按钮）';
  }
  document.getElementById('btn-clean').addEventListener('click', (e) => {
    e.stopPropagation(); toggleClean();
  });
  document.getElementById('btn-meteor').addEventListener('click', (e) => {
    e.stopPropagation();
    S.meteors = !S.meteors;
    showCue('meteor');
    e.currentTarget.classList.toggle('on', S.meteors);
    if (S.meteors) METEORS.next = 0.25;
    toast(S.meteors ? '流星：开' : '流星：关');
  });

  /* ---------- 曝光 / 辉光滑杆 ---------- */
  const tuneEl = document.getElementById('tune');
  const tuneBtn = document.getElementById('btn-tune');
  const expoInput = document.getElementById('expo');
  const bloomInput = document.getElementById('bloom');
  const expoOut = document.getElementById('expo-val');
  const bloomOut = document.getElementById('bloom-val');

  function syncTuneInputs() {
    expoInput.value = S.exposure.toFixed(2);
    expoOut.textContent = S.exposure.toFixed(2);
    bloomInput.value = S.bloom.toFixed(2);
    bloomOut.textContent = S.bloom.toFixed(2);
  }
  function setExposure(v) {
    S.exposure = Math.min(1.5, Math.max(0.2, v));
    syncTuneInputs();
  }
  function setBloom(v) {
    S.bloom = Math.min(1, Math.max(0, v));
    syncTuneInputs();
  }
  expoInput.addEventListener('input', () => {
    S.exposure = parseFloat(expoInput.value);
    expoOut.textContent = S.exposure.toFixed(2);
  });
  bloomInput.addEventListener('input', () => {
    S.bloom = parseFloat(bloomInput.value);
    bloomOut.textContent = S.bloom.toFixed(2);
  });
  tuneBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = tuneEl.classList.toggle('show');
    tuneBtn.classList.toggle('on', open);
    if (open) syncTuneInputs();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!tuneEl.classList.contains('show')) return;
    if (tuneEl.contains(e.target) || tuneBtn.contains(e.target)) return;
    tuneEl.classList.remove('show');
    tuneBtn.classList.remove('on');
  });

  function toggleLight() {
    showCue('light');
    setExposure(S.exposure < 0.5 ? 0.90 : 0.36);
    toast(S.exposure < 0.5 ? '暗场灯光' : '正常灯光');
  }
  function volley() {
    showCue('fire');
    const n = 5;
    const wide = S.aspect < 0.85 ? 0.46 : 0.72;
    for (let i = 0; i < n; i++) {
      const fx = -wide + 2 * wide * (i / (n - 1)) + fwRng.u(-0.06, 0.06);
      const fy = 0.18 + fwRng.u(-0.08, 0.16);
      S.queue.push({ t: 0.06 * i + fwRng.u(0, 0.08), n: [fx, fy, false] });
    }
    toast('齐射烟花');
  }
  function randomShot() {
    S.pending.push([fwRng.u(-0.55, 0.55), fwRng.u(-0.10, 0.45)]);
  }

  document.getElementById('btn-fire').addEventListener('click', (e) => { e.stopPropagation(); volley(); });
  document.getElementById('btn-auto').addEventListener('click', (e) => {
    showCue('orbit');
    e.stopPropagation(); S.auto = !S.auto;
    e.currentTarget.classList.toggle('on', S.auto);
    toast(S.auto ? '自动旋转：开' : '自动旋转：关');
  });
  document.getElementById('btn-light').addEventListener('click', (e) => { e.stopPropagation(); toggleLight(); });
  document.getElementById('btn-shot').addEventListener('click', (e) => { e.stopPropagation(); wantShot = true; });
  document.getElementById('btn-full').addEventListener('click', (e) => { e.stopPropagation(); toggleFullscreen(); });
  document.getElementById('btn-help').addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('help').classList.toggle('open');
  });
  document.getElementById('help-close').addEventListener('click', () => document.getElementById('help').classList.remove('open'));
  document.getElementById('help').addEventListener('click', (e) => { if (e.target.id === 'help') e.currentTarget.classList.remove('open'); });

  function toggleFullscreen() {
    const d = document;
    if (!d.documentElement.requestFullscreen && !d.documentElement.webkitRequestFullscreen) {
      toast('iPhone 请点 Safari 底部分享 → 添加到主屏幕');
      return;
    }
    if (!d.fullscreenElement) {
      const el = d.documentElement;
      (el.requestFullscreen || el.webkitRequestFullscreen || function () {}).call(el);
    } else {
      (d.exitFullscreen || d.webkitExitFullscreen || function () {}).call(d);
    }
  }

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === ' ' && (e.target instanceof HTMLButtonElement || e.target === scoreLines)) return;
    if (k === 'escape' && !score.hidden && !document.getElementById('help').classList.contains('open')) {
      codeButton.click();
      return;
    }
    if (S.intro) return;
    if (k === ' ') { document.getElementById('btn-auto').click(); e.preventDefault(); }
    else if (k === 'i') replayIntro();
    else if (k === 'l') toggleLight();
    else if (k === 'f') randomShot();
    else if (k === 'g') togglePart('gifts');
    else if (k === 'b') togglePart('bells');
    else if (k === 'h') toggleClean();
    else if (k === 'm') document.getElementById('btn-meteor').click();
    else if (k === 'v') volley();
    else if (k === 'r') { S.yaw = CAM_YAW; S.pitch = CAM_PITCH; S.baseDist = CAM_DIST; }
    else if (k === 's') wantShot = true;
    else if (k === 'f11') { toggleFullscreen(); e.preventDefault(); }
    else if (k === '-' || k === '_') setExposure(S.exposure - 0.08);
    else if (k === '=' || k === '+') setExposure(S.exposure + 0.08);
    else if (k === '[') setBloom(S.bloom - 0.06);
    else if (k === ']') setBloom(S.bloom + 0.06);
  });

  window.addEventListener('resize', () => { pendingResize = true; });
  window.addEventListener('orientationchange', () => setTimeout(() => { pendingResize = true; }, 250));
  document.addEventListener('visibilitychange', () => { lastNow = 0; });

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    S.running = false;
    // 显存被回收（常见于低内存手机）：静默重载一次；短时间内再次丢失则提示手动刷新
    try {
      const last = parseInt(sessionStorage.getItem('ct_lost_at') || '0', 10);
      const now = Date.now();
      sessionStorage.setItem('ct_lost_at', String(now));
      if (now - last > 60000) {
        toast('图形上下文丢失，正在重新载入…');
        setTimeout(() => location.reload(), 900);
        return;
      }
    } catch (_) { /* file:// 下 sessionStorage 可能不可用 */ }
    toast('图形上下文丢失，请刷新页面');
  });

  /* ================= 启动 ================= */
  async function boot() {
    initGL();

    // 默认「中」画质；「高」只在用户选择时才生成
    const params = new URLSearchParams(location.search);
    const qParam = parseFloat(params.get('q'));
    let q = QC.medium;
    S.quality = 'medium';
    if (isFinite(qParam) && qParam > 0.2 && qParam <= 1.8) {
      q = qParam;
      S.quality = q <= 0.7 ? 'low' : (q >= 1.25 ? 'high' : 'medium');
    }
    S.buildScale = q;
    // 手机先保留 ~78% 粒子，帧率够就自动加满，避免第一眼的卡顿
    S.keep = isMobile ? 0.78 : 1.0;
    if (isMobile) S.qScale = 0.9;
    updateQualityUI();

    // 手机/高分屏：字样点阵数量与像素尺寸同步放大，避免“点太粗、字太稀”
    const estH = (forceH > 0 ? forceH : window.innerHeight) *
                 (forceDpr > 0 ? forceDpr : Math.min(window.devicePixelRatio || 1, 2));
    window.__dpiScale = Math.min(2.4, Math.max(1, estH / 800));

    sceneData = await buildScene(q, (p, label) => {
      loadingBar.style.width = Math.round(p * 100) + '%';
      loadingText.textContent = label + ' · ' + Math.round(p * 100) + '%';
    });
    particleCount = sceneData.length / 10;

    buildParticleVAO();
    ribbonObj = buildRibbon();
    cylObj = buildCylinder();

    resize();
    loadingBar.style.width = '100%';
    loadingText.textContent = '星光已就绪';
    loading.classList.add('done');
    setTimeout(() => { loading.style.display = 'none'; }, 700);
    if (reducedMotion) S.introT = CRYSTAL_TIME;

    window.__ct = { S, gl, get count() { return particleCount; }, fw, useHDR, maxPoint };
    if (devParams.get('stats') === '1') {
      const el = document.createElement('div');
      el.id = 'stats';
      el.style.cssText = 'position:fixed;left:8px;top:8px;z-index:60;font:11px/1.5 monospace;color:#8fe;background:rgba(0,0,0,.5);padding:4px 8px;border-radius:6px;white-space:pre';
      document.body.appendChild(el);
      statsEl = el;
    }
    requestAnimationFrame(frame);
  }

  boot().catch((err) => {
    console.error(err);
    loadingText.textContent = '初始化失败：' + err.message;
    loadingBar.style.background = '#b33';
  });

})();
