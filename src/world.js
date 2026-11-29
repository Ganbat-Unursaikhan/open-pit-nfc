// Moving machines, lights and day/night for the 3D model, in the style of the team's presentation model.
// Every route, machine and light sits where data/scene.json puts it (tools/build_scene.py makes that file from the
// print STL), so the printed shape of the mine is never changed. Machines are drawn about two times their real size
// so they can be seen on a 2.5 km model. Machine shapes follow the presentation (taniltsuulga) model.
import {
  AdditiveBlending, BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry,
  DirectionalLight, Float32BufferAttribute, Fog, Group, HemisphereLight, InstancedMesh, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, QuadraticBezierCurve3, Quaternion, SphereGeometry, SpotLight, TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (t) => t * t * (3 - 2 * t);
const box = (x, y, z) => new BoxGeometry(x, y, z);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
function trap(u, a = 0.12) {                       // travel with gentle start and stop
  const vm = 1 / (1 - a);
  if (u < a) return (vm * u * u) / (2 * a);
  if (u > 1 - a) { const w = 1 - u; return 1 - (vm * w * w) / (2 * a); }
  return vm * (u - a / 2);
}

function part(geo, mat, x, y, z, parent, opts = {}) {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = opts.cast !== false;
  m.receiveShadow = opts.receive !== false;
  if (opts.keep) m.userData.keep = true;
  parent.add(m);
  return m;
}

// Merge each group's still parts by material: far fewer draw calls, same look. Moving parts stay in their own groups.
function bake(root) {
  const holders = [];
  root.traverse((o) => {
    if (o.children.some((c) => c.isMesh && !c.isInstancedMesh && !c.children.length && !c.userData.keep)) holders.push(o);
  });
  for (const node of holders) {
    const byMat = new Map();
    for (const c of [...node.children]) {
      if (!c.isMesh || c.isInstancedMesh || c.children.length || c.userData.keep) continue;
      c.updateMatrix();
      const g = c.geometry.clone().applyMatrix4(c.matrix);
      const e = byMat.get(c.material) || { geos: [], meshes: [], cast: false, receive: false };
      e.geos.push(g); e.meshes.push(c); e.cast ||= c.castShadow; e.receive ||= c.receiveShadow;
      byMat.set(c.material, e);
    }
    for (const [mat, e] of byMat) {
      if (e.geos.length < 2) continue;
      const geo = mergeGeometries(e.geos);
      if (!geo) continue;
      for (const c of e.meshes) node.remove(c);
      const m = new Mesh(geo, mat);
      m.castShadow = e.cast; m.receiveShadow = e.receive;
      node.add(m);
    }
  }
}

export class World {
  constructor(viewer, data, { reduced = false, mobile = false } = {}) {
    this.v = viewer;
    this.scene = viewer.scene;
    this.data = data;
    this.k = data.k;
    this.reduced = reduced;
    this.mobile = mobile;
    this.time = 3;
    this.night = 0;
    this.nightTarget = 0;
    this.glowMats = [];
    this.pools = [];
    this.spots = [];
    this.poolMeshes = [];
    this._p = V(); this._t = V(); this._w = V(); this._a = V(); this._b = V(); this._q = new Quaternion();
    this.groundY = data.frame.bottom[0][1] - 0.6;

    this.materials();
    this.lights();
    this.table();
    this.ledFrame();
    this.PSpoil = this.makeParticles(this.mat.ob, 360);
    this.PCoal = this.makeParticles(this.mat.coal, 200);
    this.poleLights();
    this.routes();
    this.shovels();
    this.dragline();
    this.extras();
    this.applyLight(0);
    this.step(0);
  }

  get animating() { return !this.reduced || this.night !== this.nightTarget; }

  // ------------------------------------------------------------ materials
  materials() {
    const M = (c, o = {}) => new MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.05, ...o });
    this.mat = {
      yellow: M(0xe5ad1c, { roughness: 0.5 }), orange: M(0xdf6f1f, { roughness: 0.5 }), dark: M(0x2b2f33, { roughness: 0.8 }),
      tire: M(0x1a1b1d, { roughness: 0.95 }), glass: M(0x1d2b35, { roughness: 0.15, metalness: 0.3 }), white: M(0xd9d5ca, { roughness: 0.55 }),
      boom: M(0xe3a11f, { roughness: 0.45, metalness: 0.2 }), steel: M(0x7d868d, { roughness: 0.4, metalness: 0.5 }),
      coal: M(0x121316, { roughness: 0.35, metalness: 0.1 }), ob: M(0x8b785f, { roughness: 0.95 }), rope: M(0x222326, { roughness: 0.6, metalness: 0.4 }),
      table: M(0x24211f, { roughness: 0.85 }), shop: M(0x8d969c), roof: M(0x2f6aa3),
    };
    const E = (color, day, night, base = 0x111111) => {
      const m = new MeshStandardMaterial({ color: base, emissive: color, emissiveIntensity: day, roughness: 0.4 });
      this.glowMats.push([m, day, night]);
      return m;
    };
    this.em = {
      groove: E(0xff9a2e, 0.35, 4.5), wire: E(0xffd9a0, 0.3, 2.6), bulb: E(0xfff0c8, 0.6, 5), led: E(0xa8e6ff, 0.5, 2.4),
      head: E(0xfff6dd, 0.4, 4), tower: E(0xfff3d6, 0.5, 6), cabin: E(0xffd27a, 0.15, 2.2),
    };
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const glowTex = new CanvasTexture(c);
    const Pool = (color, day, night) => {
      const m = new MeshBasicMaterial({ map: glowTex, color, transparent: true, opacity: day, blending: AdditiveBlending, depthWrite: false });
      this.pools.push([m, day, night]);
      return m;
    };
    this.poolMat = { truck: Pool(0xff9a2e, 0, 0.95), pole: Pool(0xffc477, 0, 0.55), tower: Pool(0xfff0d0, 0, 0.5), frame: Pool(0x62d2ff, 0, 0.32) };
  }

  poolPlane(m, w, h) {
    const p = new Mesh(new PlaneGeometry(w, h), m);
    p.rotation.x = -Math.PI / 2;
    p.renderOrder = 2;
    this.poolMeshes.push(p);
    return p;
  }

  // ------------------------------------------------------------ lights, table, LED frame
  lights() {
    const s = this.scene;
    this.hemi = new HemisphereLight(0xe1ebf5, 0x5d4e3d, 1.15);
    this.sun = new DirectionalLight(0xfff1dc, 2.6);
    this.sun.position.copy(V(38, 62, 34).normalize().multiplyScalar(4200));
    this.sun.target.position.set(0, -60, 0);
    this.sun.castShadow = true;
    const size = this.mobile ? 1024 : 2048;
    this.sun.shadow.mapSize.set(size, size);
    Object.assign(this.sun.shadow.camera, { left: -1750, right: 1750, top: 1550, bottom: -1550, near: 2200, far: 6400 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 1.4;
    this.moon = new DirectionalLight(0x8aa5ff, 0);
    this.moon.position.set(-1600, 2700, 1100);
    s.add(this.hemi, this.sun, this.sun.target, this.moon);
    this.dayBg = new Color(0x26313b);
    this.nightBg = new Color(0x05080d);
    s.background = this.dayBg.clone();
  }

  table() {
    const t = new Mesh(box(14000, 60, 10500), this.mat.table);
    t.position.set(0, this.groundY - 30.5, 60);
    t.receiveShadow = true;
    this.scene.add(t);
    this.scene.fog = new Fog(0x26313b, 6000, 12000);       // the far edge of the table fades into the background
  }

  ledFrame() {
    for (const key of ['top', 'bottom']) {
      const pts = this.data.frame[key].map((p) => V(...p));
      const curve = new CatmullRomCurve3(pts, true, 'catmullrom', 0.05);
      this.scene.add(new Mesh(new TubeGeometry(curve, pts.length * 4, key === 'top' ? 2.4 : 3.2, 6, true), this.em.led));
    }
    const fp = this.poolPlane(this.poolMat.frame, 3900, 2950);
    fp.position.set(0, this.groundY + 0.4, 40);
    this.scene.add(fp);
  }

  // ------------------------------------------------------------ light poles (printed): glowing lamps, wire, light pools
  poleLights() {
    const { chains, lampRadius } = this.data.poles;
    const bulbs = [], wires = [], pools = [];
    for (const ch of chains) {
      ch.forEach(([x, yl, z, yg], i) => {
        bulbs.push(new SphereGeometry(lampRadius + 0.6, 16, 12).translate(x, yl, z));
        pools.push(new PlaneGeometry(120, 120).rotateX(-Math.PI / 2).translate(x, yg + 0.8, z));
        if (i < ch.length - 1) {
          const [x2, yl2, z2] = ch[i + 1];
          const a = V(x, yl, z), b = V(x2, yl2, z2), m = a.clone().lerp(b, 0.5);
          m.y -= 16;
          wires.push(new TubeGeometry(new QuadraticBezierCurve3(a, m, b), 18, 1.1, 5));
        }
      });
    }
    this.scene.add(new Mesh(mergeGeometries(bulbs), this.em.bulb));
    if (wires.length) this.scene.add(new Mesh(mergeGeometries(wires), this.em.wire));
    const pm = new Mesh(mergeGeometries(pools), this.poolMat.pole);
    pm.renderOrder = 2;
    this.poolMeshes.push(pm);
    this.scene.add(pm);
  }

  // ------------------------------------------------------------ particles (spoil and coal falling from buckets)
  makeParticles(mat, n) {
    const im = new InstancedMesh(box(3.4, 2.8, 3.2), mat, n);
    im.castShadow = false;
    im.frustumCulled = false;
    const o = new Object3D();
    o.scale.setScalar(0);
    o.updateMatrix();
    const st = [];
    for (let i = 0; i < n; i++) { im.setMatrixAt(i, o.matrix); st.push({ p: V(), v: V(), life: 0, rot: Math.random() * 6 }); }
    this.scene.add(im);
    return { im, st, next: 0, o, busy: false };
  }

  emit(P, pos, n, spread, vel) {
    for (let k = 0; k < n; k++) {
      const s = P.st[P.next];
      P.next = (P.next + 1) % P.st.length;
      s.p.copy(pos).add(V((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread * 0.5, (Math.random() - 0.5) * spread));
      s.v.copy(vel).add(V((Math.random() - 0.5) * 16, Math.random() * 8, (Math.random() - 0.5) * 16));
      s.life = 1.6 + Math.random() * 0.6;
    }
    P.busy = true;
  }

  stepParticles(P, dt) {
    if (!P.busy) return;
    let any = false;
    for (let i = 0; i < P.st.length; i++) {
      const s = P.st[i];
      if (s.life <= 0) continue;
      any = true;
      s.life -= dt;
      s.v.y -= 420 * dt;
      s.p.addScaledVector(s.v, dt);
      const gh = this.v.heightAt(s.p.x, s.p.z);
      if (gh > -1e8 && s.p.y < gh + 1) { s.p.y = gh + 1; s.v.set(0, 0, 0); }
      P.o.position.copy(s.p);
      P.o.rotation.set(s.rot, s.rot * 0.7, 0);
      P.o.scale.setScalar(s.life > 0 ? Math.min(1, s.life * 2) : 0);
      P.o.updateMatrix();
      P.im.setMatrixAt(i, P.o.matrix);
    }
    P.im.instanceMatrix.needsUpdate = true;
    P.busy = any;
  }

  // ------------------------------------------------------------ dump trucks
  makeTruck(loadMat) {
    const g = new Group();
    const m = this.mat;
    const wg = new CylinderGeometry(0.135, 0.135, 0.11, 14).rotateX(Math.PI / 2);
    const wg2 = new CylinderGeometry(0.135, 0.135, 0.2, 14).rotateX(Math.PI / 2);
    part(wg, m.tire, 0.33, 0.135, 0.22, g); part(wg, m.tire, 0.33, 0.135, -0.22, g);
    part(wg2, m.tire, -0.25, 0.135, 0.18, g); part(wg2, m.tire, -0.25, 0.135, -0.18, g);
    part(box(0.86, 0.08, 0.3), m.dark, 0, 0.22, 0, g);
    part(box(0.2, 0.19, 0.44), m.yellow, 0.37, 0.32, 0, g);
    part(box(0.15, 0.15, 0.16), m.yellow, 0.39, 0.49, 0.13, g);
    part(box(0.02, 0.08, 0.13), m.glass, 0.465, 0.51, 0.13, g, { cast: false });
    for (const z of [0.15, -0.15]) part(box(0.02, 0.04, 0.07), this.em.head, 0.475, 0.3, z, g, { cast: false });
    const bed = new Group();
    bed.position.set(-0.44, 0.3, 0);
    g.add(bed);
    part(box(0.72, 0.2, 0.5), m.yellow, 0.36, 0.1, 0, bed);
    part(box(0.2, 0.03, 0.5), m.yellow, 0.8, 0.24, 0, bed);
    const load = part(box(0.62, 0.14, 0.42).translate(0, 0.07, 0), loadMat, 0.35, 0.14, 0, bed, { keep: true });
    const glow = this.poolPlane(this.poolMat.truck, 2.2, 1.6);
    glow.position.y = 0.03;
    glow.userData.keep = true;
    g.add(glow);
    bake(g);
    g.scale.setScalar(this.k.truck);
    return { g, bed, load };
  }

  routes() {
    this.routeList = [];
    this.routeById = {};
    const loadMat = { ob: this.mat.ob, coal: this.mat.coal };
    for (const r of this.data.routes) {
      const pts = r.loop.map((p) => V(...p));
      const curve = new CatmullRomCurve3(pts, true, 'centripetal');
      const len = curve.getLength();
      const N = Math.max(200, Math.round(len / 2.5));
      const P = curve.getSpacedPoints(N);
      const nearest = (q) => { let bi = 0, bd = Infinity; P.forEach((p, i) => { const d = p.distanceToSquared(q); if (d < bd) { bd = d; bi = i; } }); return (bi / N) * len; };
      const R = { ...r, P, N, len, sLoad: nearest(pts[0]), sDump: nearest(pts[r.iDump]), trucks: [] };
      R.d1 = (R.sDump - R.sLoad + len) % len;
      R.d2 = len - R.d1;
      R.Tc = r.tLoad + R.d1 / r.speed + r.tDump + R.d2 / r.speed;
      R.P2 = r.load === 'coal' ? this.PCoal : this.PSpoil;
      for (let i = 0; i < r.trucks; i++) {
        const t = this.makeTruck(loadMat[r.load] || this.mat.ob);
        this.scene.add(t.g);
        R.trucks.push({ ...t, off: (i * R.Tc) / r.trucks });
      }
      // glowing strip under the truck lanes (the LED groove of the exhibit model)
      const pos = [], ind = [];
      for (let i = 0; i <= N; i += 2) {
        const p = P[i], q = P[Math.min(N, i + 2)], o = P[Math.max(0, i - 2)];
        const d = V(q.x - o.x, 0, q.z - o.z).normalize();
        const nx = -d.z * 1.5, nz = d.x * 1.5;
        pos.push(p.x + nx, p.y + 0.7, p.z + nz, p.x - nx, p.y + 0.7, p.z - nz);
      }
      for (let i = 0; i < pos.length / 6 - 1; i++) { const a = i * 2; ind.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      const gg = new BufferGeometry();
      gg.setAttribute('position', new Float32BufferAttribute(pos, 3));
      gg.setIndex(ind);
      gg.computeVertexNormals();
      this.scene.add(new Mesh(gg, this.em.groove));
      this.routeList.push(R);
      this.routeById[r.id] = R;
    }
  }

  routeAt(R, s, out, tan) {
    const f = ((((s % R.len) + R.len) % R.len) / R.len) * R.N, i = Math.floor(f), u = f - i;
    out.lerpVectors(R.P[i], R.P[Math.min(R.N, i + 1)], u);
    const a = R.P[Math.max(0, i - 3)], b = R.P[Math.min(R.N, i + 4)];
    tan.subVectors(b, a).normalize();
  }

  updateTrucks(time) {
    const p = this._p, t = this._t, w = this._w;
    for (const R of this.routeList) {
      const T1 = R.d1 / R.speed, T2 = R.d2 / R.speed;
      for (const tk of R.trucks) {
        let tt = (((time + tk.off) % R.Tc) + R.Tc) % R.Tc, s, state, k = 0;
        if (tt < R.tLoad) { s = R.sLoad; state = 0; k = tt / R.tLoad; }
        else if ((tt -= R.tLoad) < T1) { s = R.sLoad + R.d1 * trap(tt / T1); state = 1; }
        else if ((tt -= T1) < R.tDump) { s = R.sDump; state = 2; k = tt / R.tDump; }
        else { tt -= R.tDump; s = R.sDump + R.d2 * trap(tt / T2); state = 3; }
        this.routeAt(R, s, p, t);
        tk.g.position.copy(p);
        const yaw = Math.atan2(-t.z, t.x), pitch = Math.atan2(t.y, Math.hypot(t.x, t.z));
        tk.g.rotation.set(0, yaw, pitch, 'YXZ');
        tk.load.visible = state === 0 || state === 1 || (state === 2 && k < 0.55);
        tk.load.scale.y = state === 0 ? Math.max(0.05, k) : state === 2 ? Math.max(0.05, 1 - k * 1.8) : 1;
        tk.bed.rotation.z = state === 2 ? Math.sin(Math.PI * k) * 0.95 : 0;
        if (state === 2 && k > 0.25 && k < 0.6 && Math.random() < 0.7) {
          w.set(-0.55, 0.35, 0);
          tk.g.localToWorld(w);
          t.set(-Math.cos(yaw), 0, Math.sin(yaw)).multiplyScalar(34);
          this.emit(R.P2, w, 1, 8, t);
        }
      }
    }
  }

  // ------------------------------------------------------------ excavators
  makeExcavator(colorMat) {
    const g = new Group();
    const m = this.mat;
    part(box(1.0, 0.18, 0.22), m.dark, 0, 0.09, 0.29, g); part(box(1.0, 0.18, 0.22), m.dark, 0, 0.09, -0.29, g);
    part(box(0.5, 0.12, 0.42), m.dark, 0, 0.24, 0, g);
    const up = new Group(); up.position.y = 0.3; g.add(up);
    part(box(0.74, 0.3, 0.6), colorMat, -0.08, 0.15, 0, up); part(box(0.16, 0.24, 0.58), m.dark, -0.5, 0.14, 0, up);
    part(box(0.2, 0.2, 0.2), colorMat, 0.2, 0.4, 0.18, up); part(box(0.02, 0.12, 0.16), m.glass, 0.305, 0.42, 0.18, up, { cast: false });
    part(box(0.03, 0.04, 0.18), this.em.head, 0.29, 0.33, -0.05, up, { cast: false });
    const boom = new Group(); boom.position.set(0.22, 0.24, 0); up.add(boom);
    part(box(0.62, 0.11, 0.12), colorMat, 0.31, 0, 0, boom);
    const stick = new Group(); stick.position.set(0.62, 0, 0); boom.add(stick);
    part(box(0.45, 0.09, 0.1), colorMat, 0.225, 0, 0, stick);
    const bk = new Group(); bk.position.set(0.45, 0, 0); stick.add(bk);
    part(box(0.24, 0.2, 0.3), m.dark, 0.08, -0.06, 0, bk);
    bake(g);
    return { g, up, boom, stick, bk };
  }

  shovels() {
    this.shovelList = [];
    const POSE = { low: [0.35, -1.25, -0.4], high: [0.8, -0.55, 0.25], carry: [0.85, -1.0, 0.35], dump: [0.85, -1.0, -1.3] };
    this.POSE = POSE;
    for (const s of this.data.shovels) {
      const e = this.makeExcavator(s.color === 'orange' ? this.mat.orange : this.mat.yellow);
      e.g.position.fromArray(s.pos);
      e.g.scale.setScalar(this.k.shovel);
      this.scene.add(e.g);
      let truck;
      if (s.route && this.routeById[s.route]) {
        const R = this.routeById[s.route];
        this.routeAt(R, R.sLoad, this._p, this._t);
        truck = [this._p.x, this._p.z];
      } else if (s.truck) {
        const t = this.makeTruck(s.spill === 'coal' ? this.mat.coal : this.mat.ob);
        t.g.position.fromArray(s.truck);
        t.g.rotation.y = s.truckYaw || 0;
        t.load.scale.y = 0.6;
        this.scene.add(t.g);
        truck = [s.truck[0], s.truck[2]];
      }
      const dx = truck[0] - s.pos[0], dz = truck[1] - s.pos[2];
      e.digYaw = s.dig;
      e.swing = wrap(Math.atan2(-dz, dx) - s.dig);
      e.P = s.spill === 'coal' ? this.PCoal : this.PSpoil;
      e.period = s.period;
      e.phase = Math.random() * s.period;
      this.shovelList.push(e);
    }
  }

  setPose(e, a, b, u) {
    const p = this.POSE[a], q = this.POSE[b];
    e.boom.rotation.z = lerp(p[0], q[0], u);
    e.stick.rotation.z = lerp(p[1], q[1], u);
    e.bk.rotation.z = lerp(p[2], q[2], u);
  }

  updateShovels(time) {
    for (const e of this.shovelList) {
      const p = ((time + e.phase) % e.period) / e.period;
      let yaw = e.digYaw;
      if (p < 0.3) this.setPose(e, 'low', 'high', sstep(p / 0.3));
      else if (p < 0.5) { const u = sstep((p - 0.3) / 0.2); this.setPose(e, 'high', 'carry', u); yaw = e.digYaw + e.swing * u; }
      else if (p < 0.62) {
        const u = (p - 0.5) / 0.12;
        this.setPose(e, 'carry', 'dump', sstep(Math.min(1, u * 1.6)));
        yaw = e.digYaw + e.swing;
        if (u > 0.35 && u < 0.7 && Math.random() < 0.6) { e.bk.getWorldPosition(this._w); this.emit(e.P, this._w, 1, 4, V(0, -10, 0)); }
      } else if (p < 0.85) { const u = sstep((p - 0.62) / 0.23); this.setPose(e, 'dump', 'high', u); yaw = e.digYaw + e.swing * (1 - u); }
      else this.setPose(e, 'high', 'low', sstep((p - 0.85) / 0.15));
      e.up.rotation.y = yaw;
    }
  }

  // ------------------------------------------------------------ dragline
  dragline() {
    const d = this.data.dragline, K = this.k.dragline;
    const DL = (this.DL = { base: V(...d.base), dig0: V(...d.dig0), dig1: V(...d.dig1), dumpP: V(...d.dump), high: d.high, carry: d.carry });
    const m = this.mat;
    const g = new Group(); g.position.copy(DL.base); g.scale.setScalar(K); this.scene.add(g);
    part(new CylinderGeometry(0.78, 0.82, 0.2, 32), m.dark, 0, 0.1, 0, g);
    part(box(1.8, 0.17, 0.4), m.dark, -0.1, 0.09, 0.98, g); part(box(1.8, 0.17, 0.4), m.dark, -0.1, 0.09, -0.98, g);
    const house = new Group(); house.position.y = 0.2; g.add(house); DL.house = house;
    part(box(2.3, 0.82, 1.42), m.white, -0.25, 0.41, 0, house); part(box(2.1, 0.1, 1.3), m.dark, -0.3, 0.87, 0, house);
    part(box(2.32, 0.07, 1.44), m.orange, -0.25, 0.3, 0, house); part(box(0.42, 0.36, 0.38), m.white, 0.82, 0.34, 0.5, house);
    part(box(0.02, 0.16, 0.3), m.glass, 1.035, 0.4, 0.5, house, { cast: false });
    for (const z of [0.72, -0.72]) part(box(1.7, 0.06, 0.01), this.em.cabin, -0.3, 0.62, z, house, { cast: false });
    part(box(0.04, 0.06, 0.4), this.em.head, 0.92, 0.72, -0.2, house, { cast: false });
    // lattice boom: length in metres from the scene data, at its working angle
    const ang = (d.boomDeg * Math.PI) / 180, L = d.boomLen / K, foot = V(0.75, 0.45, 0);
    const tip = V(foot.x + L * Math.cos(ang), foot.y + L * Math.sin(ang), 0);
    DL.tipLocal = tip.clone().add(V(0.08, -0.12, 0));
    const ax = V(Math.cos(ang), Math.sin(ang), 0), upv = V(-Math.sin(ang), Math.cos(ang), 0), zz = V(0, 0, 1), segs = 16, geos = [];
    const corner = (s, a, b) => { const c = foot.clone().addScaledVector(ax, L * s); const hh = lerp(0.16, 0.06, s) + 0.1 * Math.sin(Math.PI * s), hw = lerp(0.42, 0.09, s); return c.addScaledVector(upv, a * hh).addScaledVector(zz, b * hw); };
    const strut = (a, b, r) => { const dd = V().subVectors(b, a), l = dd.length(), c = new CylinderGeometry(r, r, l, 5, 1, true); c.translate(0, l / 2, 0); c.applyQuaternion(new Quaternion().setFromUnitVectors(V(0, 1, 0), dd.normalize())); c.translate(a.x, a.y, a.z); return c; };
    const C4 = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
    for (let i = 0; i < segs; i++) {
      const s0 = i / segs, s1 = (i + 1) / segs;
      for (let c = 0; c < 4; c++) {
        const [a, b] = C4[c], [a2, b2] = C4[(c + 1) % 4];
        geos.push(strut(corner(s0, a, b), corner(s1, a, b), 0.04));
        geos.push(strut(i % 2 ? corner(s0, a, b) : corner(s0, a2, b2), i % 2 ? corner(s1, a2, b2) : corner(s1, a, b), 0.018));
      }
    }
    const apex = V(-0.35, 2.4, 0);
    for (const z of [0.48, -0.48]) { geos.push(strut(V(0.45, 0.86, z), apex, 0.045)); geos.push(strut(V(-1.15, 0.86, z), apex, 0.04)); }
    const bm = new Mesh(mergeGeometries(geos), m.boom); bm.castShadow = true; bm.userData.keep = true; house.add(bm);
    const pend = new Mesh(mergeGeometries([strut(apex, corner(0.55, 1, 0), 0.016), strut(apex, corner(1, 1, 0), 0.016)]), m.rope);
    pend.userData.keep = true; house.add(pend);
    part(new CylinderGeometry(0.13, 0.13, 0.12, 14).rotateX(Math.PI / 2), m.steel, DL.tipLocal.x, DL.tipLocal.y + 0.08, 0, house);
    bake(g);
    // bucket and ropes live in world space
    const bucket = new Group(); bucket.scale.setScalar(K); this.scene.add(bucket); DL.bucket = bucket;
    part(box(0.6, 0.3, 0.48), m.dark, 0, 0.15, 0, bucket); part(box(0.05, 0.05, 0.52), m.steel, 0.3, 0.32, 0, bucket);
    DL.load = part(box(0.5, 0.12, 0.4), m.ob, 0, 0.3, 0, bucket, { keep: true });
    const rg = new CylinderGeometry(0.9, 0.9, 1, 6); rg.translate(0, 0.5, 0);
    DL.hoist = new Mesh(rg, m.rope); DL.drag = new Mesh(rg, m.rope);
    DL.hoist.castShadow = DL.drag.castShadow = true;
    this.scene.add(DL.hoist, DL.drag);
    const dir = (p) => Math.atan2(-(p.z - DL.base.z), p.x - DL.base.x);
    DL.yawDig = dir(DL.dig0); DL.yawDump = dir(DL.dumpP);
    DL.rDump = Math.hypot(DL.dumpP.x - DL.base.x, DL.dumpP.z - DL.base.z);
    DL.emitAcc = 0;
  }

  polar(yaw, r, y, out) { const b = this.DL.base; return out.set(b.x + Math.cos(yaw) * r, y, b.z - Math.sin(yaw) * r); }

  orient(mesh, a, b) {
    const d = this._q;
    const v = V().subVectors(b, a), l = v.length();
    mesh.position.copy(a);
    d.setFromUnitVectors(V(0, 1, 0), v.multiplyScalar(1 / Math.max(l, 1e-4)));
    mesh.quaternion.copy(d);
    mesh.scale.set(1, l, 1);
  }

  updateDragline(time, dt) {
    const DL = this.DL, T = 14, p = time % T, b = this._b;
    const [rHi, yHi] = DL.high, [rCa, yCa] = DL.carry;
    const r0 = Math.hypot(DL.dig0.x - DL.base.x, DL.dig0.z - DL.base.z);
    const a1 = Math.atan2(-(DL.dig1.z - DL.base.z), DL.dig1.x - DL.base.x), r1 = Math.hypot(DL.dig1.x - DL.base.x, DL.dig1.z - DL.base.z);
    let yaw, tilt = 0, fill = 0;
    if (p < 1.6) { const u = sstep(p / 1.6); yaw = DL.yawDig; this.polar(yaw, lerp(rHi, r0, u), lerp(yHi, DL.dig0.y, u), b); }
    else if (p < 5.6) {
      const u = sstep((p - 1.6) / 4); b.lerpVectors(DL.dig0, DL.dig1, u); yaw = Math.atan2(-(b.z - DL.base.z), b.x - DL.base.x); fill = (p - 1.6) / 4;
      if (Math.random() < 0.25) this.emit(this.PSpoil, b, 1, 6, V(0, 18, 0));
    } else if (p < 7.2) { const u = sstep((p - 5.6) / 1.6); yaw = a1; this.polar(yaw, lerp(r1, rCa, u), lerp(DL.dig1.y, yCa, u), b); fill = 1; }
    else if (p < 9.8) { const u = sstep((p - 7.2) / 2.6); yaw = lerp(a1, DL.yawDump, u); this.polar(yaw, lerp(rCa, DL.rDump, u), lerp(yCa, DL.dumpP.y, u), b); fill = 1; }
    else if (p < 11) {
      const u = (p - 9.8) / 1.2; yaw = DL.yawDump; this.polar(yaw, DL.rDump, DL.dumpP.y, b);
      tilt = Math.sin((Math.min(1, u * 1.5) * Math.PI) / 2) * 1.5; fill = Math.max(0, 1 - u * 1.6);
      DL.emitAcc += dt * 70;
      while (DL.emitAcc > 1) { DL.emitAcc--; this.emit(this.PSpoil, b, 1, 14, V(-14, -6, 0)); }
    } else { const u = sstep((p - 11) / 3); yaw = lerp(DL.yawDump, DL.yawDig, u); this.polar(yaw, lerp(DL.rDump, rHi, u), lerp(DL.dumpP.y, yHi, u), b); tilt = 1.5 * (1 - Math.min(1, u * 3)); }
    DL.house.rotation.y = yaw;
    DL.bucket.position.copy(b);
    DL.bucket.rotation.set(0, yaw, tilt, 'YXZ');
    DL.load.visible = fill > 0.02;
    DL.load.scale.set(1, Math.max(0.05, fill), 1);
    DL.house.updateMatrixWorld();
    const tipW = this._a.copy(DL.tipLocal); DL.house.localToWorld(tipW);
    const K = this.k.dragline;
    const ra = V(0, 0.45 * K, 0).applyEuler(DL.bucket.rotation).add(b);
    this.orient(DL.hoist, ra, tipW);
    const fl = V(1.0, 0.25, 0); DL.house.localToWorld(fl);
    const rb = V(0.32 * K, 0.12 * K, 0).applyEuler(DL.bucket.rotation).add(b);
    this.orient(DL.drag, fl, rb);
  }

  // ------------------------------------------------------------ dozers, drill, coal pile, light towers
  extras() {
    const m = this.mat;
    this.dozers = this.data.dozers.map((d) => {
      const g = new Group();
      part(box(0.6, 0.14, 0.16), m.dark, 0, 0.07, 0.2, g); part(box(0.6, 0.14, 0.16), m.dark, 0, 0.07, -0.2, g);
      part(box(0.5, 0.22, 0.4), m.yellow, -0.02, 0.25, 0, g); part(box(0.2, 0.2, 0.26), m.yellow, -0.1, 0.46, 0, g);
      part(box(0.06, 0.2, 0.62), m.dark, 0.38, 0.13, 0, g);
      part(box(0.02, 0.04, 0.12), this.em.head, 0.0, 0.5, 0.0, g, { cast: false });
      bake(g);
      g.scale.setScalar(this.k.dozer);
      const a = V(...d.a), b = V(...d.b);
      g.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x);
      this.scene.add(g);
      return { g, a, b, ph: Math.random() * 6 };
    });

    const dr = this.data.drill;
    if (dr) {
      const g = new Group();
      part(box(0.9, 0.16, 0.2), m.dark, 0, 0.08, 0.24, g); part(box(0.9, 0.16, 0.2), m.dark, 0, 0.08, -0.24, g);
      part(box(0.8, 0.3, 0.5), m.yellow, 0, 0.3, 0, g); part(box(0.08, 1.8, 0.1), m.yellow, 0.38, 1.1, 0, g);
      part(box(0.04, 1.2, 0.04), m.steel, 0.3, 0.8, 0.12, g);
      bake(g);
      g.position.fromArray(dr.pos); g.rotation.y = dr.yaw || 0; g.scale.setScalar(this.k.drill);
      this.scene.add(g);
      const hm = new InstancedMesh(new CylinderGeometry(2.2, 2.2, 0.8, 10), m.coal, dr.holes.length);
      const o = new Object3D();
      dr.holes.forEach((h, i) => { o.position.set(h[0], h[1] + 0.4, h[2]); o.updateMatrix(); hm.setMatrixAt(i, o.matrix); });
      this.scene.add(hm);
    }

    const sp = this.data.stockpile;
    if (sp) {
      const c = new Mesh(new ConeGeometry(sp.r, sp.h, 28), m.coal);
      c.position.set(sp.pos[0], sp.pos[1] + sp.h / 2, sp.pos[2]);
      c.castShadow = c.receiveShadow = true;
      this.scene.add(c);
    }

    const K = this.k.tower;
    for (const t of this.data.towers) {
      const g = new Group(); g.position.fromArray(t.pos); g.scale.setScalar(K); this.scene.add(g);
      part(box(0.42, 0.16, 0.26), m.yellow, 0, 0.08, 0, g);
      part(new CylinderGeometry(0.03, 0.035, 1.9, 6), m.steel, 0, 1.1, 0, g);
      const head = new Group(); head.position.y = 2.05; g.add(head);
      part(box(0.42, 0.24, 0.06), m.dark, 0, 0, 0, head);
      for (const [a, b] of [[-0.1, 0.06], [0.1, 0.06], [-0.1, -0.06], [0.1, -0.06]]) part(box(0.15, 0.1, 0.02), this.em.tower, a, b, 0.035, head, { cast: false });
      g.updateMatrixWorld(true);
      head.lookAt(V(...t.aim));
      bake(g);
      const hw = V(0, 2.05, 0); g.localToWorld(hw);
      const spot = new SpotLight(0xfff0d2, 0, 1400, 0.62, 0.65, 1.1);
      spot.position.copy(hw);
      spot.target.position.fromArray(t.aim);
      this.scene.add(spot, spot.target);
      this.spots.push(spot);
      const pl = this.poolPlane(this.poolMat.tower, 360, 360);
      pl.position.set(t.aim[0], t.aim[1] + 1.2, t.aim[2]);
      this.scene.add(pl);
    }
  }

  updateDozers(time) {
    for (const d of this.dozers) {
      const u = (Math.sin(time * 0.9 + d.ph) + 1) / 2;
      d.g.position.lerpVectors(d.a, d.b, u);
    }
  }

  // ------------------------------------------------------------ day / night
  setNight(on) {
    this.nightTarget = on ? 1 : 0;
    if (this.reduced) { this.night = this.nightTarget; this.applyLight(this.night); }   // no fade for reduced motion
  }

  applyLight(m) {
    this.hemi.intensity = lerp(1.3, 0.16, m);
    this.hemi.color.setHex(0xe1ebf5).lerp(new Color(0x34476e), m);
    this.sun.intensity = lerp(2.6, 0, m);
    this.moon.intensity = lerp(0, 0.6, m);
    this.sun.castShadow = m < 0.95;
    this.scene.background.copy(this.dayBg).lerp(this.nightBg, m);
    for (const [mm, d, n] of this.glowMats) mm.emissiveIntensity = lerp(d, n, m);
    for (const [mm, d, n] of this.pools) mm.opacity = lerp(d, n, m);
    for (const p of this.poolMeshes) p.visible = p.material.opacity > 0.002;   // no cost for unlit pools by day
    for (const s of this.spots) { s.intensity = lerp(0, 1100, m); s.visible = m > 0.01; }
    const v = this.v;
    v.renderer.toneMappingExposure = lerp(1.12, 1.3, m);
    if (this.scene.fog) this.scene.fog.color.copy(this.scene.background);
    if (v.bloom) {
      v.bloom.strength = lerp(0.1, 0.6, m);
      v.bloom.threshold = lerp(0.95, 0.82, m);
      v.bloom.radius = lerp(0.3, 0.35, m);
    }
    v.useBloom = m > 0.02;
  }

  // advance the machines by dt seconds; returns true while something is still moving
  step(dt) {
    if (this.night !== this.nightTarget) {
      this.night += Math.sign(this.nightTarget - this.night) * dt * 1.4;
      this.night = Math.min(1, Math.max(0, this.night));
      if (Math.abs(this.night - this.nightTarget) < 0.01) this.night = this.nightTarget;
      this.applyLight(this.night);
    }
    if (!this.reduced || dt === 0) {
      this.time += this.reduced ? 0 : dt;
      this.updateTrucks(this.time);
      this.updateShovels(this.time);
      this.updateDragline(this.time, dt);
      this.updateDozers(this.time);
      this.stepParticles(this.PSpoil, dt);
      this.stepParticles(this.PCoal, dt);
    }
    return this.animating;
  }
}
