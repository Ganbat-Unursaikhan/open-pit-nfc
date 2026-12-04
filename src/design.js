// Schematics walk-through: the six schematic sheets of op ashig.dwg, each rebuilt in 3D from its own plan and section.
// The camera is tied to the scroll position: each card has a view, and between two cards the camera glides from one
// view to the next as far as the page has been scrolled, easing after the scroll so small movements follow smoothly.
// Between chapters the scene dips to the paper colour and the next sheet comes in.
import {
  ACESFilmicToneMapping, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, DirectionalLight, DoubleSide,
  Float32BufferAttribute, Fog, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFSoftShadowMap,
  PerspectiveCamera, PlaneGeometry, Plane, Scene, SRGBColorSpace, Vector3, WebGLRenderer, CylinderGeometry, BoxGeometry, Points,
  PointsMaterial,
} from 'three';
import { t, translateDom, translateHead, langSwitch } from './i18n.js';
import { MAT, makeTruck, makeShovel, SHOVEL_POSE, makeDozer, makeGrader, makeLV, makeDragline, orientRope } from './machines.js';

const $ = (id) => document.getElementById(id);
const D2R = Math.PI / 180;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sstep = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const mobile = window.matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 600;
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const TEX = mobile ? 1536 : 2048;

// ------------------------------------------------------------------ geometry helpers (plan metres -> 3D)
// Each chapter maps its sheet's plan point (x, y) to 3D (x - ox, h, oy - y): north on the sheet is -z.
function polyDist(p, pts) {          // distance to a polyline and the side (+1 right of the walking direction, -1 left)
  let best = Infinity, side = 1;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    const t = clamp(((p[0] - ax) * dx + (p[1] - ay) * dy) / l2, 0, 1);
    const qx = ax + dx * t, qy = ay + dy * t, d = Math.hypot(p[0] - qx, p[1] - qy);
    if (d < best) { best = d; side = (dx * (p[1] - ay) - dy * (p[0] - ax)) < 0 ? 1 : -1; }
  }
  return { d: best, side };
}
function profileAt(pts, x) {         // y of a polyline profile (sorted by x) at x
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    if (x <= bx) return bx === ax ? by : ay + ((x - ax) / (bx - ax)) * (by - ay);
  }
  return pts[pts.length - 1][1];
}
// Widen the flat top of the pad under x = cx to cx ± half, keeping its height and the slopes of its two sides;
// each side runs down until it meets the next line of the profile (the cut wall on the left, the spoil on the right).
// Returns the new profile; .pad = [top, left foot x, right foot x].
const PAD_HALF = 20;
function widenPad(P, cx, half) {
  const i = P.findIndex((p, k) => k > 1 && k < P.length - 3 && p[0] <= cx && P[k + 1][0] >= cx);
  const top = (P[i][1] + P[i + 1][1]) / 2;
  const sL = (P[i][1] - P[i - 1][1]) / (P[i][0] - P[i - 1][0]), sR = (P[i + 1][1] - P[i + 2][1]) / (P[i + 2][0] - P[i + 1][0]);
  // where y = top - s * |x - x0| meets the line through a and b
  const meet = (x0, s, dirn, [ax, ay], [bx, by]) => {
    const m = (by - ay) / (bx - ax);                     // y = ay + m (x - ax);  y = top + dirn * s * (x - x0)
    const x = (top - dirn * s * x0 - ay + m * ax) / (m - dirn * s);
    return [x, ay + m * (x - ax)];
  };
  const L = [cx - half, top], R = [cx + half, top];
  const footL = meet(L[0], sL, 1, P[i - 2], P[i - 1]), footR = meet(R[0], sR, -1, P[i + 2], P[i + 3]);
  const out = [...P.slice(0, i - 1), footL, L, R, footR, ...P.slice(i + 3)];
  out.pad = [top, footL[0], footR[0]];
  return out;
}
const col = (hex) => { const c = new Color(hex); return [c.r, c.g, c.b]; };
const PAL = {
  floor: col(0xd6c4a2), bench: col(0xc9b089), rock: col(0xb59872), blasted: col(0xb87c4f), road: col(0xbdb4a4), roadDark: col(0x9f978a),
  bund: col(0xa98b67), spoil: col(0x9c8a72), pad: col(0x8f7a60), coal: col(0x1d1e22), wall: col(0x8a7558), base: col(0x5d4e3d), lower: col(0xbfa780),
  dump: col(0xb8a385), graded: col(0x8f877b), cut: col(0xd9c49a),
};
PAL.spoil = col(0xa39886); PAL.pad = col(0x86745c);

