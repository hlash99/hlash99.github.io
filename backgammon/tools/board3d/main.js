/* Photorealistic board for the backgammon trainer: window.BG3D.create(root, checkers) → view.
 * ui.js keeps all rules, geometry and input; this file only draws, animates and reports landings.
 * World units are CSS pixels of the board: x right, y up, z towards the viewer. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createBaker, hex } from './surfaces.js';
import { findThrow } from './physics.js';

const WOOD = 0, LEATHER = 1, SAFF = 2, FELT = 3;
const RESIN = 0, STEEL = 1, TIGER = 2, PEARL = 3, MAPLE = 4, ONYX = 5;
/* Materials per design; the flat colours still come from THEMES in ui.js. */
const LOOK = {
  midnight: { kind: [WOOD, FELT, LEATHER], frame: ['#241108', '#522b15', '#824c26'], bar: '#432412', field: ['#0a3a35', '#0d4a42'], pa: '#a78346', pb: '#561a1c',
    ck: [{ k: RESIN, a: '#dccaa6' }, { k: RESIN, a: '#6c171a' }] },
  saddle: { kind: [LEATHER, LEATHER, LEATHER], frame: ['#6d3c15', '#84491b', '#975823'], bar: '#6f3f19', field: ['#8c5627', '#a36a35'], pa: '#dcc79a', pb: '#4a2c19',
    ck: [{ k: RESIN, a: '#e6d2a6' }, { k: RESIN, a: '#3a2012' }] },
  noir: { kind: [SAFF, SAFF, LEATHER], frame: ['#0c0f14', '#12161c', '#1f252d'], bar: '#12161c', field: ['#151a21', '#212831'], pa: '#cfcabd', pb: '#4a525d',
    ck: [{ k: STEEL, a: '#a8abad' }, { k: STEEL, a: '#33363a', ring: '#8d9297', ro: [.452, .482, 1] }] },
  club: { kind: [LEATHER, LEATHER, LEATHER], frame: ['#6f4119', '#865020', '#9a622b'], bar: '#74461c', field: ['#0a2150', '#113a7a'], pa: '#dccba2', pb: '#8e1a13',
    ck: [{ k: RESIN, a: '#e4d5b4' }, { k: RESIN, a: '#9c1a13' }] },
  tiger: { kind: [LEATHER, LEATHER, LEATHER], frame: ['#1c120a', '#281a11', '#33241a'], bar: '#241710', field: ['#3a2a1d', '#4d3828'], pa: '#b87a20', pb: '#141210',
    ck: [{ k: TIGER, a: '#c07a1d', b: '#ffce6a', c: '#4a2406' }, { k: ONYX, a: '#0d0d0f', ring: '#b98e45', ro: [.378, .394, 1] }] },
  riviera: { kind: [LEATHER, LEATHER, LEATHER], frame: ['#d9d1c1', '#e8e1d3', '#f3eee3'], bar: '#e2dacb', field: ['#e6dfd0', '#f3eee2'], pa: '#1a2c58', pb: '#bfa269',
    ck: [{ k: PEARL, a: '#f2eee8', ring: '#b9bccb', ro: [.478, .5, 0] }, { k: RESIN, a: '#1a2c58', ring: '#d8d0c0', ro: [.378, .394, 0] }] },
  marquetry: { kind: [WOOD, LEATHER, WOOD], frame: ['#26130a', '#552f17', '#87502a'], bar: '#5e2416', field: ['#123c26', '#1f5b3c'], pa: '#74192f', pb: '#d8b270',
    ck: [{ k: MAPLE, a: '#e2bd78', b: '#f6dca4', c: '#bd8c48' }, { k: MAPLE, a: '#621426', b: '#8e2a40', c: '#380814' }] },
};
/* The window is close to the board, so a piece on the left reflects it differently from one on the right, and
 * light falls off towards the lower right. The camera looks straight down: view position = board position. */
