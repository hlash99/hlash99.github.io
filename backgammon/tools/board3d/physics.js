/* Dice as rigid bodies (cannon-es). The numbers are decided by the game's random generator BEFORE
 * the throw; this module only finds a natural throw that comes to rest flat and clear of the checkers.
 * The renderer then turns the die inside its own (symmetric) body so the drawn numbers end on top:
 * physics never influences the result. Unit of length: one die edge (16 mm). */
import * as C from 'cannon-es';
const GRAV = 9.81 / 0.016, DT = 1 / 240;

function dieShape(h, c) {          // a cube with its corners cut off: rolls over its edges like a rounded die
  const v = [], F = [], idx = {};
  const id = (x, y, z) => { const k = x + ',' + y + ',' + z; if (!(k in idx)) { idx[k] = v.length; v.push(new C.Vec3(x, y, z)); } return idx[k]; };
  const a = h - c, S = [-1, 1];
  const add = pts => {             // orient every face outwards
    const p = pts.map(i => v[i]), n = p[1].vsub(p[0]).cross(p[2].vsub(p[1])); const m = p.reduce((s, q) => s.vadd(q), new C.Vec3());
    F.push(n.dot(m) < 0 ? pts.slice().reverse() : pts);
  };
  const P = (ax, s, q, r) => { const o = [0, 0, 0]; o[ax] = s * h; o[(ax + 1) % 3] = q * a; o[(ax + 2) % 3] = r * a; return id(o[0], o[1], o[2]); };
  for (let ax = 0; ax < 3; ax++) S.forEach(s => add([P(ax, s, -1, -1), P(ax, s, 1, -1), P(ax, s, 1, 1), P(ax, s, -1, 1)]));
  for (let ax = 0; ax < 3; ax++) S.forEach(s => S.forEach(t => { const b = (ax + 1) % 3; add([P(ax, s, t, -1), P(ax, s, t, 1), P(b, t, 1, s), P(b, t, -1, s)]); }));
  S.forEach(x => S.forEach(y => S.forEach(z => add([P(0, x, y, z), P(1, y, z, x), P(2, z, x, y)]))));
  return new C.ConvexPolyhedron({ vertices: v, faces: F });
}

/** o: { w,h: inner size of the half board; rail: rail height; r,t: checker radius/thickness; checkers: [[x,y,z]];
 *      dice: 1|2; from: +1 thrown in from the right, -1 from the left; entry: how far outside they start; clear(x,y): is this spot free } */
export function findThrow(o, rnd) {
  const t0 = performance.now(); let loose = null;
  for (let k = 0; k < 40; k++) {
    const s = simulate(o, rnd);
    if (s) { if (s.frames[s.frames.length - 1].every(f => o.clear(f[0], f[1], true))) return Object.assign(s, { tries: k + 1 }); if (!loose) loose = Object.assign(s, { tries: k + 1 }); }
    if (performance.now() - t0 > 90 && (loose || k > 14)) break;
  }
  return loose;
}

