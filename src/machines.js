// Machines at true size (metres) for the design walk-through, in the style of the 3D model's machines.
// x is forward, y up, z to the machine's left. Moving parts are returned as separate groups.
import {
  BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3, ConeGeometry, PlaneGeometry, DoubleSide,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const M = (c, o = {}) => new MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.05, ...o });
export const MAT = {
  yellow: M(0xe5ad1c, { roughness: 0.5 }), orange: M(0xdf6f1f, { roughness: 0.5 }), dark: M(0x2b2f33, { roughness: 0.8 }),
  tire: M(0x1a1b1d, { roughness: 0.95 }), glass: M(0x23394a, { roughness: 0.15, metalness: 0.3 }), white: M(0xd9d5ca, { roughness: 0.55 }),
  boom: M(0xe3a11f, { roughness: 0.45, metalness: 0.2 }), steel: M(0x7d868d, { roughness: 0.4, metalness: 0.5 }),
  rope: M(0x222326, { roughness: 0.6, metalness: 0.4 }), red: M(0xc23b2a, { roughness: 0.5 }), lamp: M(0xffe9b0, { emissive: 0xffd27a, emissiveIntensity: 1.2 }),
  rock: M(0x8b785f, { roughness: 0.95 }), coal: M(0x16171a, { roughness: 0.4 }),
};

