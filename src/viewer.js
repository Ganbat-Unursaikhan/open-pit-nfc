// 3D viewer: loads the colour-coded print model, frames stops, highlights zones and projects pins.
import {
  WebGLRenderer, Scene, PerspectiveCamera, HemisphereLight, DirectionalLight, MeshLambertMaterial, Color, Vector3, Vector2,
  Raycaster, PlaneGeometry, MeshBasicMaterial, Mesh, CanvasTexture, SRGBColorSpace, Spherical, MathUtils,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const DEG = Math.PI / 180;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class Viewer {
  constructor(canvas, { zones = [] } = {}) {
    this.canvas = canvas;
    this.zoneNames = new Set(zones);
    this.zoneMeshes = new Map();
    this.meshes = [];
    this.pins = [];
    this.listeners = { tap: [], frame: [] };
    this.inset = { right: 0, bottom: 0 };
    this.insetTarget = { right: 0, bottom: 0 };
    this.anim = null;
    this.raf = 0;
    this.activeUntil = 0;
    this.lastOcclusion = 0;
    this.loop = this.loop.bind(this);

    const renderer = (this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = SRGBColorSpace;

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(34, 1, 20, 30000);
    this.camera.position.set(0, 2600, 3300);

    const hemi = new HemisphereLight(0xfff8ec, 0x8f7f66, 2.1);
    const sun = new DirectionalLight(0xffffff, 2.3);
    sun.position.set(-1600, 2600, 1900);
    const fill = new DirectionalLight(0xdfe8ff, 0.55);
    fill.position.set(1800, 900, -1500);
    this.scene.add(hemi, sun, fill);

    this.matBase = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.matFocus = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.dim = { value: 1, target: 1 };
    this.glow = { value: 1, target: 1 };

    this.addShadow();

    const controls = (this.controls = new OrbitControls(this.camera, canvas));
    controls.enableDamping = true;
    controls.dampingFactor = 0.085;
    controls.rotateSpeed = 0.7;
    controls.zoomSpeed = 0.9;
    controls.panSpeed = 0.8;
    controls.screenSpacePanning = true;
    controls.minDistance = 220;
    controls.maxDistance = 16000;
    controls.minPolarAngle = 4 * DEG;
    controls.maxPolarAngle = 80 * DEG;
    controls.target.set(0, -60, 0);
    controls.addEventListener('change', () => this.requestRender());
    controls.addEventListener('start', () => { this.cancelFly(); this.activeUntil = Infinity; this.emit('interact'); });
    controls.addEventListener('end', () => { this.activeUntil = performance.now() + 1400; this.requestRender(); });

    this.bindTap();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  on(evt, fn) { (this.listeners[evt] ||= []).push(fn); }
  emit(evt, ...a) { (this.listeners[evt] || []).forEach((f) => f(...a)); }

  addShadow() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    grd.addColorStop(0, 'rgba(60,45,25,0.36)');
    grd.addColorStop(0.55, 'rgba(60,45,25,0.16)');
    grd.addColorStop(1, 'rgba(60,45,25,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    const m = new Mesh(new PlaneGeometry(4300, 3300), new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = -182;
    m.renderOrder = -1;
    this.scene.add(m);
  }

  async load(url, onProgress) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(url, (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); });
    const root = gltf.scene;
    const zoneOf = (o) => { for (let p = o; p; p = p.parent) if (this.zoneNames.has(p.name)) return p.name; return null; };
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.material = this.matBase;
      o.frustumCulled = true;
      const z = zoneOf(o) || 'other';
      o.userData.zone = z;
      if (!this.zoneMeshes.has(z)) this.zoneMeshes.set(z, []);
      this.zoneMeshes.get(z).push(o);
      this.meshes.push(o);
    });
    this.scene.add(root);
    root.updateMatrixWorld(true);
    this.buildHeightfield();
    this.requestRender();
    return root;
  }

  // Coarse height grid (max height per 20 m cell) used to fade pins hidden behind the terrain.
  buildHeightfield() {
    const cell = 20, x0 = -1290, z0 = -960, nx = 130, nz = 97;
    const h = new Float32Array(nx * nz).fill(-1e9);
    const v = new Vector3();
    for (const m of this.meshes) {
      if (/light_poles/.test(m.userData.zone)) continue;
      const pos = m.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        const ix = Math.floor((v.x - x0) / cell), iz = Math.floor((v.z - z0) / cell);
        if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) continue;
        const k = iz * nx + ix;
        if (v.y > h[k]) h[k] = v.y;
      }
    }
    this.hf = { cell, x0, z0, nx, nz, h };
  }

  heightAt(x, z) {
    const f = this.hf; if (!f) return -1e9;
    const ix = Math.floor((x - f.x0) / f.cell), iz = Math.floor((z - f.z0) / f.cell);
    if (ix < 0 || iz < 0 || ix >= f.nx || iz >= f.nz) return -1e9;
    return f.h[iz * f.nx + ix];
  }

  isOccluded(p) {
    const c = this.camera.position;
    const dx = c.x - p.x, dy = c.y - p.y, dz = c.z - p.z;
    const len = Math.hypot(dx, dy, dz);
    for (let t = 40; t < len; t += 12) {
      const k = t / len;
      const x = p.x + dx * k, y = p.y + 4 + dy * k, z = p.z + dz * k;
      if (y > 80) break;                         // above every part of the model
      if (this.heightAt(x, z) > y + 3) return true;
    }
    return false;
  }

  setFocus(names) {
    const focus = new Set(names || []);
    for (const m of this.meshes) m.material = focus.has(m.userData.zone) ? this.matFocus : this.matBase;
    this.dim.target = focus.size ? 0.52 : 1;     // the rest of the mine fades back
    this.glow.target = focus.size ? 1.1 : 1;     // the stop's own zones keep their true colours, slightly lifted
    this.requestRender();
  }

  // Pins: [{id, el, pos: Vector3}]
  setPins(pins) { this.pins = pins; this.lastOcclusion = 0; this.requestRender(); }

  setInsets({ right = 0, bottom = 0 }, instant = false) {
    this.insetTarget = { right, bottom };
    if (instant) this.inset = { right, bottom };
    this.applyViewOffset();
    this.requestRender();
  }

  applyViewOffset() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.camera.setViewOffset(w, h, this.inset.right / 2, this.inset.bottom / 2, w, h);
  }

  // Distance that fits a sphere of `radius` into the part of the screen not covered by the panel.
  fitDistance(radius) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const vw = Math.max(120, w - this.insetTarget.right), vh = Math.max(120, h - this.insetTarget.bottom);
    const t = Math.tan((this.camera.fov * DEG) / 2);
    const fovV = 2 * Math.atan(t * (vh / h));
    const fovH = 2 * Math.atan(t * (w / h) * (vw / w));
    const landscape = fovV < fovH;                      // wide screens: keep a little more context around the stop
    return (radius * (landscape ? 1.18 : 1)) / Math.sin(Math.min(fovV, fovH) / 2);
  }

  viewFor(view) {
    const target = new Vector3().fromArray(view.target);
    const dir = new Vector3().fromArray(view.dir).normalize();
    const dist = this.fitDistance(view.radius);
    return { target, pos: target.clone().addScaledVector(dir, dist) };
  }

  flyTo(view, { duration = 1400, instant = false } = {}) {
    const { target, pos } = this.viewFor(view);
    if (instant) {
      this.cancelFly();
      this.controls.target.copy(target);
      this.camera.position.copy(pos);
      this.controls.update();
      this.requestRender();
      return;
    }
    const t0 = this.controls.target.clone();
    const s0 = new Spherical().setFromVector3(this.camera.position.clone().sub(t0));
    const s1 = new Spherical().setFromVector3(pos.clone().sub(target));
    let dTheta = s1.theta - s0.theta;
    if (dTheta > Math.PI) dTheta -= 2 * Math.PI;
    if (dTheta < -Math.PI) dTheta += 2 * Math.PI;
    const travel = t0.distanceTo(target) + Math.abs(Math.log(s1.radius / s0.radius)) * 800 + Math.abs(dTheta) * 500;
    const dur = Math.max(700, Math.min(2200, duration * (0.55 + travel / 2600)));
    this.anim = { start: performance.now(), dur, t0, t1: target, s0, s1, dTheta };
    this.requestRender();
  }

  cancelFly() { this.anim = null; }

  step(now) {
    let busy = false;
    if (this.anim) {
      const a = this.anim;
      const k = Math.min(1, (now - a.start) / a.dur), e = ease(k);
      const target = a.t0.clone().lerp(a.t1, e);
      const r = Math.exp(MathUtils.lerp(Math.log(a.s0.radius), Math.log(a.s1.radius), e));
      const s = new Spherical(r, MathUtils.lerp(a.s0.phi, a.s1.phi, e), a.s0.theta + a.dTheta * e);
      this.controls.target.copy(target);
      this.camera.position.copy(target).add(new Vector3().setFromSpherical(s));
      this.camera.lookAt(target);
      if (k >= 1) this.anim = null;
      busy = true;
    }
    const lerpTo = (o, rate) => { const d = o.target - o.value; if (Math.abs(d) < 1e-3) { o.value = o.target; return false; } o.value += d * rate; return true; };
    if (lerpTo(this.dim, 0.14)) busy = true;
    if (lerpTo(this.glow, 0.14)) busy = true;
    this.matBase.color.setScalar(this.dim.value);
    this.matFocus.color.setScalar(this.glow.value);
    for (const key of ['right', 'bottom']) {
      const d = this.insetTarget[key] - this.inset[key];
      if (Math.abs(d) > 0.5) { this.inset[key] += d * 0.2; busy = true; } else this.inset[key] = this.insetTarget[key];
    }
    this.applyViewOffset();
    return busy;
  }

  requestRender() { if (!this.raf) this.raf = requestAnimationFrame(this.loop); }

  loop(now) {
    this.raf = 0;
    let busy = this.step(now);
    if (!this.anim && this.controls.update()) busy = true;
    this.renderer.render(this.scene, this.camera);
    this.updatePins(now, busy);
    this.emit('frame', this.camera);
    if (busy || now < this.activeUntil) this.requestRender();
  }

  updatePins(now, moving) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const v = new Vector3();
    const doOcc = !moving || now - this.lastOcclusion > 220;
    if (doOcc) this.lastOcclusion = now;
    for (const p of this.pins) {
      v.copy(p.pos).project(this.camera);
      const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
      const off = v.z > 1 || x < -40 || x > w + 40 || y < -40 || y > h + 40;
      p.x = x; p.y = y; p.off = off;
      p.el.classList.toggle('offscreen', off);
      if (!off) p.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-22px, -50%)`;
      if (doOcc && !off) p.el.classList.toggle('occluded', this.isOccluded(p.pos));
    }
    this.declutter();
  }

  // Hide a pin's label when it would cover another pin or a label with higher priority (active > NFC > other stops).
  declutter() {
    const boxes = [];
    const hit = (a) => boxes.some((b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0);
    const live = this.pins.filter((p) => !p.off);
    for (const p of live) boxes.push({ x0: p.x - 16, x1: p.x + 16, y0: p.y - 16, y1: p.y + 16 });
    for (const p of [...live].sort((a, b) => (a.priority ?? 9) - (b.priority ?? 9))) {
      const lab = p.label || (p.label = p.el.querySelector('.label'));
      if (!lab) continue;
      if (p.labelW == null || p.labelW === 0) p.labelW = lab.offsetWidth;
      const box = { x0: p.x + 18, x1: p.x + 24 + p.labelW, y0: p.y - 13, y1: p.y + 13 };
      const others = boxes.filter((b) => !(b.x0 === p.x - 16 && b.y0 === p.y - 16));
      const clash = others.some((b) => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0);
      p.el.classList.toggle('collide', clash && p.priority !== 0);
      if (!clash || p.priority === 0) boxes.push(box);
    }
  }

  bindTap() {
    let down = null;
    const ray = new Raycaster();
    this.canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    this.canvas.addEventListener('pointerup', (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t;
      down = null;
      if (moved > 8 || dt > 400) return;
      const r = this.canvas.getBoundingClientRect();
      const ndc = new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      const hit = ray.intersectObjects(this.meshes, false)[0];
      if (hit) this.emit('tap', hit.object.userData.zone, hit.point);
    });
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyViewOffset();
    this.requestRender();
    this.emit('resize');
  }

  azimuth() { return this.controls.getAzimuthalAngle(); }
}