function simulate(o, rnd) {
  const w = new C.World({ gravity: new C.Vec3(0, 0, -GRAV) }); w.solver.iterations = 16; w.allowSleep = false;
  const D = new C.Material('die'), F = new C.Material('field'), W = new C.Material('wood'), K = new C.Material('checker');
  const pair = (a, b, f, e) => w.addContactMaterial(new C.ContactMaterial(a, b, { friction: f, restitution: e, contactEquationStiffness: 1e8, contactEquationRelaxation: 3 }));
  pair(D, F, 0.46, o.soft ? 0.24 : 0.30); pair(D, W, 0.31, 0.43); pair(D, K, 0.28, 0.36); pair(D, D, 0.22, 0.46);
  const plane = new C.Body({ mass: 0, material: F, shape: new C.Plane() }); plane.kind = 'field'; w.addBody(plane);
  const wall = (x, y, hx, hy, z) => { const b = new C.Body({ mass: 0, material: W, shape: new C.Box(new C.Vec3(hx, hy, z / 2)), position: new C.Vec3(x, y, z / 2) }); b.kind = 'wood'; w.addBody(b); };
  const tall = 14, s = o.from;
  wall(s * (o.w / 2 + 1), 0, 1, o.h / 2 + 2, o.rail);                       // the rail they come in over
  wall(-s * (o.w / 2 + 1), 0, 1, o.h / 2 + 2, tall);
  wall(0, o.h / 2 + 1, o.w * 1.5 + 8, 1, tall); wall(0, -o.h / 2 - 1, o.w * 1.5 + 8, 1, tall);
  if (o.checkers.length) {
    const cy = new C.Cylinder(o.r, o.r, o.t, 14), q = new C.Quaternion().setFromEuler(Math.PI / 2, 0, 0);
    o.checkers.forEach(c => { const b = new C.Body({ mass: 0, material: K, position: new C.Vec3(c[0], c[1], c[2] + o.t / 2) }); b.addShape(cy, new C.Vec3(), q); b.kind = 'checker'; w.addBody(b); });
  }
  const shape = dieShape(0.5, 0.055), R = (a, b) => a + (b - a) * rnd(), events = []; let time = 0;
  const y0 = R(-0.16, 0.16) * o.h, speed = R(44, 66), dive = R(0.5, 0.9) * o.w + o.entry;
  const ds = []; for (let i = 0; i < o.dice; i++) {
    const b = new C.Body({ mass: 1, shape: new C.Box(new C.Vec3(.5, .5, .5)), material: D, linearDamping: .08, angularDamping: .16 });
    b.shapes.length = 0; b.shapeOffsets.length = 0; b.shapeOrientations.length = 0; b.addShape(shape); b.inertia.set(1 / 6, 1 / 6, 1 / 6); b.invInertia.set(6, 6, 6); b.updateInertiaWorld(true);
    b.position.set(s * (o.w / 2 + o.entry + i * 0.5), y0 + (o.dice > 1 ? (i ? .85 : -.85) : 0), Math.max(o.rail + 1.3, 2.2) + R(0, 1) + i * .35);
    const v = speed * R(.94, 1.06), tm = dive / v; b.velocity.set(-s * v, -y0 * R(1.2, 3.4) + R(-9, 9), Math.min(30, GRAV * tm / 2 * .85) * R(.6, 1));
    b.angularVelocity.set(R(-26, 26), -s * R(26, 58), R(-24, 24)); b.quaternion.setFromEuler(R(0, 6.28), R(0, 6.28), R(0, 6.28));
    b.addEventListener('collide', e => { const imp = Math.abs(e.contact.getImpactVelocityAlongNormal()); if (imp > 4) events.push({ t: time, v: imp * .016, k: e.body.kind || 'die', i }); });
    w.addBody(b); ds.push(b);
  }
  const frames = [], snap = () => frames.push(ds.map(b => [b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w]));
  let still = 0; snap();
  for (let n = 0; n < 520 && still < 14; n++) { w.step(DT); time += DT; snap(); still = ds.every(b => b.velocity.length() < .6 && b.angularVelocity.length() < .5) ? still + 1 : 0; }
  if (still < 14) return null;
  const ax = [new C.Vec3(1, 0, 0), new C.Vec3(0, 1, 0), new C.Vec3(0, 0, 1)], top = [];
  for (const b of ds) {
    let best = null; ax.forEach((a, i) => { const z = b.quaternion.vmult(a).z; if (!best || Math.abs(z) > Math.abs(best.z)) best = { i, z }; });
    if (Math.abs(best.z) < .9994 || Math.abs(b.position.z - .5) > .03 || Math.abs(b.position.x) > o.w / 2 - .55 || Math.abs(b.position.y) > o.h / 2 - .55 || !o.clear(b.position.x, b.position.y, false)) return null;
    top.push([best.i, Math.sign(best.z)]);
  }
  if (ds.length > 1 && Math.hypot(ds[0].position.x - ds[1].position.x, ds[0].position.y - ds[1].position.y) < 1.45) return null;
  return { frames, top, events, dt: DT, dur: (frames.length - 1 - 10) * DT };
}