const patch = (chunk, a, b) => { if (!THREE.ShaderChunk[chunk].includes(a)) { console.warn('[bg] shader patch skipped: ' + chunk); return; } THREE.ShaderChunk[chunk] = THREE.ShaderChunk[chunk].replace(a, b); };
patch('envmap_physical_pars_fragment', 'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );', 'reflectVec = normalize( transformDirectionByInverseViewMatrix( reflectVec, viewMatrix ) + vec3( -vViewPosition.xy / vViewPosition.z * 1.1, 0. ) );');
patch('opaque_fragment', 'gl_FragColor = vec4(', '#ifdef STANDARD\n outgoingLight *= 1. - clamp( dot( -vViewPosition.xy / vViewPosition.z, vec2( 1., -1. ) ) * .34, -.16, .16 );\n#endif\ngl_FragColor = vec4(');
const hexes = s => (String(s).match(/#[0-9a-f]{6}/gi) || ['#ffffff']);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
const jerk = t => t * t * t * (t * (t * 6 - 15) + 10);               // minimum-jerk: how a hand moves
const PROFILE = [[0, 0], [.445, 0], [.475, .006], [.493, .019], [.5, .038], [.5, .200], [.497, .214], [.489, .226], [.476, .233], [.460, .235], [.443, .2335], [.431, .228], [.421, .2195], [.402, .2125], [.350, .2065], [.240, .2025], [.110, .2005], [0, .200]];
const THICK = .235, PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const FACE_V = [2, 5, 3, 4, 1, 6];                                     // +x -x +y -y +z -z ; opposite faces add to 7
const AX = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(a => new THREE.Vector3(...a));
const UP = [[0, 1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [0, 1, 0], [0, 1, 0]].map(a => new THREE.Vector3(...a));

function create(root, cks, opt) {
  const canvas = document.createElement('canvas'); canvas.className = 'gl'; canvas.setAttribute('aria-hidden', 'true');
  const coarse = matchMedia('(pointer:coarse)').matches || innerWidth < 700;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  if (!renderer.capabilities.isWebGL2) throw new Error('WebGL2 needed');
  if (!renderer.extensions.get('EXT_color_buffer_float') && !renderer.extensions.get('EXT_color_buffer_half_float')) { renderer.dispose(); throw new Error('float targets needed'); }
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .9;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.setClearColor(0, 0);
  root.insertBefore(canvas, root.firstChild);
  let dpr = Math.min(window.devicePixelRatio || 1, coarse ? 2.5 : 2);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(18, 1, 10, 9000), bake = createBaker(renderer);
  let g = null, theme = null, look = null, numbers = true, dead = false, hF = 20, hB = 14, D = 2000, pad = 20;

  // ---------------------------------------------------------------- light
  const key = new THREE.DirectionalLight('#ffecd2', 2.75); key.castShadow = true; key.shadow.radius = coarse ? 1.6 : 2.4; key.shadow.mapSize.setScalar(coarse ? 1536 : 2048);
  const fill = new THREE.DirectionalLight('#dceaff', .3); scene.add(key, key.target, fill);
  (function studio() {
    const s = new THREE.Scene(), add = (az, el, w, h, c, i) => {          // az: screen angle, 0 = right, 90 = top; el: elevation
      const a = az * Math.PI / 180, e = el * Math.PI / 180, r = 10, p = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)).multiplyScalar(r);
      const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d'), im = x.createImageData(64, 64);
      for (let k = 0; k < 4096; k++) { const u = (k % 64) / 63, v = (k / 64 | 0) / 63, f = t => clamp(Math.min(t, 1 - t) / .10, 0, 1), q = Math.round(255 * f(u) * f(v)); im.data.set([q, q, q, 255], k * 4); }
      x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(cv);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2 * r * Math.tan(w * Math.PI / 360), 2 * r * Math.tan(h * Math.PI / 360)), new THREE.MeshBasicMaterial({ map: t, color: hex(c).multiplyScalar(i), blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, transparent: true }));
      m.position.copy(p); m.up.set(0, 0, 1); m.lookAt(0, 0, 0); s.add(m);
    };
    s.add(new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec3 d; void main(){ vec3 n=normalize(d); float k=smoothstep(-.2,1.,n.z); vec3 c=mix(vec3(.035,.03,.028),vec3(.30,.262,.225),k); c*=.75+.45*smoothstep(-1.,1.,dot(n,vec3(-.6,.6,.3))); gl_FragColor=vec4(c,1.); }' })));
    [-13.5, 0, 13.5].forEach(o => add(138 + o * 1.35, 50, 15, 30, '#fff6ea', 11));      // a tall window, two mullions
    add(128, 74, 30, 22, '#fff1de', 1.7); add(42, 62, 34, 20, '#ffe9cf', 2.0); add(305, 22, 70, 7, '#ffd9ae', 5); add(215, 35, 18, 18, '#cfe0ff', 1.6);
    const pm = new THREE.PMREMGenerator(renderer), tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
    scene.environment = pm.fromScene(s, .012, .1, 100).texture; renderer.toneMapping = tm; scene.environmentIntensity = .64; pm.dispose();
  })();

  // ---------------------------------------------------------------- board
  const boardG = new THREE.Group(); scene.add(boardG); let baked = null, brass = null; const pieceTex = [];
  const boardMat = new THREE.MeshPhysicalMaterial({ roughness: 1, metalness: 1 }), frameMat = new THREE.MeshPhysicalMaterial({ roughness: 1, metalness: 1 });
  const X = px => px - g.W / 2, Y = py => g.H / 2 - py;
  const planar = geo => { const p = geo.attributes.position, uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / g.W + .5; uv[i * 2 + 1] = p.getY(i) / g.H + .5; } geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return geo; };
  const maskCv = document.createElement('canvas'); let maskTex = null;
  function numbersMask() {
    const k = Math.min(3, Math.max(2, dpr)); maskCv.width = Math.round(g.W * k); maskCv.height = Math.round(g.H * k); const c = maskCv.getContext('2d');
    c.fillStyle = '#000'; c.fillRect(0, 0, maskCv.width, maskCv.height);
    if (numbers) { const f = clamp(g.fy * .46, 6.4, 11); c.scale(k, k); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '500 ' + f + 'px -apple-system,Helvetica,Arial,sans-serif';
      for (let i = 0; i < 12; i++) { const x = (i < 6 ? g.x0 + i * g.u : g.barL + g.barW + (i - 6) * g.u) + g.u / 2; c.fillText(13 + i, x, g.fy * .69); c.fillText(12 - i, x, g.H - g.fy * .65); } }
    if (maskTex) maskTex.dispose(); maskTex = new THREE.CanvasTexture(maskCv); maskTex.colorSpace = THREE.NoColorSpace; maskTex.minFilter = THREE.LinearFilter; maskTex.generateMipmaps = false;
  }
  function wipe(group) { group.children.slice().forEach(m => { group.remove(m); if (m.geometry) m.geometry.dispose(); }); }
  function buildBoard() {
    const t = theme, fr = t.frame, L = look, rgb = s => hex(s), num = (String(t.num).match(/[\d.]+/g) || [255, 220, 160]).map(Number);
    numbersMask();
    const w = Math.round(g.W * dpr), h = Math.round(g.H * dpr), r = g.u * (fr.round || .42);
    baked = bake.board({
      uSize: { value: new THREE.Vector2(g.W, g.H) }, uG: { value: new THREE.Vector4(g.fx, g.top, g.bot, g.u) }, uB: { value: new THREE.Vector4(g.barL, g.barW, g.trayL, g.trayW) },
      uP: { value: new THREE.Vector3(g.pointH, t.pts.inset, r) }, uFr: { value: L.frame.map(rgb) }, uFd: { value: L.field.map(rgb) }, uPa: { value: rgb(L.pa) }, uPb: { value: rgb(L.pb) }, uBar: { value: rgb(L.bar) },
      uTray: { value: rgb(t.tray).multiplyScalar(1.75) }, uTrim: { value: rgb(t.id === 'noir' ? '#9ea4aa' : '#96712f') }, uStitch: { value: rgb('#efe0c2') }, uBand: { value: rgb(fr.band || '#7c2f1e') },
      uNum: { value: new THREE.Color().setRGB(num[0] / 255, num[1] / 255, num[2] / 255, THREE.SRGBColorSpace).multiplyScalar(.74) }, uKind: { value: new THREE.Vector3(...L.kind) },
      uOpt: { value: new THREE.Vector4(t.trimOp === 0 || fr.piping ? 0 : .95, fr.stitch ? 1 : 0, fr.corners ? 1 : 0, fr.band ? 1 : 0) }, uPx: { value: 1 / dpr }, uS: { value: g.u / 46 }, uPipe: { value: fr.piping ? 1 : 0 }, uMask: { value: maskTex },
    }, w, h, dpr, baked);
    [boardMat, frameMat].forEach(m => { m.map = baked.map; m.normalMap = baked.normal; m.roughnessMap = baked.orm; m.metalnessMap = baked.orm; m.needsUpdate = true; });
    frameMat.clearcoat = L.kind[0] === WOOD ? .30 : .05; frameMat.clearcoatRoughness = L.kind[0] === WOOD ? .22 : .5; boardMat.envMapIntensity = L.kind[1] === FELT ? .75 : .9;

    wipe(boardG);
    const floor = new THREE.Mesh(planar(new THREE.PlaneGeometry(g.W - g.fx * 1.2, g.H - g.fy * 1.2)), boardMat); floor.receiveShadow = true; boardG.add(floor);
    // raised rails with real bevels; the outline is drawn in slightly so it still projects onto the board's edge
    const bv = Math.min(g.fx * .22, hF * .22), k = (D - hF) / D, rr = (shape, x0, y0, x1, y1, q) => { shape.moveTo(x0 + q, y0); shape.lineTo(x1 - q, y0); shape.absarc(x1 - q, y0 + q, q, -Math.PI / 2, 0); shape.lineTo(x1, y1 - q); shape.absarc(x1 - q, y1 - q, q, 0, Math.PI / 2); shape.lineTo(x0 + q, y1); shape.absarc(x0 + q, y1 - q, q, Math.PI / 2, Math.PI); shape.lineTo(x0, y0 + q); shape.absarc(x0 + q, y0 + q, q, Math.PI, Math.PI * 1.5); return shape; };
    const S = rr(new THREE.Shape(), -g.W / 2 * k, -g.H / 2 * k, g.W / 2 * k, g.H / 2 * k, r);
    const hole = (a, b, c, d, q) => S.holes.push(rr(new THREE.Path(), X(a), Y(d), X(c), Y(b), q));
    hole(g.x0, g.top, g.barL + g.barW + 6 * g.u, g.bot, .6); const th = (g.bot - g.top) / 2 - g.u * .12;
    hole(g.trayL, g.top, g.trayL + g.trayW, g.top + th, 2.5); hole(g.trayL, g.bot - th, g.trayL + g.trayW, g.bot, 2.5);
    const ex = (shape, top, b) => { const e = new THREE.ExtrudeGeometry(shape, { depth: top + 6 - b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 4, curveSegments: 10 }); e.translate(0, 0, -6); return planar(e); };
    const rail = new THREE.Mesh(ex(S, hF, bv), frameMat); rail.castShadow = rail.receiveShadow = true; boardG.add(rail);
    const B = new THREE.Shape(); rr(B, X(g.barL), Y(g.bot) - 1, X(g.barL + g.barW), Y(g.top) + 1, .5);
    const bar = new THREE.Mesh(ex(B, hB, Math.min(bv, g.barW * .07)), frameMat); bar.castShadow = bar.receiveShadow = true; boardG.add(bar);
    if (t.hinge !== 'stitch') hinges(t.id === 'noir');
  }
  function hinges(steel) {
    brass = brass || new THREE.MeshPhysicalMaterial({ metalness: 1 }); brass.color.copy(hex(steel ? '#a9aeb4' : '#a47a3d')); brass.roughness = .38;
    const w = g.barW * .56, h = Math.max(8, g.u * .40), dark = new THREE.MeshStandardMaterial({ color: '#15100a', roughness: .8 });
    [.2, .8].forEach(f => {
      const y = Y(g.top + (g.bot - g.top) * f), x = X(g.bx), z = hB;
      [-1, 1].forEach(s => {
        const p = new THREE.Mesh(new RoundedBoxGeometry(w * .42, h, 2, 3, .9), brass); p.position.set(x + s * w * .29, y, z + .3); p.castShadow = p.receiveShadow = true; boardG.add(p);
        const R = Math.max(1.1, h * .13), sc = new THREE.Mesh(new THREE.SphereGeometry(R * 1.25, 20, 8, 0, Math.PI * 2, 0, .95), brass); sc.rotation.x = Math.PI / 2; sc.position.set(x + s * w * .30, y, z + .75 - R * .55); boardG.add(sc);
        const sl = new THREE.Mesh(new THREE.BoxGeometry(R * 1.7, Math.max(.45, R * .28), .5), dark); sl.position.set(x + s * w * .30, y, z + .9 + R * .5); sl.rotation.z = s * .7 + f * 2; boardG.add(sl);
      });
      const kn = new THREE.Mesh(new THREE.CylinderGeometry(w * .085, w * .085, h * .98, 20), brass); kn.position.set(x, y, z + w * .03); kn.castShadow = kn.receiveShadow = true; boardG.add(kn);
      [-.32, 0, .32].forEach(q => { const j = new THREE.Mesh(new THREE.CylinderGeometry(w * .0875, w * .0875, Math.max(.5, h * .025), 20), dark); j.position.set(x, y + q * h, z + w * .03); boardG.add(j); });
    });
  }

  // ---------------------------------------------------------------- checkers
  const lathe = (() => { const pts = PROFILE.map(a => new THREE.Vector2(a[0], a[1]));   // 17 rings are plenty at ~50 px: too many triangles made Macs short of memory drop the 3D context
    const q = new THREE.LatheGeometry(pts, coarse ? 36 : 48); q.rotateX(Math.PI / 2); q.translate(0, 0, -THICK / 2);
    const p = q.attributes.position, uv = q.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) + .5, p.getY(i) + .5); return q; })();
  const ckMesh = [0, 1].map(() => { const m = new THREE.InstancedMesh(lathe, new THREE.MeshPhysicalMaterial({ roughness: 1, metalness: 1 }), 15); m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); return m; });
  // the shadows come from plain discs that are themselves never seen
  const puck = new THREE.CylinderGeometry(.492, .492, THICK * .92, 28); puck.rotateX(Math.PI / 2); const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  ckMesh.forEach(m => { const s = new THREE.InstancedMesh(puck, unseen, 15); s.instanceMatrix = m.instanceMatrix; s.castShadow = true; s.frustumCulled = false; scene.add(s); });
  let seed = 7; const rs = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  cks.forEach((c, i) => { c.i3 = i % 15; c.bz = 0; c.z3 = 0; c.tx3 = 0; c.ty3 = 0; c.st = 0; c.spin = rs() * 6.283; const l = .965 + rs() * .07; ckMesh[c.p].setColorAt(c.i3, new THREE.Color(l, l, l)); });
  function buildPieces() {
    pieceTex.splice(0).forEach(t => t.dispose());
    look.ck.forEach((k, p) => {
      const size = coarse ? 256 : 384, ro = k.ro || [0, 0, 0];
      const t = bake.piece({ uKind: { value: k.k }, uA: { value: hex(k.a) }, uB: { value: hex(k.b || k.a) }, uC: { value: hex(k.c || k.a) }, uRing: { value: hex(k.ring || '#ffffff') }, uRingOpt: { value: new THREE.Vector3(...ro) }, uPx: { value: 1.2 / size } }, size); pieceTex.push(t);
      const m = ckMesh[p].material; m.map = t.map; m.normalMap = t.normal; m.roughnessMap = t.orm; m.metalnessMap = t.orm; m.normalScale.setScalar(k.k === STEEL ? .5 : .7);
      m.clearcoat = k.k === STEEL ? 0 : k.k === TIGER || k.k === ONYX || k.k === PEARL ? .7 : k.k === MAPLE ? .34 : .34; m.clearcoatRoughness = .18; m.ior = 1.49;
      m.iridescence = k.k === PEARL && !coarse ? .3 : 0; m.iridescenceThicknessMinimum = 280; m.iridescenceThicknessMaximum = 420;
      if (k.k === STEEL) { m.anisotropy = .42; if (!create.radial) { const n = 64, d = new Uint8Array(n * n * 4); for (let i = 0; i < n * n; i++) { const a = Math.atan2((i / n | 0) - 31.5, i % n - 31.5) + Math.PI / 2; d.set([Math.round((Math.cos(a) * .5 + .5) * 255), Math.round((Math.sin(a) * .5 + .5) * 255), 255, 255], i * 4); } create.radial = new THREE.DataTexture(d, n, n); create.radial.needsUpdate = true; create.radial.magFilter = THREE.LinearFilter; } m.anisotropyMap = create.radial; } else { m.anisotropy = 0; m.anisotropyMap = null; }
      m.needsUpdate = true;
    });
  }
  // soft contact shadows: one quad under every piece, fading as it lifts
  const blobMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false,
    vertexShader: 'attribute vec4 aS; varying vec2 q; varying vec4 s; void main(){ q=position.xy*2.; s=aS; gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec2 q; varying vec4 s; void main(){ float ext=1.55; vec2 p=q*ext; float d = s.y<.5 ? length(p)-1. : length(max(abs(p)-.86,0.))-.14; float a=s.x*(d<0.?1.:(.62*exp(-d*s.z*3.4)+.26*exp(-d*s.z))*smoothstep(.55,.25,d)); gl_FragColor=vec4(.015,.008,.004,a); }' });
  const NB = 33, blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), blobMat, NB), aS = new THREE.InstancedBufferAttribute(new Float32Array(NB * 4), 4); blobs.geometry.setAttribute('aS', aS); blobs.frustumCulled = false; blobs.renderOrder = 1; scene.add(blobs);
  const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), S3 = new THREE.Vector3(), E = new THREE.Euler(), Z = new THREE.Vector3(0, 0, 1), XA = new THREE.Vector3(1, 0, 0);
  function blob(i, x, y, r, z, lift, square, rot) {
    const f = Math.exp(-Math.max(0, lift) / (g.d * .24)), q = r * 2 * 1.55 * (1 + .25 * (1 - f)); Q.setFromAxisAngle(Z, rot || 0);
    M.compose(P.set(x, y, z + .25), Q, S3.set(q, q, 1)); blobs.setMatrixAt(i, M); aS.setXYZW(i, lift < -900 ? 0 : .72 * f, square ? 1 : 0, lerp(3.2, 5.5, f), 0);
  }
  function drawCheckers() {
    cks.forEach((c, n) => {
      const hidden = c.el.style.display === 'none', T = THICK * g.d, th = lerp(1, clamp(g.th / T, .3, 1), c.st);
      const x = X(c.x), y = Y(c.y), z = lerp(c.z3 + T / 2, c.z3 + g.d * .06, c.st);
      E.set(c.tx3, c.ty3, 0); Q.setFromEuler(E); Q2.setFromAxisAngle(XA, c.st * Math.PI / 2); Q.multiply(Q2); Q2.setFromAxisAngle(Z, c.spin); Q.multiply(Q2);
      M.compose(P.set(x, y, z), Q, S3.set(hidden ? 1e-4 : g.d, hidden ? 1e-4 : g.d, hidden ? 1e-4 : g.d * th)); ckMesh[c.p].setMatrixAt(c.i3, M);
      blob(n, x, y, g.d / 2, c.floor || 0, hidden || c.st > .5 ? -999 : c.z3 - (c.floor || 0), false);
    });
    ckMesh.forEach(m => { m.instanceMatrix.needsUpdate = true; });
  }

  // ---------------------------------------------------------------- dice and doubling cube
  const boxUV = geo => { const p = geo.attributes.position, n = p.count / 6, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { const s = Math.floor(i / n), x = p.getX(i), y = p.getY(i), z = p.getZ(i); const a = [[-z, y], [z, y], [x, -z], [x, z], [x, y], [-x, y]][s]; uv[i * 2] = (s + clamp(a[0] + .5, .004, .996)) / 6; uv[i * 2 + 1] = clamp(a[1] + .5, .004, .996); }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.clearGroups(); return geo; };
  const dieGeo = boxUV(new RoundedBoxGeometry(1, 1, 1, coarse ? 4 : 6, .095)), cubeGeo = boxUV(new RoundedBoxGeometry(1, 1, 1, coarse ? 4 : 6, .10));
  function atlas(paint, colour) {                                    // 6 faces side by side: colour + normal + roughness from one height field
    const n = 160, cv = document.createElement('canvas'), nv = document.createElement('canvas'), rv = document.createElement('canvas'); [cv, nv, rv].forEach(c => { c.width = n * 6; c.height = n; });
    const c = cv.getContext('2d'), N = nv.getContext('2d', { willReadFrequently: true }), R = rv.getContext('2d'); c.fillStyle = colour; c.fillRect(0, 0, n * 6, n); N.fillStyle = 'rgb(128,128,255)'; N.fillRect(0, 0, n * 6, n); R.fillStyle = 'rgb(0,58,0)'; R.fillRect(0, 0, n * 6, n);
    for (let f = 0; f < 6; f++) paint(f, n, c, N, R, f * n);
    const tx = (v, srgb) => { const t = new THREE.CanvasTexture(v); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; return t; }; return [tx(cv, true), tx(nv), tx(rv)];
  }
  const dieMat = [0, 1].map(() => new THREE.MeshPhysicalMaterial({ clearcoat: .45, clearcoatRoughness: .1, ior: 1.5 })), dimMat = [null, null], cubeMat = new THREE.MeshPhysicalMaterial({ clearcoat: .4, clearcoatRoughness: .15 });
  const setMaps = (m, t) => { [m.map, m.normalMap, m.roughnessMap].forEach(x => x && x.dispose()); [m.map, m.normalMap, m.roughnessMap] = t; m.roughness = 1; m.needsUpdate = true; };
  function buildDice() {
    [0, 1].forEach(p => {
      const d = theme.die[p], body = hexes(d.bg)[1], pip = hexes(d.pip), dark = pip[pip.length - 1], light = pip[0];
      setMaps(dieMat[p], atlas((f, n, c, N, R, ox) => {
        const r = n * .088, gap = n * .256;
        PIPS[FACE_V[f]].forEach(k => {
          const x = ox + n / 2 + (k % 3 - 1) * gap, y = n / 2 + ((k / 3 | 0) - 1) * gap;
          const im = N.getImageData(x - r - 3 | 0, y - r - 3 | 0, 2 * r + 7 | 0, 2 * r + 7 | 0), x0 = x - r - 3 | 0, y0 = y - r - 3 | 0;
          for (let j = 0; j < im.height; j++) for (let i = 0; i < im.width; i++) { const dx = (x0 + i + .5 - x) / r, dy = (y0 + j + .5 - y) / r, q = Math.hypot(dx, dy); if (q > 1.12) continue; const s = q < .94 ? .62 * q : .62 * clamp((1.12 - q) / .18, 0, 1), nx = dx / (q || 1) * -s, ny = dy / (q || 1) * s, l = Math.hypot(nx, ny, 1), o = (j * im.width + i) * 4; im.data[o] = 128 + 127 * nx / l; im.data[o + 1] = 128 + 127 * ny / l; im.data[o + 2] = 128 + 127 / l; }
          N.putImageData(im, x0, y0);
          const gr = c.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, p ? light : dark); gr.addColorStop(.8, p ? light : dark); gr.addColorStop(1, p ? dark : '#000'); c.fillStyle = gr; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
          R.fillStyle = 'rgb(0,95,0)'; R.beginPath(); R.arc(x, y, r, 0, 7); R.fill();
        });
      }, body));
      dimMat[p] = dimMat[p] || dieMat[p].clone(); dimMat[p].copy(dieMat[p]); dimMat[p].color.setScalar(.30); dimMat[p].clearcoat = .1; dimMat[p].envMapIntensity = .4;
    });
    const c3 = theme.cube, vals = [2, 32, 4, 16, 64, 8];
    setMaps(cubeMat, atlas((f, n, c, N, R, ox) => {
      const s = String(vals[f]); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 ' + (s.length > 1 ? n * .50 : n * .62) + 'px Georgia,"Times New Roman",serif';
      c.fillStyle = 'rgba(255,255,255,.35)'; c.fillText(s, ox + n / 2, n * .54 + 1.6); c.fillStyle = c3.ink; c.fillText(s, ox + n / 2, n * .54);
      c.strokeStyle = c3.ink; c.globalAlpha = .55; c.lineWidth = n * .016; c.strokeRect(ox + n * .12, n * .12, n * .76, n * .76); c.globalAlpha = 1;
    }, hexes(c3.bg)[1]));
  }
  const faceUp = (i, yaw) => {                                        // orientation that shows face i upright
    const n = AX[i], u = UP[i], r = new THREE.Vector3().crossVectors(u, n), m = new THREE.Matrix4().makeBasis(r, u, n); const q = new THREE.Quaternion().setFromRotationMatrix(m).invert(); return new THREE.Quaternion().setFromAxisAngle(Z, yaw || 0).multiply(q);
  };
  let dice = [];
  const cubeM = new THREE.Mesh(cubeGeo, cubeMat); cubeM.castShadow = cubeM.receiveShadow = true; scene.add(cubeM); const cube = { x: 0, y: 0, z: 0, s: 1, q: new THREE.Quaternion(), an: null, set: false };
  function drawDice() {
    dice.forEach((o, i) => { const used = o.o.el.classList.contains('used') || o.o.el.classList.contains('dead'); o.m.material = used ? dimMat[o.o.own] : dieMat[o.o.own]; o.m.scale.setScalar(g.ds); blob(30 + i, o.m.position.x, o.m.position.y, g.ds / 2, 0, o.m.position.z - g.ds / 2, true, o.yaw || 0); });
    for (let i = dice.length; i < 2; i++) blob(30 + i, 0, 0, 1, 0, -999, true);
    cubeM.position.set(cube.x, cube.y, cube.z); cubeM.quaternion.copy(cube.q); cubeM.scale.setScalar(cube.s * g.qs); const fl = cube.floor || 0;
    blob(32, cube.x, cube.y, cube.s * g.qs / 2, fl, cubeM.visible ? cube.z - cube.s * g.qs / 2 - fl : -999, true);
  }

  // ---------------------------------------------------------------- frame loop: runs only while something moves
  const anims = new Set(); let raf = 0, last = 0, slow = 0, dirty = false;
  function frame(now) {
    raf = 0; if (dead || !g) return; const dt = Math.min(.05, (now - last) / 1000 || .016); if (anims.size && now - last > 24) slow++; else if (slow > 0) slow -= .25; last = now;
    anims.forEach(a => { if (a(now, dt)) anims.delete(a); });
    let busy = anims.size > 0;
    cks.forEach(c => {                                                // gentle settling: selected pieces are held up, dragged ones hang from the finger
      if (c.fly3) return; if (Math.abs((c.zs || 0) - c.z3) > .4) { c.zs = c.z3; opt.place(c); } const sel = c.el.classList.contains('sel'), drag = c.el.classList.contains('drag');
      const want = c.bz + (drag ? g.d * .85 : sel ? g.d * .22 : 0), k = 1 - Math.exp(-dt * 22); c.z3 += (want - c.z3) * k;
      if (drag) { c.vx = lerp(c.vx || 0, (c.x - (c.lx == null ? c.x : c.lx)) / dt, .35); c.vy = lerp(c.vy || 0, (c.y - (c.ly == null ? c.y : c.ly)) / dt, .35); c.lx = c.x; c.ly = c.y; } else { c.vx = c.vy = 0; c.lx = c.ly = null; }
      const m = .0005, ax = clamp(-(c.vy || 0) * m, -.3, .3), ay = clamp((c.vx || 0) * m, -.3, .3); c.tx3 += (-ax * 1 - c.tx3) * k; c.ty3 += (ay - c.ty3) * k;
      if (Math.abs(want - c.z3) > .05 || Math.abs(c.tx3) + Math.abs(c.ty3) > .002 || drag) busy = true; else { c.z3 = want; c.tx3 = c.ty3 = 0; }
    });
    if (slow > 14 && dpr > 1.5) { dpr = 1.5; slow = 0; renderer.setPixelRatio(dpr); renderer.setSize(g.W + 2 * pad, g.H + 2 * pad, false); }
    draw(); if (busy || dirty) { dirty = false; loop(); }
  }
  function draw() { drawCheckers(); drawDice(); blobs.instanceMatrix.needsUpdate = true; aS.needsUpdate = true; renderer.render(scene, cam); }
  function loop() { if (!raf && !dead) { if (performance.now() - last > 100) last = performance.now(); raf = requestAnimationFrame(frame); } else dirty = true; }
  /** run fn(t seconds) until it returns true */
  function anim(fn) { return new Promise(res => { let t0 = null; anims.add(now => { if (t0 == null) t0 = now; let end = true; try { end = fn((now - t0) / 1000); } catch (e) { console.error(e); } if (end) res(); return end; }); loop(); if (!wd) wd = setInterval(watch, 400); }); }
  // if the browser stops giving frames while something is moving (covered window, stalled GPU), keep the game going on a timer
  let wd = 0; function watch() { if (!anims.size || dead) { clearInterval(wd); wd = 0; return; } const n = performance.now(); if (n - last > 700) { if (raf) cancelAnimationFrame(raf); frame(n); } }
  // a hidden tab gets no frames: finish everything at once so the game never waits
  const onHide = () => { if (document.hidden) { let guard = 0; while (anims.size && guard++ < 50) anims.forEach(a => { if (a(1e9 * (guard + 1), .05)) anims.delete(a); }); } else loop(); };
  document.addEventListener('visibilitychange', onHide);
  const gone = e => { e.preventDefault(); dead = true; if (opt.onLost) opt.onLost(); }; canvas.addEventListener('webglcontextlost', gone);

  // ---------------------------------------------------------------- moves
  const grav = () => 9810 / 22 * g.d;                                 // px/s² when a checker is 22 mm
  /** Lift, carry, let go: the last bit is free fall with one small bounce. onLand(v) gets the impact speed in m/s. */
  function fly(c, x, y, o) {
    const x0 = c.x, y0 = c.y, z0 = c.z3, st0 = c.st, st1 = c.off3 ? 1 : 0, z1 = c.bz, d = g.d, sp = opt.speed(), dist = Math.hypot(x - x0, y - y0), dx = (x - x0) / (dist || 1), dy = (y - y0) / (dist || 1); c.fly3 = true;
    const end = () => { c.x = x; c.y = y; c.z3 = z1; c.st = st1; c.tx3 = c.ty3 = 0; c.fly3 = false; opt.place(c); };
    if (o.flat) { const T = clamp(.11 + dist / d * .03, .13, .24) * sp; return anim(t => { const k = clamp(t / T, 0, 1), e = jerk(k); c.x = lerp(x0, x, e); c.y = lerp(y0, y, e); c.z3 = lerp(z0, z1, e); c.st = lerp(st0, st1, e); c.tx3 *= .8; c.ty3 *= .8; opt.place(c); if (k >= 1) { end(); return true; } return false; }); }
    const rec = o.recoil ? .045 * sp : 0, Tc = (o.recoil ? .34 : .19 + .26 * Math.min(1, dist / (9 * d))) * sp, rel = .27 * d, G = grav(), Tf = Math.sqrt(2 * rel / G), vi = G * Tf, vb = .19 * vi, Tb = 2 * vb / G, Ts = .06, spin0 = c.spin, spinD = o.recoil ? 2.2 : (c.i3 % 2 ? .5 : -.5) * Math.min(1, dist / (6 * d));
    const peak = Math.max(.5 * d, Math.min(1.0 * d, .35 * d + dist * .12)) + (Math.max(z0, z1) > .1 ? .2 * d : 0), rx = o.recoil ? o.recoil[0] * d * .16 : 0, ry = o.recoil ? o.recoil[1] * d * .16 : 0; let hit = false;
    return anim(t => {
      if (t < rec) { const k = t / rec; c.x = x0 + rx * k; c.y = y0 + ry * k; c.z3 = z0; opt.place(c); return false; }
      const tc = t - rec;
      if (tc < Tc) {
        const k = tc / Tc, e = jerk(k), a = 60 * k * (1 - k) * (1 - 2 * k) / 5.8; // a: hand acceleration, −1…1
        c.x = lerp(x0 + rx, x - dx * d * .025, e); c.y = lerp(y0 + ry, y - dy * d * .025, e); const up = 1 - Math.pow(1 - Math.min(1, k / .42), 3), dn = jerk(clamp((k - .45) / .55, 0, 1));
        c.z3 = lerp(lerp(z0, Math.max(z0, z1) + peak, up), z1 + rel, dn); c.ty3 = (o.recoil ? .55 : .16) * a * dx; c.tx3 = (o.recoil ? .55 : .16) * a * dy; c.st = lerp(st0, st1, jerk(clamp((k - .25) / .6, 0, 1))); c.spin = spin0 + spinD * e;
      } else {
        const tf = tc - Tc; c.st = st1;
        if (tf < Tf) c.z3 = z1 + rel - .5 * G * tf * tf;
        else { if (!hit) { hit = true; if (o.onLand) o.onLand(vi / d * .022); } const b = tf - Tf; c.z3 = z1 + Math.max(0, b < Tb ? vb * b - .5 * G * b * b : 0); const s = clamp(b / Ts, 0, 1), q = 1 - (1 - s) * (1 - s); c.x = x - dx * d * .025 * (1 - q); c.y = y - dy * d * .025 * (1 - q); const w = Math.exp(-b * 45) * .05; c.tx3 = w * Math.sin(b * 190) * dy; c.ty3 = w * Math.sin(b * 190) * dx; if (b > Math.max(Tb, Ts) + .03) { end(); return true; } }
      }
      opt.place(c); return false;
    }).then(() => { if (c.fly3) end(); });
  }

  // ---------------------------------------------------------------- dice
  function clearDice() { dice.forEach(o => scene.remove(o.m)); dice = []; loop(); }
  function addDie(o) { const m = new THREE.Mesh(dieGeo, dieMat[o.own]); m.castShadow = m.receiveShadow = true; m.scale.setScalar(g.ds); scene.add(m); const e = { o, m, yaw: 0 }; dice.push(e); o.d3 = e; return e; }
  function restDie(o) { const e = o.d3 || addDie(o); e.yaw = -o.r * Math.PI / 180; e.m.position.set(X(o.x), Y(o.y), g.ds / 2); e.m.quaternion.copy(faceUp(FACE_V.indexOf(o.v), e.yaw)); loop(); }
  const halves = side => (side === 0 ? g.cxR : g.cxL);
  /** free spot for a die at (px,py)? strict also keeps off squares the next checkers are likely to need */
  function spotFree(px, py, strict, skip) {
    const need = g.d / 2 + g.ds * .74;
    for (const c of cks) { if (c.el.style.display === 'none' || c.off3) continue; if (Math.hypot(c.tx - px, c.ty - py) < need) return false; }
    if (strict && Math.abs(py - g.cy) > g.innerH * .24) return false;
    return !dice.some(e => e !== skip && e.done && Math.hypot(X(0) + e.m.position.x - 2 * X(0) - px, (g.H / 2 - e.m.position.y) - py) < g.ds * 1.45);
  }
  function throwDice(side, list) {                                    // list: die records from ui.js, values already decided
    const k = g.ds, cx = halves(side), from = side === 0 ? 1 : -1, inHalf = c => c.el.style.display !== 'none' && !c.off3 && !c.onBar && Math.abs(c.tx - cx) < 3 * g.u + g.d;
    const edge = from > 0 ? g.W + pad - (cx + 3 * g.u) : (cx - 3 * g.u) + pad;
    const s = findThrow({ w: 6 * g.u / k, h: g.innerH / k, rail: Math.max(hF, hB) / k, r: g.d / 2 / k, t: THICK * g.d / k, soft: look.kind[1] === FELT, dice: list.length, from, entry: edge / k + .9,
      checkers: cks.filter(inHalf).map(c => [(c.tx - cx) / k, (g.cy - c.ty) / k, c.bz / k]), clear: (x, y, strict) => spotFree(cx + x * k, g.cy - y * k, strict) }, Math.random);
    const es = list.map(addDie);
    if (!s) { list.forEach(restDie); opt.sound('dice'); es.forEach(e => { e.done = true; }); return Promise.resolve(false); }   // practically never: no room anywhere
    const pre = list.map((o, i) => { const [a, sg] = s.top[i], body = AX[a * 2 + (sg > 0 ? 0 : 1)], v = AX[FACE_V.indexOf(o.v)]; const q = new THREE.Quaternion().setFromUnitVectors(v, body); return q.multiply(new THREE.Quaternion().setFromAxisAngle(v, Math.floor(Math.random() * 4) * Math.PI / 2)); });
    const sp = opt.speed() * 1.3, qa = new THREE.Quaternion(), qb = new THREE.Quaternion(); let ev = 0; const N = s.frames.length - 1;
    return anim(t => {
      const f = Math.min(N, t / sp / s.dt), i = Math.min(N - 1, Math.floor(f)), u = f - i;
      es.forEach((e, j) => { const a = s.frames[i][j], b = s.frames[i + 1][j]; e.m.position.set(X(cx) + lerp(a[0], b[0], u) * k, Y(g.cy) + lerp(a[1], b[1], u) * k, lerp(a[2], b[2], u) * k); qa.set(a[3], a[4], a[5], a[6]); qb.set(b[3], b[4], b[5], b[6]); e.m.quaternion.copy(qa.slerp(qb, u)).multiply(pre[j]); });
      while (ev < s.events.length && s.events[ev].t <= t / sp) { const q = s.events[ev++]; opt.impact(q.k, q.v); }
      return f >= N;
    }).then(() => { es.forEach((e, j) => {
      const o = e.o, up = new THREE.Vector3().copy(UP[FACE_V.indexOf(o.v)]).applyQuaternion(e.m.quaternion); e.yaw = Math.atan2(-up.x, up.y); e.done = true;
      o.x = e.m.position.x + g.W / 2; o.y = g.H / 2 - e.m.position.y; o.r = -e.yaw * 180 / Math.PI; o.rest = [(o.x - cx) / g.u, (o.y - g.cy) / g.d];
    }); return true; });
  }
  /** slide a die that rests at o to (x,y), picked up a little on the way */
  function slideDie(o, x, y, T) { const e = o.d3; if (!e) return Promise.resolve(); const p = e.m.position.clone(), tx = X(x), ty = Y(y), sp = opt.speed(); o.x = x; o.y = y; return anim(t => { const k = clamp(t / (T * sp || .001), 0, 1), q = jerk(k); e.m.position.set(lerp(p.x, tx, q), lerp(p.y, ty, q), g.ds / 2 + Math.sin(Math.PI * k) * g.ds * .5); return k >= 1; }); }
  /** a checker is about to land at (x,y): push any die in the way to a free place */
  function makeRoom(x, y) {
    dice.forEach(e => { if (!e.done || Math.hypot(e.o.x - x, e.o.y - y) > g.d / 2 + g.ds * .62) return; const cx = halves(e.o.side); let best = null;
      for (let i = -5; i <= 5; i++) for (let j = -2; j <= 2; j++) { const px = cx + i * g.u * .5, py = g.cy + j * g.ds * .7, q = Math.hypot(px - e.o.x, py - e.o.y); if (Math.abs(i) * g.u * .5 + g.ds * .6 < 3 * g.u && spotFree(px, py, false, e) && Math.hypot(px - x, py - y) > g.d / 2 + g.ds * .74 && (!best || q < best[0])) best = [q, px, py]; }
      if (best) { e.o.rest = [(best[1] - cx) / g.u, (best[2] - g.cy) / g.d]; slideDie(e.o, best[1], best[2], .2); } });
  }
  /** target: {x,y,scale,value,spin,hidden,dead,field} */
  function setCube(c, snap) {
    const vals = [2, 32, 4, 16, 64, 8], q1 = faceUp(vals.indexOf(c.value) < 0 ? 4 : vals.indexOf(c.value), 0), s1 = c.scale, fl = c.field ? 0 : hB, x1 = X(c.x), y1 = Y(c.y), z1 = fl + s1 * g.qs / 2; cubeM.visible = !c.hidden; cubeMat.color.setScalar(c.dead ? .42 : 1);
    if (cube.an) cube.an.stop = true;
    if (snap || !cube.set || c.hidden) { Object.assign(cube, { x: x1, y: y1, z: z1, s: s1, floor: fl, set: true }); cube.q.copy(q1); loop(); return; }
    const a = { x: cube.x, y: cube.y, z: cube.z, s: cube.s, q: cube.q.clone() }, me = { stop: false }, T = .62 * opt.speed(), turn = a.q.angleTo(q1) > .3; cube.an = me; const G = grav(); let landed = false;
    if (Math.hypot(a.x - x1, a.y - y1) < 1 && !turn && Math.abs(a.s - s1) < .01) { cube.floor = fl; loop(); return; }
    anim(t => { if (me.stop) return true; const k = clamp(t / T, 0, 1), e = jerk(k); cube.x = lerp(a.x, x1, e); cube.y = lerp(a.y, y1, e); cube.s = lerp(a.s, s1, e); cube.q.copy(a.q).slerp(q1, jerk(clamp((k - .08) / .78, 0, 1))); cube.floor = k < .5 ? cube.floor : fl;
      const b = t - T; if (k < 1) cube.z = lerp(a.z, z1, e) + Math.sin(Math.PI * k) * g.qs * 1.1; else { if (!landed) { landed = true; opt.impact('wood', .5); } const v = G * .016; cube.z = z1 + Math.max(0, v * b - .5 * G * b * b); } return b > .06; });
  }

  // ---------------------------------------------------------------- size and design
  let sig = '', sized = '';
  function layout(geo, th, nums) {
    g = geo; theme = th; numbers = nums; look = LOOK[th.id] || LOOK.midnight; g.qs = g.qs || g.ds;
    hF = g.d * .46; hB = g.d * .30; pad = Math.round(Math.max(10, g.d * .5)); const w = g.W + 2 * pad, h = g.H + 2 * pad;
    canvas.style.cssText = 'left:' + -pad + 'px;top:' + -pad + 'px;width:' + w + 'px;height:' + h + 'px'; const sz = w + 'x' + h + '@' + dpr; if (sz !== sized) { sized = sz; renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); }   // a new drawing buffer is big: only when the size really changed
    D = h / 2 / Math.tan(cam.fov * Math.PI / 360); cam.aspect = w / h; cam.position.set(0, 0, D); cam.near = D * .6; cam.far = D * 1.1; cam.lookAt(0, 0, 0); cam.updateProjectionMatrix();
    const R = Math.hypot(g.W, g.H) / 2 + g.d; key.position.set(-.42, .42, 1).normalize().multiplyScalar(R * 2.2); fill.position.set(.6, -.5, .7).multiplyScalar(R); const sc = key.shadow.camera; sc.left = sc.bottom = -R; sc.right = sc.top = R; sc.near = R; sc.far = R * 3.4; sc.updateProjectionMatrix();
    key.shadow.radius = clamp(g.d * .075 * key.shadow.mapSize.x / (2 * R), 1.5, 9); key.shadow.normalBias = .5; key.shadow.bias = -.0004; key.shadow.intensity = .9;
    const s = [g.W, g.H, th.id, nums, dpr].join(); if (s !== sig) { const newTheme = !sig || sig.split(',')[2] !== th.id; sig = s; buildBoard(); if (newTheme) { buildPieces(); buildDice(); } }
    loop();
  }
  return { canvas, layout, fly, invalidate: loop, clearDice, restDie, throwDice, slideDie, makeRoom, setCube, get heights() { return { bar: hB, rail: hF, thick: THICK * g.d }; }, get busy() { return anims.size > 0; },
    shift: c => { const k = D / (D - c.z3 - THICK * g.d * (1 - c.st) * .9); return [g.W / 2 + (c.x - g.W / 2) * k, g.H / 2 + (c.y - g.H / 2) * k]; },
    drawNow: () => { if (g) draw(); }, tops: () => dice.map(e => { const q = e.m.quaternion; let b = 0; AX.forEach((a, i) => { if (a.clone().applyQuaternion(q).z > AX[b].clone().applyQuaternion(q).z) b = i; }); return { v: FACE_V[b], z: AX[b].clone().applyQuaternion(q).z, want: e.o.v, x: e.o.x, y: e.o.y }; }),
    stats: () => ({ tex: renderer.info.memory.textures, geo: renderer.info.memory.geometries, prog: renderer.info.programs.length, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, dpr }), lose: () => renderer.forceContextLoss(),
    destroy() { dead = true; if (raf) cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onHide); canvas.removeEventListener('webglcontextlost', gone); if (baked) baked.dispose(); pieceTex.forEach(t => t.dispose()); renderer.dispose(); canvas.remove(); } };
}
window.BG3D = { create, findThrow, version: 1 };