const box = (x, y, z) => new BoxGeometry(x, y, z);
function part(geo, mat, x, y, z, parent, opts = {}) {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = opts.cast !== false;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
// merge a group's direct mesh children by material (fewer draw calls)
function bake(g) {
  const byMat = new Map();
  for (const c of [...g.children]) {
    if (!c.isMesh || c.children.length || c.userData.keep) continue;
    c.updateMatrix();
    const e = byMat.get(c.material) || { geos: [], meshes: [], cast: false };
    e.geos.push(c.geometry.clone().applyMatrix4(c.matrix)); e.meshes.push(c); e.cast ||= c.castShadow;
    byMat.set(c.material, e);
  }
  for (const [mat, e] of byMat) {
    if (e.geos.length < 2) continue;
    for (const c of e.meshes) g.remove(c);
    const m = new Mesh(mergeGeometries(e.geos), mat);
    m.castShadow = e.cast; m.receiveShadow = true;
    g.add(m);
  }
}
const wheel = (r, w) => new CylinderGeometry(r, r, w, 18).rotateX(Math.PI / 2);

// CAT 785C / 777E dump truck: 11.5 m long, 6.6 m wide. Returns { g, bed, load } (bed tilts about z at its hinge).
export function makeTruck({ loadMat = MAT.rock } = {}) {
  const g = new Group();
  const m = MAT;
  for (const z of [2.45, -2.45]) part(wheel(1.35, 1.0), m.tire, 3.55, 1.35, z, g);
  for (const z of [2.2, -2.2]) part(wheel(1.35, 1.9), m.tire, -2.55, 1.35, z, g);
  part(box(9.2, 1.0, 2.4), m.dark, 0.3, 1.75, 0, g);
  part(box(2.0, 2.0, 3.4), m.yellow, 4.6, 2.9, 0, g);                 // engine
  part(box(2.3, 0.35, 6.4), m.yellow, 4.4, 4.05, 0, g);               // deck
  part(box(1.9, 1.9, 1.9), m.yellow, 4.3, 5.1, 2.0, g);               // cab
  part(box(0.05, 0.9, 1.5), m.glass, 5.27, 5.35, 2.0, g, { cast: false });
  part(box(0.12, 0.3, 0.6), m.lamp, 5.6, 3.4, 1.1, g, { cast: false }); part(box(0.12, 0.3, 0.6), m.lamp, 5.6, 3.4, -1.1, g, { cast: false });
  part(box(0.25, 2.6, 0.25), m.yellow, 5.3, 2.6, 2.9, g); part(box(0.25, 2.6, 0.25), m.yellow, 5.3, 2.6, -2.9, g);   // ladder posts
  bake(g);
  const bed = new Group(); bed.position.set(-3.4, 2.55, 0); g.add(bed);         // hinge at the back of the frame
  part(box(7.6, 0.35, 6.3), m.yellow, 3.8, 0.2, 0, bed);                       // floor
  part(box(7.6, 2.2, 0.3), m.yellow, 3.8, 1.3, 3.0, bed); part(box(7.6, 2.2, 0.3), m.yellow, 3.8, 1.3, -3.0, bed);
  part(box(0.35, 2.6, 6.3), m.yellow, 7.45, 1.5, 0, bed);                      // front wall
  part(box(2.3, 0.3, 6.5), m.yellow, 8.6, 2.75, 0, bed);                        // canopy over the cab
  bake(bed);
  const load = new Mesh(box(6.6, 1.0, 5.6).translate(0, 0.5, 0), loadMat);
  load.position.set(3.7, 0.4, 0); load.castShadow = true; load.userData.keep = true;
  bed.add(load);
  return { g, bed, load, set(fill) { load.visible = fill > 0.02; load.scale.set(1, Math.max(0.05, fill) * 2.1, 1); } };
}

// CAT 6040 face shovel: crawlers 8.3 x 6.75 m. Returns parts to pose: up (house, turns about y), boom, stick, bucket.
export function makeShovel(color = MAT.orange) {
  const g = new Group();
  const m = MAT;
  part(box(8.3, 2.48, 1.7), m.dark, 0, 1.24, 2.5, g); part(box(8.3, 2.48, 1.7), m.dark, 0, 1.24, -2.5, g);
  part(box(4.2, 1.1, 3.4), m.dark, 0, 2.6, 0, g);
  bake(g);
  const up = new Group(); up.position.y = 3.1; g.add(up);
  part(box(8.6, 3.6, 6.0), color, -1.6, 1.8, 0, up);
  part(box(2.4, 3.2, 5.8), m.dark, -6.2, 1.6, 0, up);                            // counterweight
  part(box(2.2, 2.3, 2.2), color, 2.0, 4.6, 2.0, up);                             // cab, operator eye about 7 m up
  part(box(0.05, 1.3, 1.8), m.glass, 3.12, 4.8, 2.0, up, { cast: false });
  part(box(1.6, 1.4, 4.6), m.dark, 0.6, 4.2, -0.6, up);
  bake(up);
  const boom = new Group(); boom.position.set(2.4, 2.4, 0); up.add(boom);
  part(box(8.0, 1.5, 1.7), color, 4.0, 0, 0, boom);
  const stick = new Group(); stick.position.set(8.0, 0, 0); boom.add(stick);
  part(box(6.2, 1.1, 1.3), color, 3.1, 0, 0, stick);
  const bucket = new Group(); bucket.position.set(6.2, 0, 0); stick.add(bucket);
  part(box(3.0, 3.4, 4.6), m.dark, 1.2, -1.2, 0, bucket);
  part(box(0.4, 0.4, 4.7), m.steel, 2.7, -2.8, 0, bucket);
  const load = part(box(2.4, 1.0, 4.0), m.rock, 1.1, 0.3, 0, bucket);
  load.castShadow = false;
  return { g, up, boom, stick, bucket, load };
}
// shovel poses: [boom, stick, bucket] angles (radians about z)
// worked out so the bucket reaches the face toe (about 13 m out), the top of the 10 m face, and the truck body
// 8.7 m from the slew centre at about 8 m height (the passport's dumping radius and height)
export const SHOVEL_POSE = {
  dig: [0.17, -1.31, 0.35],     // bucket low at the toe of the face
  crowd: [0.61, -1.05, 0.0],    // pushed up through the face
  carry: [0.96, -1.75, 0.3],    // full bucket lifted to swing
  dump: [1.22, -2.18, -0.9],    // over the truck body, bucket opened
};

// CAT D10 bulldozer: 8.5 m with the blade
export function makeDozer() {
  const g = new Group();
  const m = MAT;
  part(box(5.0, 1.4, 1.0), m.dark, 0, 0.7, 1.6, g); part(box(5.0, 1.4, 1.0), m.dark, 0, 0.7, -1.6, g);
  part(box(4.6, 1.8, 2.4), m.yellow, -0.2, 2.2, 0, g);
  part(box(1.9, 1.7, 2.2), m.yellow, -1.0, 3.9, 0, g);
  part(box(0.05, 1.0, 1.9), m.glass, -0.04, 4.0, 0, g, { cast: false });
  part(box(0.5, 2.0, 4.6), m.yellow, 3.4, 1.0, 0, g);                            // blade
  part(box(1.2, 0.3, 0.3), m.dark, 2.7, 1.5, 1.4, g); part(box(1.2, 0.3, 0.3), m.dark, 2.7, 1.5, -1.4, g);
  part(box(0.6, 1.3, 0.3), m.dark, -2.6, 0.6, 0, g);                             // ripper
  bake(g);
  return { g };
}

// CAT 16M motor grader: 11 m long, blade 4.9 m
export function makeGrader() {
  const g = new Group();
  const m = MAT;
  for (const x of [-3.6, -1.9]) for (const z of [1.25, -1.25]) part(wheel(0.85, 0.75), m.tire, x, 0.85, z, g);
  for (const z of [1.2, -1.2]) part(wheel(0.85, 0.7), m.tire, 4.6, 0.85, z, g);
  part(box(3.4, 1.6, 2.4), m.yellow, -3.0, 2.0, 0, g);                            // engine
  part(box(2.0, 2.4, 2.2), m.yellow, -1.0, 2.9, 0, g);                            // cab
  part(box(0.05, 1.4, 2.0), m.glass, 0.02, 3.2, 0, g, { cast: false });
  part(box(5.6, 0.7, 0.8), m.yellow, 2.2, 2.1, 0, g);                             // front frame
  part(box(1.0, 0.6, 2.6), m.yellow, 4.6, 1.8, 0, g);
  part(box(0.35, 0.9, 4.9).rotateY(0.5), m.steel, 1.6, 0.5, 0, g);                // blade at an angle
  part(box(0.6, 0.6, 0.6), m.dark, 1.6, 1.2, 0, g);
  bake(g);
  return { g };
}

// light vehicle (pickup) with the flag mast that mines use so trucks can see it
export function makeLV() {
  const g = new Group();
  const m = MAT;
  for (const x of [1.6, -1.6]) for (const z of [0.85, -0.85]) part(wheel(0.4, 0.3), m.tire, x, 0.4, z, g);
  part(box(5.2, 0.9, 1.9), m.white, 0, 1.0, 0, g);
  part(box(2.3, 0.9, 1.8), m.white, 0.6, 1.9, 0, g);
  part(box(0.05, 0.7, 1.6), m.glass, 1.77, 1.95, 0, g, { cast: false });
  part(box(0.4, 0.15, 1.2), m.lamp, 0.4, 2.42, 0, g, { cast: false });
  part(new CylinderGeometry(0.04, 0.04, 4.0, 6), m.steel, -2.3, 3.2, 0.7, g);
  part(box(0.02, 0.6, 0.9), m.red, -2.3, 5.0, 1.15, g, { cast: false });
  bake(g);
  return { g };
}

// CAT 8200 walking dragline. Boom length and angle in metres/radians. Returns parts and the boom tip (house space).
export function makeDragline({ boomLen = 100, boomDeg = 32 } = {}) {
  const g = new Group();
  const m = MAT;
  part(new CylinderGeometry(9.5, 10, 2.2, 36), m.dark, 0, 1.1, 0, g);
  part(box(18, 1.8, 4.5), m.dark, -1, 1.0, 11.5, g); part(box(18, 1.8, 4.5), m.dark, -1, 1.0, -11.5, g);   // walking shoes
  bake(g);
  const house = new Group(); house.position.y = 2.2; g.add(house);
  part(box(24, 9, 15), m.white, -3, 4.5, 0, house);
  part(box(24.2, 0.8, 15.2), m.orange, -3, 3.2, 0, house);
  part(box(22, 1.1, 14), m.dark, -3.4, 9.4, 0, house);
  part(box(4.5, 3.6, 4.0), m.white, 10.6, 3.6, 5.4, house);                     // operator cab
  part(box(0.06, 1.6, 3.2), m.glass, 12.86, 4.2, 5.4, house, { cast: false });
  bake(house);
  const ang = (boomDeg * Math.PI) / 180;
  const foot = new Vector3(8.5, 4.5, 0), ax = new Vector3(Math.cos(ang), Math.sin(ang), 0), upv = new Vector3(-Math.sin(ang), Math.cos(ang), 0);
  const zz = new Vector3(0, 0, 1);
  const tip = foot.clone().addScaledVector(ax, boomLen);
  const strut = (a, b, r) => {
    const d = new Vector3().subVectors(b, a), l = d.length(), c = new CylinderGeometry(r, r, l, 5, 1, true);
    c.translate(0, l / 2, 0); c.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize())); c.translate(a.x, a.y, a.z);
    return c;
  };
  const corner = (s, a, b) => {
    const c = foot.clone().addScaledVector(ax, boomLen * s);
    const hh = 1.6 + 1.6 * Math.sin(Math.PI * s) - 1.0 * s, hw = 4.5 - 3.2 * s;
    return c.addScaledVector(upv, a * hh).addScaledVector(zz, b * hw);
  };
  const geos = [], segs = 18, C4 = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  for (let i = 0; i < segs; i++) {
    const s0 = i / segs, s1 = (i + 1) / segs;
    for (let c = 0; c < 4; c++) {
      const [a, b] = C4[c], [a2, b2] = C4[(c + 1) % 4];
      geos.push(strut(corner(s0, a, b), corner(s1, a, b), 0.35));
      geos.push(strut(i % 2 ? corner(s0, a, b) : corner(s0, a2, b2), i % 2 ? corner(s1, a2, b2) : corner(s1, a, b), 0.16));
    }
  }
  const apex = new Vector3(-4, 28, 0);
  for (const z of [5, -5]) { geos.push(strut(new Vector3(6, 9, z), apex, 0.45)); geos.push(strut(new Vector3(-13, 9, z), apex, 0.4)); }
  const bm = new Mesh(mergeGeometries(geos), m.boom); bm.castShadow = true; house.add(bm);
  const pend = new Mesh(mergeGeometries([strut(apex, corner(0.5, 1, 0), 0.15), strut(apex, corner(1, 1, 0), 0.15)]), m.rope);
  house.add(pend);
  part(new CylinderGeometry(1.4, 1.4, 1.4, 16).rotateX(Math.PI / 2), m.steel, tip.x, tip.y, 0, house);
  // bucket (about 50 m3) and its ropes live in the parent's space so they hang straight down
  const bucket = new Group();
  part(box(6, 3.4, 5).translate(0, 1.7, 0), m.dark, 0, 0, 0, bucket);
  part(box(0.5, 0.5, 5.2), m.steel, 3.0, 3.6, 0, bucket);
  const load = part(box(5.2, 1.2, 4.4), m.rock, 0, 3.4, 0, bucket);
  const rg = new CylinderGeometry(0.22, 0.22, 1, 6).translate(0, 0.5, 0);
  const hoist = new Mesh(rg, m.rope), drag = new Mesh(rg, m.rope);
  return { g, house, bucket, load, hoist, drag, tipLocal: tip, fairlead: new Vector3(11, 2.5, 0) };
}

// a little flag on a pole, for marking points
export function makeFlag(color = 0xf0a838) {
  const g = new Group();
  part(new CylinderGeometry(0.08, 0.08, 4, 6), MAT.steel, 0, 2, 0, g);
  const f = new Mesh(new PlaneGeometry(1.6, 1.0), M(color, { side: DoubleSide }));
  f.position.set(0.8, 3.5, 0);
  g.add(f);
  return g;
}

export function orientRope(mesh, a, b) {
  const v = new Vector3().subVectors(b, a), l = v.length();
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), v.multiplyScalar(1 / Math.max(l, 1e-4)));
  mesh.scale.set(1, l, 1);
}

export { ConeGeometry };