// Terrain block: heightfield over the plan box with walls down to a base, like a museum model.
// h(x, y) elevation in metres, c(x, y, h) colour; uv maps the plan box onto the drawing texture.
function terrain({ box, res, h, c, ox, oy, base, wall }) {
  const [x0, y0, x1, y1] = box;
  const nx = Math.max(2, Math.round((x1 - x0) / res)), ny = Math.max(2, Math.round((y1 - y0) / res));
  const pos = [], colr = [], uv = [], idx = [];
  const H = new Float32Array((nx + 1) * (ny + 1));
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = x0 + ((x1 - x0) * i) / nx, y = y0 + ((y1 - y0) * j) / ny, z = h(x, y);
      H[j * (nx + 1) + i] = z;
      pos.push(x - ox, z, oy - y);
      colr.push(...c(x, y, z));
      uv.push((x - x0) / (x1 - x0), (y - y0) / (y1 - y0));
    }
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, d = a + nx + 1, e = d + 1;
    idx.push(a, b, d, b, e, d);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(colr, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // walls: four sides from the edge heights down to the base, coloured by depth (wall(x, y, z) -> colour)
  const wp = [], wc = [], wi = [];
  const edge = (a, b, n) => Array.from({ length: n + 1 }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  const sides = [edge([x0, y0], [x1, y0], nx), edge([x1, y0], [x1, y1], ny), edge([x1, y1], [x0, y1], nx), edge([x0, y1], [x0, y0], ny)];
  for (const pts of sides) {
    const cols = [];
    for (const [x, y] of pts) {
      const top = h(x, y);
      const steps = 12;
      const colStart = wp.length / 3;
      for (let k = 0; k <= steps; k++) {
        const z = top - ((top - base) * k) / steps;
        wp.push(x - ox, z, oy - y);
        wc.push(...wall(x, y, z));
      }
      cols.push(colStart);
    }
    for (let i = 0; i < cols.length - 1; i++) for (let k = 0; k < 12; k++) {
      const a = cols[i] + k, b = cols[i + 1] + k;
      wi.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const wg = new BufferGeometry();
  wg.setAttribute('position', new Float32BufferAttribute(wp, 3));
  wg.setAttribute('color', new Float32BufferAttribute(wc, 3));
  wg.setIndex(wi);
  wg.computeVertexNormals();
  return { top: g, walls: wg, H, nx, ny };
}

// ------------------------------------------------------------------ drawing textures (from the sheet SVGs)
const svgCache = new Map();
async function sheetText(url) {
  if (!svgCache.has(url)) svgCache.set(url, fetch(url).then((r) => r.text()));
  return svgCache.get(url);
}
// Render a region (sheet metres, y up) of a sheet to a canvas. paper: background fill (null = transparent).
async function sheetCanvas(ch, box, { px = TEX, paper = '#ffffff', stroke = 2.2 } = {}) {
  const src = await sheetText(ch.sheet);
  const [W, H] = ch.size;
  const [x0, y0, x1, y1] = box;
  const w = x1 - x0, h = y1 - y0;
  const cw = Math.round(w >= h ? px : (px * w) / h), chh = Math.round(w >= h ? (px * h) / w : px);
  let svg = src.replace(/viewBox="[^"]*"/, `viewBox="${x0} ${H - y1} ${w} ${h}" width="${cw}" height="${chh}"`)
    .replace(/stroke-width="1\.1"/g, `stroke-width="${stroke}"`);
  svg = svg.replace(/<rect width="[^"]*" height="[^"]*" fill="#ffffff"\/>/, '');
  const img = new Image();
  img.decoding = 'async';
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
  const c = document.createElement('canvas');
  c.width = cw; c.height = chh;
  const g = c.getContext('2d');
  if (paper) { g.fillStyle = paper; g.fillRect(0, 0, cw, chh); }
  g.drawImage(img, 0, 0, cw, chh);
  URL.revokeObjectURL(url);
  return c;
}
function canvasTexture(c, renderer) {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}

// ------------------------------------------------------------------ paths for moving machines
// A path of plan points; at(s) gives the position and heading (radians from +x, anticlockwise in plan).
function makePath(pts, closed = false) {
  const curve = new CatmullRomCurve3(pts.map(([x, y]) => new Vector3(x, y, 0)), closed, 'centripetal');
  const len = curve.getLength();
  return {
    len,
    at(s) {
      const u = clamp(s / len, 0, 1);
      const p = curve.getPointAt(u), t = curve.getTangentAt(u);
      return { x: p.x, y: p.y, a: Math.atan2(t.y, t.x) };
    },
  };
}

// ------------------------------------------------------------------ the tour
class Tour {
  constructor(canvas, data) {
    this.data = data;
    this.canvas = canvas;
    const r = (this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
    r.outputColorSpace = SRGBColorSpace;
    r.toneMapping = ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFSoftShadowMap;
    r.localClippingEnabled = true;
    this.scene = new Scene();
    this.scene.background = new Color(0xe4ded3);
    this.scene.fog = new Fog(0xe4ded3, 600, 2400);
    this.camera = new PerspectiveCamera(32, 1, 1, 6000);
    const hemi = new HemisphereLight(0xf3f1ea, 0x6d5c48, 1.35);
    const sun = (this.sun = new DirectionalLight(0xfff1dc, 2.4));
    sun.castShadow = true;
    sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.6;
    this.scene.add(hemi, sun, sun.target);
    this.chapters = data.chapters.map((c, i) => ({ data: c, i, built: null }));
    this.cur = -1;
    this.p = 0;                                   // scroll position inside the chapter, in steps (1.5 = halfway from card 2 to 3)
    this.fade = 0;                                // 0..1 dip between chapters
    this.want = null;                             // the view the scroll asks for
    this.cam = { target: new Vector3(), dir: new Vector3(0, 0.5, 1).normalize(), dist: 600, fov: 32 };
    this.camPos = new Vector3(0, 300, 600);
    this.camTarget = new Vector3();
    this.pointer = { x: 0, y: 0, sx: 0, sy: 0 };
    if (window.matchMedia('(pointer: fine)').matches && !reduced) {
      window.addEventListener('pointermove', (e) => { this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1; this.pointer.y = (e.clientY / window.innerHeight) * 2 - 1; }, { passive: true });
    }
    this.time = 0;
    this.last = 0;
    this.loop = this.loop.bind(this);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    requestAnimationFrame(this.loop);
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    // a window with no size yet (hidden pane, background frame) would give the camera NaN numbers:
    // wait for a real size before framing or drawing anything
    this.blank = !(w > 1 && h > 1);
    if (this.blank) { this.free = this.free || { w: 1, h: 1, W: 1, H: 1 }; return; }
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // wide screens: the text column covers the right part, so frame the model in the left part;
    // phones: the text cards cover the lower part, so frame it in the upper part
    const off = window.innerWidth >= 900 ? Math.min(470, w * 0.36) / 2 : 0;
    const offY = window.innerWidth < 900 ? h * 0.17 : 0;
    this.camera.setViewOffset(w, h, off, offY, w, h);
    this.free = { w: w - 2 * off, h: h - 2 * offY, W: w, H: h };
    this.camera.updateProjectionMatrix();
    // the views fit the free part of the screen, so they change with its size
    for (const ch of this.chapters) if (ch.built) ch.built.views = null;
    if (this.cur >= 0) this.setScroll(this.cur, this.p, this.fade, true);
  }

  build(k) {
    const ch = this.chapters[k];
    if (!ch.built) {
      ch.built = BUILD[ch.data.id](ch.data, this);
      ch.built.group.visible = false;
      this.scene.add(ch.built.group);
      this.loadTextures(ch);
    }
    return ch.built;
  }

  async loadTextures(ch) {
    const b = ch.built, d = ch.data;
    try {
      if (b.planMat && d.plan) {
        const c = await sheetCanvas(d, d.plan.box, { stroke: 2.6 });
        b.planMat.map = canvasTexture(c, this.renderer); b.planMat.needsUpdate = true;
      }
      if (b.board && d.section) {
        const c = await sheetCanvas(d, d.section.box, { paper: 'rgba(255,255,255,0.86)', stroke: 2.0 });
        b.board.material.map = canvasTexture(c, this.renderer); b.board.material.needsUpdate = true;
      }
    } catch (e) { console.warn('drawing texture', e); }
  }

  setFov(f) { if (Math.abs(this.camera.fov - f) > 1e-3) { this.camera.fov = f; this.camera.updateProjectionMatrix(); } }

  // frame a box of the chapter (3D points) from a direction; returns camera position/target
  view(b, { target, dir, fit, elev }) {
    const t = new Vector3(...target);
    const d = new Vector3(...dir).normalize();
    // fit [width, height] into the part of the screen the text does not cover
    const F = this.free, tv = Math.tan((32 * D2R) / 2);
    const tvF = tv * (F.h / F.H), thF = tv * (F.W / F.H) * (F.w / F.W);
    const dist = Math.max((fit[1] / 2) / tvF, (fit[0] / 2) / thF) * 1.06;
    return { pos: t.clone().addScaledVector(d, dist), target: t, elev };
  }

  // a page with other 3D scenes (the tag pages) stops this one while it is out of view
  pause(on) {
    if (on === this.paused) return;
    this.paused = on;
    if (on) this.canvas.style.opacity = '0';
    else { this.last = 0; this.canvas.style.opacity = ''; }
  }

  // switch the scene to chapter k (its model, light, clipping); textures of far chapters are dropped
  enter(k) {
    for (const [i, ch] of this.chapters.entries()) {
      if (ch.built) ch.built.group.visible = i === k;
    }
    this.cur = k;
    const b = this.build(k);
    b.group.visible = true;
    this.renderer.clippingPlanes = b.clip || [];
    const s = b.sun || [160, 260, 140];
    this.sun.position.set(...s);
    this.sun.target.position.set(0, 0, 0);
    const sc = this.sun.shadow.camera;
    const R = b.shadowR || 160;
    Object.assign(sc, { left: -R, right: R, top: R, bottom: -R, near: 10, far: 1200 });
    sc.updateProjectionMatrix();
    // drop textures of chapters far from here (phones have little GPU memory)
    for (const ch of this.chapters) {
      if (!ch.built || Math.abs(ch.i - k) <= 1) continue;
      for (const m of [ch.built.planMat, ch.built.board?.material]) if (m?.map) { m.map.dispose(); m.map = null; m.needsUpdate = true; }
      ch.texDropped = true;
    }
    if (this.chapters[k].texDropped) { this.chapters[k].texDropped = false; this.loadTextures(this.chapters[k]); }
    // build the next chapter while the visitor reads, so scrolling on does not stall
    const nxt = this.chapters[k + 1];
    if (nxt && !nxt.built) (window.requestIdleCallback || ((f) => setTimeout(f, 400)))(() => { if (!nxt.built) this.build(k + 1); });
  }

  // one view per card, as target + direction + distance, so the camera can swing between them
  computeViews(b) {
    b.views = b.steps.map((f) => {
      const v = f(this), off = v.pos.clone().sub(v.target);
      return { target: v.target.clone(), dir: off.clone().normalize(), dist: off.length(), fov: v.fov || 32 };
    });
    b.scrub?.(b.p ?? 0, true);                    // the views may have moved things (the sight chapter's road): put them back
  }

  // the page tells the tour where the reader is: chapter k, position p in steps, fade 0..1 between chapters
  setScroll(k, p, fade, snap = false) {
    if (this.blank) return;
    if (reduced) { p = Math.round(p); fade = 0; }
    if (k !== this.cur) { this.enter(k); snap = true; }
    const b = this.chapters[k].built;
    if (!b.views) this.computeViews(b);
    const n = b.views.length;
    p = clamp(p, 0, n - 1);
    this.p = p; this.fade = fade;
    b.p = p; b.stepNow = Math.round(p);
    b.scrub?.(p);
    const i = Math.min(Math.floor(p), n - 1), j = Math.min(i + 1, n - 1), f = p - i;
    const A = b.views[i], B = b.views[j];
    const dir = A.dir.clone().lerp(B.dir, f);
    if (dir.lengthSq() < 1e-6) dir.copy(B.dir);
    this.want = {
      target: A.target.clone().lerp(B.target, f), dir: dir.normalize(),
      dist: Math.exp(lerp(Math.log(A.dist), Math.log(B.dist), f)), fov: lerp(A.fov, B.fov, f),
    };
    if (snap || reduced) {
      this.cam.target.copy(this.want.target); this.cam.dir.copy(this.want.dir); this.cam.dist = this.want.dist; this.cam.fov = this.want.fov;
    }
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    if (document.hidden || this.blank || this.paused) { this.last = 0; return; }
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    this.onFrame?.();                              // the page reads the scroll position and calls setScroll
    const c = this.cam, w = this.want;
    if (w) {
      // follow the scroll with a short ease, so a small scroll moves the camera a little and it glides there
      const k = reduced ? 1 : 1 - Math.exp(-dt * 5.5);
      c.target.lerp(w.target, k);
      c.dir.lerp(w.dir, k).normalize();
      c.dist = Math.exp(lerp(Math.log(c.dist), Math.log(w.dist), k));
      c.fov = lerp(c.fov, w.fov, k);
    }
    // between chapters the camera pulls back a little while the scene dips to the paper colour
    const dist = c.dist * (1 + 0.35 * this.fade);
    this.camTarget.copy(c.target);
    this.camPos.copy(c.target).addScaledVector(c.dir, dist);
    if (!reduced) {
      // a slow sway and, with a mouse, a slight lean toward the pointer: the scene never looks frozen
      const P = this.pointer;
      P.sx = lerp(P.sx, P.x, 1 - Math.exp(-dt * 3)); P.sy = lerp(P.sy, P.y, 1 - Math.exp(-dt * 3));
      const right = new Vector3().crossVectors(new Vector3(0, 1, 0), c.dir);
      if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
      right.normalize();
      const up = new Vector3().crossVectors(c.dir, right).normalize();
      const sway = Math.sin(now / 1000 * 0.21) * 0.012;
      this.camPos.addScaledVector(right, dist * (sway + P.sx * 0.03)).addScaledVector(up, dist * (-P.sy * 0.02));
    }
    this.setFov(c.fov);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
    this.canvas.style.opacity = this.fade > 0.001 ? (1 - this.fade).toFixed(3) : '';
    const ch = this.chapters[this.cur];
    if (ch?.built) {
      if (!reduced || ch.built.stepNow === 0) this.time += dt;
      ch.built.update?.(reduced ? 0 : dt, this.time);
      const b = ch.built.board;
      if (b) {
        // the section sheet stands in front at the first card and fades as the scroll moves on
        b.material.opacity = 1 - sstep(this.p);
        b.visible = b.material.opacity > 0.02;
      }
    }
    this.renderer.render(this.scene, this.camera);
  }
}

// a vertical sheet standing at the front edge of the model, showing section A-A
function board(d, ox, floorY, zFront) {
  const [x0, y0, x1, y1] = d.section.box;
  const m = new Mesh(new PlaneGeometry(x1 - x0, y1 - y0), new MeshBasicMaterial({ transparent: true, opacity: 1, depthWrite: false, side: DoubleSide, color: 0xffffff }));
  m.position.set((x0 + x1) / 2 - ox, (y0 + y1) / 2 - floorY, zFront);
  m.renderOrder = 5;
  return m;
}
function clipBox(x0, x1, z0, z1, m = 0.6) {   // keep machines inside the model's block (the section sheet stands just inside the front)
  return [new Plane(new Vector3(1, 0, 0), -(x0 - m)), new Plane(new Vector3(-1, 0, 0), x1 + m), new Plane(new Vector3(0, 0, 1), -(z0 - m)), new Plane(new Vector3(0, 0, -1), z1 + m)];
}
function addTerrain(group, t, map = true) {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true });
  const top = new Mesh(t.top, mat); top.receiveShadow = true; top.castShadow = true;
  const walls = new Mesh(t.walls, new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, side: DoubleSide }));
  walls.receiveShadow = false;          // double-sided walls would shade themselves in stripes
  group.add(top, walls);
  return map ? mat : null;
}
// place a machine at plan (x, y) with heading a (plan radians) on ground height hz
function place(obj, x, y, a, hz, ox, oy) { obj.position.set(x - ox, hz, oy - y); obj.rotation.y = a; }

// ------------------------------------------------------------------ chapters
const BUILD = {
  // 1. CAT 6040 face shovel and CAT 785C trucks at the bench
  face(d, tour) {
    const g = new Group();
    const B = d.bench, [fx0, fy0, fx1, fy1] = d.plan.frame;
    const box = [3, fy0, 62, fy1];
    const ox = (box[0] + box[2]) / 2, oy = (box[1] + box[3]) / 2;
    const tan = Math.tan(B.slopeDeg * D2R);
    const bund = (x) => {
      const [a, b] = B.bund, [ta, tb] = B.bundTop;
      if (x <= a || x >= b) return 0;
      if (x < ta) return B.bundHeight * (x - a) / (ta - a);
      if (x > tb) return B.bundHeight * (b - x) / (b - tb);
      return B.bundHeight;
    };
    const h = (x, y) => {
      if (x < B.lowerCrestX) return -Math.min(B.height, (B.lowerCrestX - x) * tan);
      const t = polyDist([x, y], B.toe);
      const up = t.side > 0 ? Math.min(B.height, t.d * tan) : 0;
      return up + bund(x);
    };
    const inBlast = (x, y) => x > 42 && y > 69.5;
    const c = (x, y, z) => (z < -0.5 ? PAL.lower : z > 9.5 ? (inBlast(x, y) ? PAL.blasted : PAL.bench) : z > 0.3 && bund(x) === 0 ? PAL.rock : bund(x) > 0 ? PAL.bund : PAL.floor);
    const wall = (x, y, z) => (z > 0 ? PAL.rock : z > -10 ? PAL.wall : PAL.base);
    const t = terrain({ box, res: mobile ? 0.6 : 0.45, h, c, ox, oy, base: -16, wall });
    const planMat = addTerrain(g, t);
    // machines: the shovel at its place on the plan, trucks along the drawn routes
    const sh = makeShovel();
    place(sh.g, d.excavator.center[0], d.excavator.center[1], 0, 0, ox, oy);
    g.add(sh.g);
    const yDig = Math.PI / 2;
    let yDump = Math.atan2(62.25 - d.excavator.center[1], 37.55 - d.excavator.center[0]);
    while (yDump - yDig > Math.PI) yDump -= 2 * Math.PI;
    while (yDump - yDig < -Math.PI) yDump += 2 * Math.PI;          // swing the short way, about 100 degrees
    const R = d.routes, T = d.trucks;
    const pos = (n) => T.find((q) => q.n === n);
    const p1 = pos(1), p2 = pos(2), p3 = pos(3), p4 = pos(4);
    // the passport's dead-end scheme: drive in to 1, round the 16 m turning circle to 2, back into 3, leave past 4
    const legs = [
      { path: makePath([[p1.c[0], p1.c[1] - 16], [p1.c[0], p1.c[1]]]), rev: false, v: 7 },
      { wait: 2.5 },
      { path: makePath([[p1.c[0], p1.c[1]], ...R.turn, [p2.c[0], p2.c[1]]]), rev: false, v: 6 },
      { wait: 1 },
      { path: makePath([[p2.c[0], p2.c[1]], ...R.reverse, [p3.c[0], p3.c[1] - 0.5]]), rev: true, v: 3.2 },
      { load: true },
      { path: makePath([[p3.c[0], p3.c[1] - 0.5], ...R.out, [p4.c[0], p4.c[1]], [p4.c[0] - 1.5, fy0 - 18]]), rev: false, v: 6.5 },
    ];
    const trucks = [0, 1].map(() => { const tk = makeTruck(); g.add(tk.g); return { tk, leg: 0, s: 0, w: 0, fill: 0 }; });
    trucks[1].leg = 5;                 // one truck starts in the loading place
    const SH = { t: 0, loading: null };
    const pose = (a, b, u) => { const P = SHOVEL_POSE; sh.boom.rotation.z = lerp(P[a][0], P[b][0], u); sh.stick.rotation.z = lerp(P[a][1], P[b][1], u); sh.bucket.rotation.z = lerp(P[a][2], P[b][2], u); };
    const cycle = 8;               // one dig-swing-dump-return on screen (43 s in the passport table)
    const placeTruck = (st) => {
      const L = legs[st.leg];
      const P = L.path ? L.path : legs[st.leg - 1].path;
      const q = P.at(L.path ? st.s : P.len);
      const rev = L.path ? L.rev : legs[st.leg - 1].rev;
      place(st.tk.g, q.x, q.y, rev ? q.a + Math.PI : q.a, h(q.x, q.y), ox, oy);
      st.tk.set(st.fill);
    };
    const update = (dt) => {
      for (const st of trucks) {
        const L = legs[st.leg];
        if (L.path) {
          st.s += L.v * dt * 1.6;
          if (st.s >= L.path.len) { st.s = 0; st.leg = (st.leg + 1) % legs.length; if (st.leg === 0) st.fill = 0; }
        } else if (L.wait) {
          st.w += dt;
          // the next truck waits at position 1 until the loading place is free again
          const busy = trucks.some((o) => o !== st && o.leg >= 2 && o.leg <= 5);
          if (st.w >= L.wait && !(st.leg === 1 && busy)) { st.w = 0; st.leg++; }
        } else if (L.load && !SH.loading) SH.loading = st;
        placeTruck(st);
      }
      // shovel: works only while a truck stands in the loading place; four passes fill it
      const tk = SH.loading;
      let yaw = yDig;
      if (tk) {
        SH.t += dt;
        const u = Math.min(1, SH.t / cycle);
        if (u < 0.3) { pose('dig', 'crowd', sstep(u / 0.3)); sh.load.visible = u > 0.15; }
        else if (u < 0.5) { const k = sstep((u - 0.3) / 0.2); pose('crowd', 'carry', k); yaw = lerp(yDig, yDump, k); sh.load.visible = true; }
        else if (u < 0.65) {
          pose('carry', 'dump', sstep((u - 0.5) / 0.15)); yaw = yDump;
          if (u > 0.6 && sh.load.visible) { sh.load.visible = false; tk.fill = Math.min(1, tk.fill + 0.25); }
        } else { const k = sstep((u - 0.65) / 0.35); pose('dump', 'dig', k); yaw = lerp(yDump, yDig, k); }
        if (SH.t >= cycle) {
          SH.t = 0;
          if (tk.fill >= 0.999) { tk.leg++; tk.s = 0; SH.loading = null; }
        }
      } else { pose('carry', 'carry', 1); sh.load.visible = true; }
      sh.up.rotation.y = yaw;
    };
    trucks.forEach(placeTruck);
    update(0);
    const zFront = oy - fy0 + 0.3;
    const bd = board(d, ox, d.section.floor, zFront);
    g.add(bd);
    const steps = [
      (T) => T.view(null, { target: [(d.section.box[0] + d.section.box[2]) / 2 - ox, (d.section.box[1] + d.section.box[3]) / 2 - d.section.floor, zFront], dir: [0, 0.02, 1], fit: [d.section.box[2] - d.section.box[0], d.section.box[3] - d.section.box[1]] }),
      (T) => T.view(null, { target: [(fx0 + fx1) / 2 - ox, 0, 0], dir: [0, 1, 0.12], fit: [fx1 - fx0 + 6, fy1 - fy0 + 4] }),
      (T) => T.view(null, { target: [37 - ox, 3, oy - 52], dir: [0.55, 0.62, 0.62], fit: [70, 52] }),
      (T) => T.view(null, { target: [d.excavator.center[0] - ox - 4, 5, oy - d.excavator.center[1]], dir: [-0.35, 0.42, 0.85], fit: [38, 26] }),
    ];
    return { group: g, planMat, board: bd, steps, update, clip: clipBox(box[0] - ox, box[2] - ox, oy - box[3], oy - box[1]), sun: [120, 210, 150], shadowR: 70 };
  },

  // 2. CAT 8200 dragline on its pad: section extruded 120 m along the strip
  dragline(d, tour) {
    const g = new Group();
    const F = d.section.floor, DL = d.dragline;
    // The sheet's pad is only 24.5 m wide on top, while a CAT 8200 has a 19.5 m base and a 21.6 m tail-swing radius
    // (Cat spec sheet). In 3D the pad is 40 m wide around the machine, same height and side slopes, so it stands on it.
    const P = widenPad(d.profile, DL.center[0], PAD_HALF);
    const [, padL, padR] = P.pad;
    const [sx0, , sx1] = d.section.box;
    const L = 120;
    const ox = (sx0 + sx1) / 2, oy = 0;
    const box = [sx0, -L / 2, sx1, L / 2];
    const h = (x) => profileAt(P, x) - F;
    const nextCut = (x, z) => x > 50.5 && x < 90.5 && z > 344.5 - F - 0.5;
    const c = (x, y, z) => {
      if (x < 105.4) return nextCut(x, z) ? PAL.cut : PAL.rock;
      if (x < padL) return PAL.wall;
      if (x < padR) return PAL.pad;
      return PAL.spoil;
    };
    const wall = (x, y, z) => {
      const e = z + F;
      if (x < 119.7 && e > 283.1 && e < 294.5) return PAL.coal;
      if (e < 283.1) return PAL.base;
      if (x > padL && x < padR && e > 294.5) return PAL.pad;
      if (x >= padR) return PAL.spoil;
      return PAL.wall;
    };
    const t = terrain({ box, res: mobile ? 1.6 : 1.1, h: (x) => h(x), c, ox, oy, base: -14, wall });
    addTerrain(g, t, false);
    // the coal seam on the floor of the strip, left of the pad
    const dl = makeDragline({ boomLen: 98, boomDeg: 30 });
    const cx = DL.center[0] - ox, cy = DL.center[1] - F;
    dl.g.position.set(cx, cy, 0);
    g.add(dl.g, dl.bucket, dl.hoist, dl.drag);
    const tipW = new Vector3(), fl = new Vector3();
    const digA = Math.PI, dumpA = 0;   // dig to the west (-x), dump east (+x)
    const rDig0 = 62, rDig1 = 38, yDig = 344.5 - F + 0.2;
    const rDump = DL.rDump, yDump = DL.dump[1] - F + 8;
    const b = new Vector3();
    const polar = (a, r, y) => b.set(cx + Math.cos(a) * r, y, -Math.sin(a) * r);
    // spoil particles
    const N = 160, pp = new Float32Array(N * 3), pv = [];
    for (let i = 0; i < N; i++) { pp[i * 3 + 1] = -999; pv.push({ v: new Vector3(), life: 0 }); }
    const pg = new BufferGeometry(); pg.setAttribute('position', new Float32BufferAttribute(pp, 3));
    const pts = new Points(pg, new PointsMaterial({ color: 0x8b785f, size: mobile ? 1.6 : 1.2 }));
    g.add(pts);
    let pi = 0;
    const emit = (p) => { const k = pi++ % N; pp[k * 3] = p.x + (Math.random() - 0.5) * 4; pp[k * 3 + 1] = p.y; pp[k * 3 + 2] = p.z + (Math.random() - 0.5) * 4; pv[k].v.set((Math.random() - 0.5) * 3, -2, (Math.random() - 0.5) * 3); pv[k].life = 3; };
    let phase = '';
    const T = 16;
    const update = (dt, time) => {
      const p = time % T;
      let yaw, tilt = 0, fill = 0;
      if (p < 2) { const u = sstep(p / 2); yaw = digA; polar(yaw, lerp(rDump * 0.8, rDig0, u), lerp(yDump, yDig, u)); phase = 'drop'; }
      else if (p < 6) { const u = sstep((p - 2) / 4); yaw = digA; polar(yaw, lerp(rDig0, rDig1, u), yDig); fill = u; phase = 'drag'; }
      else if (p < 7.5) { const u = sstep((p - 6) / 1.5); yaw = digA; polar(yaw, rDig1 + u * 8, lerp(yDig, yDig + 18, u)); fill = 1; }
      else if (p < 11) { const u = sstep((p - 7.5) / 3.5); yaw = lerp(digA, dumpA, u); polar(yaw, lerp(rDig1 + 8, rDump, u), lerp(yDig + 18, yDump, u)); fill = 1; }
      else if (p < 12.5) { const u = (p - 11) / 1.5; yaw = dumpA; polar(yaw, rDump, yDump); tilt = Math.min(1, u * 2) * 1.4; fill = Math.max(0, 1 - u * 1.4); if (fill > 0 && dt > 0) for (let k = 0; k < 3; k++) emit(b); }
      else { const u = sstep((p - 12.5) / 3.5); yaw = lerp(dumpA, digA + 0.0001 - 2 * Math.PI, u); polar(yaw, rDump * lerp(1, 0.8, u), yDump); }
      dl.house.rotation.y = yaw;
      dl.bucket.position.copy(b);
      dl.bucket.rotation.set(0, yaw + Math.PI, tilt, 'YXZ');
      dl.load.visible = fill > 0.03; dl.load.scale.set(1, Math.max(0.05, fill), 1);
      dl.house.updateMatrixWorld(true);
      tipW.copy(dl.tipLocal); dl.house.localToWorld(tipW); g.worldToLocal(tipW);
      fl.copy(dl.fairlead); dl.house.localToWorld(fl); g.worldToLocal(fl);
      orientRope(dl.hoist, new Vector3(b.x, b.y + 4, b.z), tipW);
      orientRope(dl.drag, fl, new Vector3(b.x, b.y + 1.5, b.z));
      for (let i = 0; i < N; i++) {
        if (pv[i].life <= 0) continue;
        pv[i].life -= dt; pv[i].v.y -= 12 * dt;
        pp[i * 3] += pv[i].v.x * dt; pp[i * 3 + 1] += pv[i].v.y * dt; pp[i * 3 + 2] += pv[i].v.z * dt;
        const gy = h(pp[i * 3] + ox);
        if (pp[i * 3 + 1] < gy) { pp[i * 3 + 1] = gy; pv[i].life = Math.min(pv[i].life, 0.5); }
        if (pv[i].life <= 0) pp[i * 3 + 1] = -999;
      }
      pg.attributes.position.needsUpdate = true;
    };
    update(0, 3);
    const zFront = L / 2 + 0.3;
    const bd = board(d, ox, F, zFront);
    g.add(bd);
    const sb = d.section.box;
    const steps = [
      (T) => T.view(null, { target: [(sb[0] + sb[2]) / 2 - ox, (sb[1] + sb[3]) / 2 - F, zFront], dir: [0, 0.02, 1], fit: [sb[2] - sb[0], sb[3] - sb[1]] }),
      (T) => T.view(null, { target: [0, 34, 4], dir: [0.42, 0.52, 0.74], fit: [250, 120] }),
      (T) => T.view(null, { target: [cx - 30, 36, 20], dir: [-0.5, 0.32, 0.8], fit: [170, 95] }),
    ];
    return { group: g, board: bd, steps, update, clip: clipBox(sx0 - ox, sx1 - ox, -L / 2, L / 2), sun: [-200, 320, 260], shadowR: 150 };
  },

  // 3. three-lane haul road: section A-A extruded along the plan
  lanes(d, tour) {
    const g = new Group();
    const [fx0, fy0, fx1, fy1] = d.plan.frame, F = d.section.floor, P = d.profile;
    const box = [fx0 - 3, fy0, fx1, fy1];
    const ox = (box[0] + box[2]) / 2, oy = (box[1] + box[3]) / 2;
    const h = (x) => profileAt(P, x) - F;
    const [r0, r1] = d.road;
    const c = (x, y, z) => (x >= r0 && x <= r1 ? (Math.abs(((x - r0) % 9.4) - 0) < 0 ? PAL.roadDark : PAL.road) : x > r1 ? (z > 12 ? PAL.bench : PAL.wall) : z > 0.5 ? PAL.bund : PAL.floor);
    const wall = (x, y, z) => (z > -1.5 && x >= r0 && x <= r1 ? PAL.roadDark : z > -6 ? PAL.wall : PAL.base);
    const t = terrain({ box, res: mobile ? 0.5 : 0.35, h: (x) => h(x), c, ox, oy, base: -8, wall });
    const planMat = addTerrain(g, t);
    const trucks = d.lanes.map((ln, i) => {
      const tk = makeTruck(); tk.set(ln.dir > 0 ? 1 : 0);
      g.add(tk.g);
      return { tk, ln, s: (i * 23) % (fy1 - fy0) };
    });
    const len = fy1 - fy0 + 24;
    const update = (dt) => {
      for (const st of trucks) {
        st.s = (st.s + dt * (st.ln.dir > 0 ? 7 : 9)) % len;
        const y = st.ln.dir > 0 ? fy0 - 12 + st.s : fy1 + 12 - st.s;
        place(st.tk.g, st.ln.x, y, st.ln.dir > 0 ? Math.PI / 2 : -Math.PI / 2, h(st.ln.x), ox, oy);
        st.tk.g.rotation.order = 'YXZ';
        st.tk.g.rotation.x = Math.atan((profileAt(P, st.ln.x + 0.5) - profileAt(P, st.ln.x - 0.5))) * (st.ln.dir > 0 ? -1 : 1);
      }
    };
    update(0);
    const zFront = oy - fy0 + 0.3;
    const bd = board(d, ox, F, zFront);
    g.add(bd);
    const sb = d.section.box;
    const steps = [
      (T) => T.view(null, { target: [(sb[0] + sb[2]) / 2 - ox, (sb[1] + sb[3]) / 2 - F, zFront], dir: [0, 0.02, 1], fit: [sb[2] - sb[0], sb[3] - sb[1]] }),
      (T) => T.view(null, { target: [(fx0 + fx1) / 2 - ox, 0, 0], dir: [0, 1, 0.1], fit: [fx1 - fx0 + 4, fy1 - fy0 + 4] }),
      (T) => T.view(null, { target: [(r0 + r1) / 2 - ox, 2, 6], dir: [-0.25, 0.32, 0.92], fit: [58, 34] }),
    ];
    return { group: g, planMat, board: bd, steps, update, clip: clipBox(box[0] - ox, box[2] - ox, oy - box[3], oy - box[1]), sun: [140, 200, 90], shadowR: 60 };
  },

  // 4. sight distance over a crest: the two road profiles, seen from the side and from the driver's seat
  sight(d, tour) {
    const g = new Group();
    const prs = d.profiles;
    const W = 26;
    const ox = 150;
    const P1 = prs[0], P2 = prs[1];
    const shift = (pr) => (pr === P2 ? P2.pts[0][0] - P1.pts[0][0] : 0);       // the second profile is drawn 8 m to the right
    const rel = (pr, x) => profileAt(pr.pts, x + shift(pr)) - pr.base;
    let mix = 0;
    const hAt = (x) => lerp(rel(P1, x), rel(P2, x), mix);
    const x0 = 14, x1 = 279;
    const nx = mobile ? 200 : 265, nz = 8;
    const geo = new PlaneGeometry(x1 - x0, W, nx, nz).rotateX(-Math.PI / 2);
    const pa = geo.attributes.position;
    const zOf = (z) => { const e = W / 2 - Math.abs(z); return e < 3.3 ? Math.sin((e / 3.3) * Math.PI) * 1.6 : 0; };   // bunds on both edges
    const colr = [];
    for (let i = 0; i < pa.count; i++) colr.push(...(Math.abs(pa.getZ(i)) > W / 2 - 3.4 ? PAL.bund : PAL.road));
    geo.setAttribute('color', new Float32BufferAttribute(colr, 3));
    const road = new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }));
    road.receiveShadow = true;
    const skirtMat = new MeshStandardMaterial({ color: 0x8a7558, roughness: 0.95, side: DoubleSide });
    const skirtGeo = new PlaneGeometry(x1 - x0, 1, nx, 1).translate(0, 0.5, 0);
    const skirtF = new Mesh(skirtGeo, skirtMat), skirtB = new Mesh(skirtGeo.clone(), skirtMat);
    // dashed centre line
    const dash = new Mesh(new BoxGeometry(4, 0.06, 0.3), new MeshStandardMaterial({ color: 0xf3efe6, roughness: 0.7 }));
    const dashes = [];
    for (let x = x0 + 4; x < x1 - 4; x += 10) { const m = dash.clone(); dashes.push([m, x]); g.add(m); }
    g.add(road, skirtF, skirtB);
    const cx = (x0 + x1) / 2 - ox;
    road.position.x = cx; skirtF.position.x = cx; skirtB.position.x = cx;
    const shape = () => {
      for (let i = 0; i < pa.count; i++) pa.setY(i, hAt(pa.getX(i) + cx + ox) + zOf(pa.getZ(i)));
      pa.needsUpdate = true; geo.computeVertexNormals();
      for (const [m, z] of [[skirtF, W / 2], [skirtB, -W / 2]]) {
        const sp = m.geometry.attributes.position;
        for (let i = 0; i < sp.count; i++) { const x = sp.getX(i) + cx + ox; sp.setY(i, sp.getY(i) > 0.5 ? hAt(x) : -8); sp.setZ(i, z); }
        sp.needsUpdate = true;
      }
      for (const [m, x] of dashes) { m.position.set(x - ox, hAt(x) + 0.03, 0); m.rotation.z = Math.atan(hAt(x + 1) - hAt(x - 1)) / 2 * 2; }
    };
    shape();
    const tk = makeTruck(); tk.set(0);
    const lv = makeLV();
    const mark = new Mesh(new CylinderGeometry(1.6, 0, 2.8, 4), new MeshBasicMaterial({ color: 0xf0a838 }));
    g.add(tk.g, lv.g, mark);
    const lineGeo = new CylinderGeometry(0.12, 0.12, 1, 8).translate(0, 0.5, 0);
    const okMat = new MeshBasicMaterial({ color: 0x23a454 }), badMat = new MeshBasicMaterial({ color: 0xd2412d });
    const line = new Mesh(lineGeo, okMat);
    g.add(line);
    const eye = new Vector3(), tgt = new Vector3(), lane = 4.5;
    let blocked = false;
    const placeAll = () => {
      // eye and target exactly as drawn on the sheet (eye 4.4 m above the road; target on top of the light vehicle)
      const e = [lerp(P1.eye[0], P2.eye[0] - shift(P2), mix), lerp(P1.eye[1] - P1.base, P2.eye[1] - P2.base, mix)];
      const t = [lerp(P1.target[0], P2.target[0] - shift(P2), mix), lerp(P1.target[1] - P1.base, P2.target[1] - P2.base, mix)];
      const tx = e[0] - 5.0;                                     // the cab sits about 5 m ahead of the truck's centre
      tk.g.position.set(tx - ox, hAt(tx), lane - 2.0); tk.g.rotation.set(0, 0, Math.atan((hAt(tx + 2) - hAt(tx - 2)) / 4));
      lv.g.position.set(t[0] - ox, hAt(t[0]), -lane); lv.g.rotation.set(0, Math.PI, -Math.atan((hAt(t[0] + 2) - hAt(t[0] - 2)) / 4));
      mark.position.set(t[0] - ox, hAt(t[0]) + 9, -lane);
      eye.set(e[0] - ox, e[1], lane);
      tgt.set(t[0] - ox, t[1], -lane);
      blocked = false;
      for (let k = 1; k < 200; k++) {
        const u = k / 200, x = lerp(eye.x, tgt.x, u) + ox, y = lerp(eye.y, tgt.y, u);
        if (rel(P1, x) * (1 - mix) + rel(P2, x) * mix > y + 0.1) { blocked = true; break; }   // the sheet draws the clear sight line just touching the crest
      }
      const a = eye.clone().lerp(tgt, 2.5 / eye.distanceTo(tgt));
      orientRope(line, a, tgt);
      line.material = blocked ? badMat : okMat;
    };
    placeAll();
    const update = (dt, time) => { mark.rotation.y = time * 1.5; mark.position.y = hAt(tgt.x + ox) + 9 + Math.sin(time * 3) * 0.6; };
    const zFront = W / 2 + 2.3;
    const sb = d.section.box;
    const bd = new Mesh(new PlaneGeometry(sb[2] - sb[0], sb[3] - sb[1]), new MeshBasicMaterial({ transparent: true, opacity: 1, depthWrite: false, side: DoubleSide }));
    bd.position.set((sb[0] + sb[2]) / 2 - ox, (sb[1] + sb[3]) / 2 - P1.base, zFront);
    bd.renderOrder = 5;
    g.add(bd);
    const set = (m, showLine) => { mix = m; shape(); placeAll(); line.visible = showLine; };
    // from the cab, looking at where the light vehicle is, with a narrower view so it is big enough to see
    // aim at the top of the crest between the cab and the light vehicle, so the horizon sits mid-screen on any device
    const driver = () => {
      let cx = eye.x, ch = -Infinity;
      for (let k = 1; k < 100; k++) { const x = lerp(eye.x, tgt.x, k / 100); const y = hAt(x + ox); if (y > ch) { ch = y; cx = x; } }
      const look = new Vector3(cx, ch + 0.6, lerp(eye.z, tgt.z, (cx - eye.x) / (tgt.x - eye.x)));
      return { pos: eye.clone().add(new Vector3(0.6, 0.15, 0)), target: look, fov: 16 };
    };
    const steps = [
      (T) => { set(0, false); return T.view(null, { target: [(sb[0] + sb[2]) / 2 - ox, bd.position.y, zFront], dir: [0, 0.02, 1], fit: [sb[2] - sb[0], sb[3] - sb[1]] }); },
      () => { set(0, false); return driver(); },
      () => { set(1, false); return driver(); },
      (T) => { set(1, true); return T.view(null, { target: [0, 8, 0], dir: [0.05, 0.3, 1], fit: [170, 34] }); },
    ];
    let lastMix = -1, lastLine = null;
    const scrub = (p, force) => {                 // scrolling from card 2 to card 3 flattens the crest; card 4 shows the sight line
      const m = clamp(p - 1, 0, 1), showLine = p > 2.5;
      if (!force && Math.abs(m - lastMix) < 1e-3 && showLine === lastLine) return;
      lastMix = m; lastLine = showLine;
      set(m, showLine);
    };
    return { group: g, board: bd, steps, scrub, update, clip: [], sun: [60, 220, 180], shadowR: 150 };
  },

  // 5. dumping at the crest: trucks back up to the safety bund and tip, a dozer pushes over the edge
  dump(d, tour) {
    const g = new Group();
    const [fx0, fy0, fx1, fy1] = d.plan.frame;
    const box = [fx0, fy0, fx1 + 26, fy1 + 4];
    const ox = (box[0] + box[2]) / 2, oy = (box[1] + box[3]) / 2;
    const tan = Math.tan(d.slopeDeg * D2R), Hh = d.height;
    const h = (x, y) => {
      const t = polyDist([x, y], d.crest);
      if (t.side < 0) return -Math.min(Hh, t.d * tan);          // outside the crest: down the 36° slope
      const b = polyDist([x, y], d.bund.inner);
      const inBund = b.side < 0 && t.d < 5.2;                   // between the bund's inner edge and the crest
      return inBund ? 1.6 * Math.sin(Math.PI * clamp(t.d / 5, 0, 1)) : 0;
    };
    const c = (x, y, z) => (z < -0.4 ? (z < -Hh + 0.5 ? PAL.lower : PAL.spoil) : z > 0.3 ? PAL.bund : PAL.dump);
    const wall = (x, y, z) => (z > -Hh ? PAL.spoil : PAL.base);
    const t = terrain({ box, res: mobile ? 1.6 : 1.1, h, c, ox, oy, base: -Hh - 8, wall });
    const planMat = addTerrain(g, t);
    // trucks drive in, stop, back up along the drawn turning path to the safety bund, tip, and drive off;
    // a dozer pushes the tipped rock over the edge next to each place
    const MAN = [
      { back: 7, loop: [[239.5, 231.8], [246, 214], [266, 209], [286, 224], [280, 240], [255, 242.4], [227.7, 242.6]], dozer: [215.6, 238.6], push: Math.PI / 2, reach: 16 },
      { back: 0.5, loop: [[345.6, 159.5], [329, 152], [327, 136], [342, 128], [356, 142], [356.4, 171.3]], dozer: [343.5, 155.3], push: 0, reach: 22 },
    ];
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const spots = d.spots.map((sp, i) => {
      const m = MAN[i];
      const tk = makeTruck(); g.add(tk.g);
      const dz = makeDozer(); g.add(dz.g);
      const start = m.loop[m.loop.length - 1];
      const t0 = sp.turn[0], t1 = sp.turn[sp.turn.length - 1];
      const full = makePath(dist(t0, start) < dist(t1, start) ? sp.turn : [...sp.turn].reverse());
      const stopS = full.len - m.back, stop = full.at(stopS);
      const pRev = { len: stopS, at: (q) => full.at(Math.min(q, stopS)) };     // backing up to the bund
      const pFwd = makePath([[stop.x, stop.y], ...m.loop]);                     // driving off and round again
      return { tk, dz, m, pFwd, pRev, t: i * 11 };
    });
    const T = 26;
    const update = (dt, time) => {
      for (const s of spots) {
        const p = (time + s.t) % T;
        let q, a, fill = 0, tilt = 0;
        if (p < 12) { q = s.pFwd.at(s.pFwd.len * sstep(p / 12)); a = q.a; fill = p < 6 ? 0 : 1; }
        else if (p < 17) { q = s.pRev.at(s.pRev.len * sstep((p - 12) / 5)); a = q.a + Math.PI; fill = 1; }
        else if (p < 22) { q = s.pRev.at(s.pRev.len); a = q.a + Math.PI; const u = (p - 17) / 5; tilt = Math.sin(Math.PI * Math.min(1, u * 1.15)) * 0.95; fill = u < 0.45 ? 1 - u / 0.45 : 0; }
        else { q = s.pRev.at(s.pRev.len); a = q.a + Math.PI; }
        place(s.tk.g, q.x, q.y, a, Math.max(0, h(q.x, q.y)), ox, oy);
        s.tk.bed.rotation.z = tilt; s.tk.set(fill);
        const u = (Math.sin((time + s.t) * 0.5) + 1) / 2;
        const dx = s.m.dozer[0] + Math.cos(s.m.push) * s.m.reach * u, dy = s.m.dozer[1] + Math.sin(s.m.push) * s.m.reach * u;
        place(s.dz.g, dx, dy, s.m.push, Math.max(0, h(dx, dy)), ox, oy);
      }
    };
    update(0, 0);
    const zFront = oy - box[1] + 0.3;
    const bd = board(d, ox, d.section.top, zFront);
    g.add(bd);
    const sb = d.section.box;
    const steps = [
      (T) => T.view(null, { target: [(sb[0] + sb[2]) / 2 - ox, (sb[1] + sb[3]) / 2 - d.section.top, zFront], dir: [0, 0.02, 1], fit: [sb[2] - sb[0], sb[3] - sb[1]] }),
      (T) => T.view(null, { target: [(fx0 + fx1) / 2 - ox, 0, 0], dir: [0, 1, 0.06], fit: [fx1 - fx0 + 8, fy1 - fy0 + 8] }),
      (T) => T.view(null, { target: [300 - ox, -6, oy - 240], dir: [0.45, 0.55, 0.7], fit: [190, 110] }),
      (T) => T.view(null, { target: [236 - ox, 0, oy - 250], dir: [0.6, 0.42, 0.68], fit: [64, 36] }),
    ];
    return { group: g, planMat, board: bd, steps, update, clip: clipBox(box[0] - ox, box[2] - ox, oy - box[3], oy - box[1]), sun: [180, 300, 220], shadowR: 190 };
  },

  // 6. motor grader passes on a 40 m road
  grader(d, tour) {
    const g = new Group();
    const [fx0, fy0, fx1, fy1] = d.plan.frame, F = d.section.floor, P = d.profile;
    const box = [fx0, fy0 + 13, fx1, fy1];
    const ox = (box[0] + box[2]) / 2, oy = (box[1] + box[3]) / 2;
    const h = (x) => profileAt(P, x) - F;
    const [r0, r1] = d.road;
    const c = (x, y, z) => (x >= r0 && x <= r1 ? PAL.road : z > 5 ? PAL.bench : z > -0.6 ? PAL.floor : PAL.lower);
    const wall = (x, y, z) => (z > 0 ? PAL.rock : z > -16 ? PAL.wall : PAL.base);
    const t = terrain({ box, res: mobile ? 1.0 : 0.7, h: (x) => h(x), c, ox, oy, base: -24, wall });
    const planMat = addTerrain(g, t);
    // the path, without the jumps across the drawing's break lines
    const path = makePath(d.path);
    const gr = makeGrader();
    g.add(gr.g);
    // graded strip: a ribbon along the path that grows behind the blade
    const N = 600, rib = [], ri = [];
    for (let k = 0; k <= N; k++) {
      const q = path.at((path.len * k) / N);
      const nx = -Math.sin(q.a) * d.blade / 2, ny = Math.cos(q.a) * d.blade / 2;
      rib.push(q.x + nx - ox, h(q.x + nx) + 0.06, oy - (q.y + ny), q.x - nx - ox, h(q.x - nx) + 0.06, oy - (q.y - ny));
      if (k < N) { const a = k * 2; ri.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const rg = new BufferGeometry(); rg.setAttribute('position', new Float32BufferAttribute(rib, 3)); rg.setIndex(ri); rg.computeVertexNormals();
    const ribbon = new Mesh(rg, new MeshStandardMaterial({ color: 0x6f675c, roughness: 1, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, side: DoubleSide }));
    ribbon.receiveShadow = true;
    g.add(ribbon);
    const speed = 16;
    const update = (dt, time) => {
      const s = (time * speed) % (path.len + 40);
      const q = path.at(Math.min(path.len, s));
      place(gr.g, q.x, q.y, q.a, h(q.x), ox, oy);
      rg.setDrawRange(0, Math.floor((Math.min(path.len, s) / path.len) * N) * 6);
    };
    update(0, 0);
    const zFront = oy - box[1] + 0.3;
    const bd = board(d, ox, F, zFront);
    g.add(bd);
    const sb = d.section.box;
    const steps = [
      (T) => T.view(null, { target: [(sb[0] + sb[2]) / 2 - ox, (sb[1] + sb[3]) / 2 - F, zFront], dir: [0, 0.02, 1], fit: [sb[2] - sb[0], sb[3] - sb[1]] }),
      (T) => T.view(null, { target: [(fx0 + fx1) / 2 - ox, 0, 0], dir: [0, 1, 0.08], fit: [fx1 - fx0 + 6, box[3] - box[1] + 6] }),
      (T) => T.view(null, { target: [(r0 + r1) / 2 - ox, 0, 10], dir: [0.5, 0.5, 0.75], fit: [110, 70] }),
    ];
    return { group: g, planMat, board: bd, steps, update, clip: clipBox(box[0] - ox, box[2] - ox, oy - box[3], oy - box[1]), sun: [150, 240, 120], shadowR: 110 };
  },
};

// ------------------------------------------------------------------ page: scroll, progress, drawing viewer
function bindScroll(tour) {
  const steps = [...document.querySelectorAll('.step[data-ch]')];
  const ids = tour.data.chapters.map((c) => c.id);
  const dots = [...document.querySelectorAll('.dots a')];
  // a card is "in place" when its step's top reaches the top of the window (desktop: card centred; phone: card at the bottom)
  let marks = [];
  const measure = () => {
    const y = window.scrollY;
    marks = steps.map((el) => ({ el, k: ids.indexOf(el.dataset.ch), step: Number(el.dataset.step || 0), y: el.getBoundingClientRect().top + y }))
      .filter((m) => m.k >= 0);
  };
  // easing inside one scroll interval: hold the view while the card is being read, move while the next comes in
  const glide = (f) => sstep((f - 0.12) / 0.76);
  let lastKey = '', activeEl = null, activeK = -1;
  const frame = () => {
    if (!marks.length) return;
    const vh = window.innerHeight, y = window.scrollY;
    let i = 0;
    while (i < marks.length - 1 && marks[i + 1].y <= y) i++;
    const A = marks[i], B = marks[Math.min(i + 1, marks.length - 1)];
    const f = B === A || y <= A.y ? 0 : clamp((y - A.y) / (B.y - A.y), 0, 1);
    let k = A.k, p = A.step, fade = 0, near = f < 0.5 ? A : B;
    if (B.k === A.k) p = A.step + (B.step - A.step) * glide(f);
    else {
      // into the next chapter: dip to the paper colour, switch at the middle, come back
      const x = 1 - Math.abs(f - 0.5) * 2;
      fade = sstep((x - 0.3) / 0.55);
      if (f >= 0.5) { k = B.k; p = B.step; }
    }
    tour.setScroll(k, p, fade);
    // cards: each one comes up and into focus as it reaches its place
    for (const m of marks) {
      const d = Math.abs(y - m.y);
      if (d > vh * 1.6) { if (m.v !== 0) { m.v = 0; m.el.style.setProperty('--v', '0'); } continue; }
      const v = reduced ? (m === near ? 1 : 0) : sstep(1 - d / (vh * 0.7));
      if (m.v === undefined || Math.abs(m.v - v) > 0.004) { m.v = v; m.el.style.setProperty('--v', v.toFixed(3)); }
    }
    if (near.el !== activeEl) {
      activeEl?.classList.remove('on');
      near.el.classList.add('on');
      activeEl = near.el;
    }
    const kk = near.k;
    if (kk !== activeK) {
      activeK = kk;
      dots.forEach((a, n) => a.classList.toggle('on', n === kk));
      const key = ids[kk];
      if (key !== lastKey && location.hash.slice(1) !== key) history.replaceState(null, '', `#${key}`);
      lastKey = key;
    }
  };
  tour.onFrame = frame;
  measure();
  window.addEventListener('resize', measure);
  window.addEventListener('load', measure);
  if (window.ResizeObserver) new ResizeObserver(measure).observe(document.querySelector('.story'));
  // deep link: design.html#dragline
  const h = location.hash.slice(1);
  const first = h && document.querySelector(`.chapter[data-ch="${CSS.escape(h)}"]`);
  const sized = () => window.innerWidth > 1 && window.innerHeight > 1;
  const jump = () => { if (first) first.scrollIntoView({ behavior: 'instant', block: 'start' }); measure(); frame(); };
  if (sized()) jump();
  else {
    // the page opened without a size: the text has no layout yet, so jump once it has one
    const once = () => { if (sized()) { window.removeEventListener('resize', once); jump(); } };
    window.addEventListener('resize', once);
  }
}

// Zoomable drawing: the sheet is inserted as inline SVG and zoomed by changing its viewBox, so lines stay sharp
// and thin at any zoom.
function bindViewer() {
  const ov = $('viewer'), stage = $('vStage');
  let svg = null, full = null, vb = null, raf = 0;
  const size = () => stage.getBoundingClientRect();
  const apply = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (svg) svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); }); };
  const fit = () => {
    if (!full) return;
    const r = size(), a = r.width / r.height;
    let w = full.w, h = full.h;
    if (w / h > a) h = w / a; else w = h * a;            // keep the stage's shape: no stretching, sheet centred
    vb = { x: full.x - (w - full.w) / 2, y: full.y - (h - full.h) / 2, w, h };
    apply();
  };
  const zoomAt = (k, px, py) => {
    if (!vb) return;
    const r = size();
    const nw = clamp(vb.w / k, full.w / 40, full.w * 1.6);
    const kk = vb.w / nw;
    const sx = vb.x + (px / r.width) * vb.w, sy = vb.y + (py / r.height) * vb.h;
    vb = { x: sx - (px / r.width) * (vb.w / kk), y: sy - (py / r.height) * (vb.h / kk), w: vb.w / kk, h: vb.h / kk };
    apply();
  };
  const pan = (dx, dy) => { if (!vb) return; const r = size(); vb.x -= (dx / r.width) * vb.w; vb.y -= (dy / r.height) * vb.h; apply(); };
  const open = async (src, title) => {
    $('vTitle').textContent = title;
    $('vOpen').href = src;
    ov.hidden = false;
    document.body.classList.add('viewing');
    $('vClose').focus();
    stage.innerHTML = `<p class="v-wait">${t('Loading the drawing…')}</p>`;
    try {
      stage.innerHTML = await sheetText(src);
      svg = stage.querySelector('svg');
      const v = svg.getAttribute('viewBox').split(/\s+/).map(Number);
      full = { x: v[0], y: v[1], w: v[2], h: v[3] };
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      svg.removeAttribute('width'); svg.removeAttribute('height');
      svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', title);
      fit();
    } catch (e) { stage.innerHTML = `<p class="v-wait">${t('The drawing could not be loaded.')}</p>`; }
  };
  const close = () => { ov.hidden = true; document.body.classList.remove('viewing'); stage.innerHTML = ''; svg = null; };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sheet]');
    if (b) { e.preventDefault(); open(b.dataset.sheet, b.dataset.title || ''); }
  });
  $('vClose').addEventListener('click', close);
  $('vFit').addEventListener('click', fit);
  $('vIn').addEventListener('click', () => { const r = size(); zoomAt(1.6, r.width / 2, r.height / 2); });
  $('vOut').addEventListener('click', () => { const r = size(); zoomAt(1 / 1.6, r.width / 2, r.height / 2); });
  document.addEventListener('keydown', (e) => {
    if (ov.hidden) return;
    if (e.key === 'Escape') close();
    if (e.key === '+' || e.key === '=') { const r = size(); zoomAt(1.4, r.width / 2, r.height / 2); }
    if (e.key === '-') { const r = size(); zoomAt(1 / 1.4, r.width / 2, r.height / 2); }
  });
  window.addEventListener('resize', () => { if (!ov.hidden) fit(); });
  stage.addEventListener('wheel', (e) => { e.preventDefault(); const r = size(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  const pts = new Map();
  let last = null;
  stage.addEventListener('pointerdown', (e) => { stage.setPointerCapture?.(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); last = null; });
  stage.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) { pan(e.clientX - prev[0], e.clientY - prev[1]); return; }
    const [a, b] = [...pts.values()];
    const dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const r = size();
    if (last) zoomAt(dist / last, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
    last = dist;
  });
  const up = (e) => { pts.delete(e.pointerId); last = null; };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('dblclick', (e) => { const r = size(); zoomAt(2, e.clientX - r.left, e.clientY - r.top); });
}

async function boot() {
  translateHead();
  translateDom(document.body);
  langSwitch(document.querySelector('.dtop .back-btn'));
  bindViewer();
  let data;
  try {
    data = await (await fetch('data/design.json', { cache: 'no-cache' })).json();
  } catch (e) {
    document.body.classList.add('no3d');
    return;
  }
  let tour = null;
  try {
    tour = new Tour($('scene3d'), data);
  } catch (e) {
    console.warn('3D view unavailable', e);
    document.body.classList.add('no3d');
    return;
  }
  window.__tour = tour;
  bindScroll(tour);
  document.body.classList.add('ready');
}

export { Tour, bindViewer, lerp, clamp, sstep, reduced, mobile };

// design.html runs the walk-through; the tag pages (tag.html) import the same parts and run their own
if (!document.body.classList.contains('tagpage')) boot();
