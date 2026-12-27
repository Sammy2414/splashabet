// The lagoon. It knows nothing about rules: main.js tells it which letters are
// sunk, how far round the shark is, and whose colour the rope should wear.
import * as THREE from 'three';
import { letterGeometry } from './letters3d.js';
import { LETTERS, PEARLS } from './game.js';

const FOAM = ['#f0443e', '#f07800', '#d6317f', '#7446d8', '#0f7fd0'];
const GAP = 2.56, REACH = 2.75, FLOATS = 64;
const { sin, cos, PI, hypot, min, max, random } = Math;
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (a, b, dt, k) => lerp(b, a, Math.exp(-k * dt));

function hexagon() {
  // A rounded hexagon, extruded with a soft bevel, lying flat.
  const s = new THREE.Shape(), r = 1.16, k = .16;
  for (let i = 0; i < 6; i++) {
    const at = j => { const a = PI / 6 + j * PI / 3; return [cos(a) * r, sin(a) * r]; };
    const [px, py] = at(i - 1), [x, y] = at(i), [nx, ny] = at(i + 1);
    const a = [lerp(x, px, k), lerp(y, py, k)], b = [lerp(x, nx, k), lerp(y, ny, k)];
    i ? s.lineTo(...a) : s.moveTo(...a);
    s.quadraticCurveTo(x, y, ...b);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: .3, bevelSize: .08, bevelThickness: .1, bevelSegments: 3, curveSegments: 4 });
  return g.rotateX(-PI / 2);
}

const waterShader = {
  vertexShader: `varying vec2 w; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xz; gl_Position=projectionMatrix*viewMatrix*p; }`,
  fragmentShader: `
    precision highp float;
    varying vec2 w; uniform float t, shore, depth;
    float net(vec2 p, float s){
      p += .45*vec2(sin(p.y*1.3+s), cos(p.x*1.1-s*.8));
      p += .3*vec2(sin(p.y*2.3-s*1.3), cos(p.x*2.1+s));
      return smoothstep(.2,.0,abs(sin(p.x)*sin(p.y)));
    }
    void main(){
      float edge = w.y - shore + .7*sin(w.x*.32) + .35*sin(w.x*.9+1.3);
      float wash = .35*sin(t*.7) + .12*sin(w.x*1.6+t);
      float d = clamp(edge/depth,0.,1.);
      vec3 sea = mix(vec3(.40,.90,.84), vec3(.05,.66,.74), smoothstep(0.,.45,d));
      sea = mix(sea, vec3(.01,.47,.62), smoothstep(.45,1.,d));
      sea += vec3(.55,.75,.6)*net(w*.62, t*.55)*(.30-.18*d);
      sea += .05*net(w*.3+4., t*.3);
      vec3 sand = vec3(1.,.87,.62) - .05*step(.55,fract(sin(dot(floor(w*7.),vec2(12.9,78.2)))*43758.5));
      sand = mix(sand, vec3(.86,.69,.44), smoothstep(-1.5,-.2,edge-wash));
      float foam = smoothstep(.0,.08,edge-wash)*smoothstep(.5,.2,edge-wash);
      vec3 c = mix(sand, sea, smoothstep(-.03,.03,edge-wash));
      gl_FragColor = vec4(mix(c, vec3(1.), foam*.9), 1.);
      #include <colorspace_fragment>
    }`,
};

// Our own shark: a round, spotty glutton who wears a bib. Swims towards +x.
function makeShark() {
  const mat = (color, roughness = .6) => new THREE.MeshStandardMaterial({ color, roughness });
  const skin = mat('#4a4fb5'), spot = mat('#7f86e0'), belly = mat('#fff0dc'), dark = mat('#1b1536', .25),
    white = mat('#ffffff', .3), bib = mat('#ff6b57', .8), gum = mat('#8c2348');
  // Leaned back like the letters, so its side and fin show from above.
  const root = new THREE.Group(), turn = new THREE.Group(), g = new THREE.Group();
  root.add(turn); turn.add(g); root.rotation.x = -.75; g.rotation.z = .1;
  const mesh = (geo, m, x = 0, y = 0, z = 0, parent = g) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o;
  };
  const ball = new THREE.SphereGeometry(1, 28, 20);
  mesh(ball, skin).scale.set(1.35, .92, 1.04);
  mesh(ball, belly, .14, -.17, 0).scale.set(1.27, .8, .98);
  const fin = (pts, w) => {
    const f = new THREE.Shape(); f.moveTo(...pts[0]);
    for (let i = 1; i < pts.length; i += 2) f.quadraticCurveTo(...pts[i], ...pts[i + 1]);
    return new THREE.ExtrudeGeometry(f, { depth: w, bevelSize: .09, bevelThickness: .09, bevelSegments: 4, curveSegments: 10 }).translate(0, 0, -w / 2);
  };
  mesh(fin([[.55, -.1], [.3, .75], [-.45, 1.1], [-.35, .5], [-.6, -.1]], .12), skin, -.1, .8, 0);
  for (const [x, y, z, k] of [[-.35, .74, .5, .17], [-.72, .66, .3, .12], [-.45, .74, -.48, .14], [-.85, .56, -.3, .1], [.05, .8, -.42, .09]])
    mesh(ball, spot, x, y, z).scale.set(k, k * .45, k);
  for (const e of [1, -1]) {
    const f = mesh(fin([[.3, 0], [.25, .5], [-.1, .72], [-.35, .6], [-.3, 0]], .08), skin, .1, -.15, e * .92);
    f.rotation.x = e * 1.75;
    mesh(ball, white, .86, .56, e * .42).scale.setScalar(.27);
    mesh(ball, dark, 1.03, .64, e * .43).scale.setScalar(.16);
    mesh(ball, white, 1.12, .75, e * .39).scale.setScalar(.05);
  }
  // A wide grin wrapped round the snout, with uneven teeth.
  const on = (a, y, k) => { const c = Math.sqrt(1 - (y / .92) ** 2) * k; return [cos(a) * 1.35 * c, y, sin(a) * 1.04 * c]; };
  const lips = new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => { const a = (i / 6 - 1) * .85; return new THREE.Vector3(...on(a, .1 + .2 * (a / .85) ** 2, 1.02)); }));
  mesh(new THREE.TubeGeometry(lips, 24, .095, 8), gum);
  for (let i = 0; i < 7; i++) {
    const a = (i / 3 - 1) * .68, size = i === 4 ? .17 : .11;
    const t = mesh(new THREE.ConeGeometry(size * .75, size * 1.9, 5), white, ...on(a, .16 + .2 * (a / .85) ** 2, 1.1));
    t.rotation.x = PI;
  }
  const cloth = mesh(ball, bib, .42, -.32, 0); cloth.scale.set(1.12, .6, .92);
  for (const e of [1, -1]) mesh(ball, bib, -.2, .1, e * 1.05).scale.set(.24, .13, .15);
  const tail = new THREE.Group(); tail.position.set(-1.05, .05, 0); g.add(tail);
  mesh(ball, skin, -.18, 0, 0, tail).scale.set(.62, .4, .38);
  mesh(fin([[.1, .12], [-.2, .8], [-.95, 1.15], [-.85, .5], [-.55, .05], [-.8, -.35], [-.8, -.85], [-.2, -.55], [.1, -.12]], .1), skin, -.5, 0, 0, tail);
  Object.assign(root.userData, { tail, turn });
  return root;
}

function makePalm(lean) {
  const g = new THREE.Group();
  const bark = new THREE.MeshStandardMaterial({ color: '#a8713d', roughness: .9 });
  const leaf = new THREE.MeshStandardMaterial({ color: '#1f9d57', roughness: .7, side: THREE.DoubleSide });
  for (let i = 0; i < 7; i++) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(.2 - i * .012, .27 - i * .012, .75, 9), bark);
    m.position.set(lean * i * i * .035, i * .68 + .3, 0); m.rotation.z = -lean * i * .09; m.castShadow = true; g.add(m);
  }
  const top = new THREE.Group(); top.position.set(lean * 1.5, 4.85, 0); g.add(top);
  for (let i = 0; i < 8; i++) {
    const p = new THREE.PlaneGeometry(2.7, .85, 8, 2), a = p.attributes.position;
    for (let j = 0; j < a.count; j++) {
      const x = a.getX(j) + 1.35, y = a.getY(j), k = x / 2.7;
      a.setXYZ(j, x, .5 * sin(k * 2.2) - 1.5 * k * k - Math.abs(y) * .5, y * (sin(k * PI) * .9 + .12));
    }
    p.computeVertexNormals();
    const m = new THREE.Mesh(p, leaf); m.rotation.y = i * PI / 4 + .2; m.castShadow = true; top.add(m);
  }
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(new THREE.SphereGeometry(.22, 10, 8), bark);
    c.position.set(cos(i * 2.1) * .27, -.2, sin(i * 2.1) * .27); top.add(c);
  }
  g.userData.top = top;
  return g;
}

function makeUmbrella() {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, 2.6, 8), new THREE.MeshStandardMaterial({ color: '#fff6e4' }));
  pole.position.y = 1.3; pole.castShadow = true; g.add(pole);
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(1.7, .8, 3, 1, true, i * PI / 4, PI / 4),
      new THREE.MeshStandardMaterial({ color: i % 2 ? '#fff6e4' : '#f0443e', side: THREE.DoubleSide, roughness: .8 }));
    m.position.y = 2.5; m.castShadow = true; g.add(m);
  }
  g.rotation.set(.18, 0, -.22);
  return g;
}

export function createScene(canvas, { onTap, calm = false }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0a8ea6');
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 200);
  const PITCH = 61 * PI / 180;

  scene.add(new THREE.HemisphereLight('#f4fdff', '#3fb0b4', 1.9));
  const sun = new THREE.DirectionalLight('#fff0d0', 2.7);
  sun.position.set(-9, 20, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 60 });
  sun.shadow.normalBias = .04;
  scene.add(sun, sun.target);

  const water = new THREE.Mesh(new THREE.PlaneGeometry(240, 240).rotateX(-PI / 2),
    new THREE.ShaderMaterial({ ...waterShader, uniforms: { t: { value: 0 }, shore: { value: -9 }, depth: { value: 22 } } }));
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-PI / 2), new THREE.ShadowMaterial({ color: '#03404f', opacity: .32 }));
  shade.position.y = .02; shade.receiveShadow = true;
  scene.add(water, shade);

  // ---- letters -----------------------------------------------------------
  const padGeo = hexagon();
  const padMats = FOAM.map(color => new THREE.MeshStandardMaterial({ color, roughness: .62 }));
  const noodle = new THREE.MeshStandardMaterial({ color: '#fffaf0', roughness: .5, emissive: '#fffaf0', emissiveIntensity: .12 });
  const pearlMat = new THREE.MeshStandardMaterial({ color: '#ffcf2e', roughness: .15, metalness: .15, emissive: '#ffb300', emissiveIntensity: .35 });
  const pearlGeo = new THREE.SphereGeometry(.2, 16, 12);
  const ringGeo = new THREE.RingGeometry(.97, 1.08, 40).rotateX(-PI / 2);
  const hitGeo = new THREE.CylinderGeometry(1, 1, .5, 14), hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const pads = [...LETTERS].map((ch, i) => {
    const g = new THREE.Group();
    const pad = new THREE.Mesh(padGeo, padMats[(i * 2 + (i / 5 | 0)) % 5]);
    pad.position.y = -.12; pad.castShadow = pad.receiveShadow = true;
    const glyph = new THREE.Mesh(letterGeometry(ch), noodle);
    glyph.position.set(0, .64, .02); glyph.rotation.x = -PI / 2 + .62; glyph.scale.setScalar(.94);
    glyph.castShadow = glyph.receiveShadow = true;
    const hit = new THREE.Mesh(hitGeo, hitMat); hit.position.y = .3; hit.userData.i = i;
    g.add(pad, glyph, hit);
    if (PEARLS.includes(ch)) {
      const p = new THREE.Mesh(pearlGeo, pearlMat); p.position.set(.84, .4, .4); p.castShadow = true; g.add(p);
    }
    const foam = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: .55, depthWrite: false }));
    foam.position.y = .04;
    scene.add(g, foam);
    return { g, pad, foam, hit, x: 0, z: 0, y: 0, vy: 0, dip: 0, up: true, delay: 0, wob: random() * 7, tilt: 0, ch };
  });
  const hits = pads.map(p => p.hit);

  // ---- lane rope: the visible clock --------------------------------------
  const rope = new THREE.InstancedMesh(new THREE.SphereGeometry(.17, 12, 8), new THREE.MeshStandardMaterial({ roughness: .45 }), FLOATS);
  rope.castShadow = true;
  scene.add(rope);
  const shark = makeShark(); shark.scale.setScalar(1.15); scene.add(shark);
  const wake = Array.from({ length: 5 }, () => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, depthWrite: false }));
    m.position.y = .05; scene.add(m); return m;
  });

  // ---- shore -------------------------------------------------------------
  const palms = [makePalm(1), makePalm(-1), makePalm(.7)], umbrella = makeUmbrella();
  scene.add(...palms, umbrella);
  const star = new THREE.Mesh((() => {
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? .22 : .55, a = i * PI / 5; i ? s.lineTo(sin(a) * r, cos(a) * r) : s.moveTo(0, r); }
    return new THREE.ExtrudeGeometry(s, { depth: .08, bevelSize: .08, bevelThickness: .08, bevelSegments: 2 }).rotateX(-PI / 2);
  })(), padMats[1]);
  star.castShadow = true; scene.add(star);
  // A sandbar in the middle of the rings, where the Challenge button sits.
  const islet = new THREE.Group();
  const mound = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 12), new THREE.MeshStandardMaterial({ color: '#ffdf9f', roughness: 1 }));
  mound.scale.set(4, .3, 2.1); mound.receiveShadow = true;
  const shell = new THREE.Mesh(star.geometry, padMats[0]);
  shell.position.set(.1, .3, .1); shell.rotation.y = .4; shell.castShadow = true;
  const surf = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: .6, depthWrite: false }));
  surf.position.y = .05; surf.scale.set(4, 1, 2.1);
  islet.add(mound, shell, surf); scene.add(islet);

  // ---- splashes ----------------------------------------------------------
  const DROPS = 90, drops = [], tmp = new THREE.Object3D();
  const dropMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(.12, 8, 6), new THREE.MeshStandardMaterial({ color: '#e9ffff', roughness: .2, emissive: '#9be8ec', emissiveIntensity: .4 }), DROPS);
  dropMesh.frustumCulled = rope.frustumCulled = false;
  scene.add(dropMesh);
  const ripples = Array.from({ length: 10 }, () => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0, depthWrite: false }));
    m.position.y = .06; m.userData.a = 9; scene.add(m); return m;
  });
  let nextRipple = 0;
  function splash(x, z, power = 1) {
    for (let i = 0; i < 16 * power && drops.length < DROPS; i++) {
      const a = random() * PI * 2, s = (1 + random() * 2.4) * power ** .5;
      drops.push({ x, y: .2, z, vx: cos(a) * s, vz: sin(a) * s, vy: 4 + random() * 5 * power ** .5, r: .5 + random() });
    }
    for (let i = 0; i < 2; i++) {
      const r = ripples[nextRipple++ % ripples.length];
      r.position.x = x; r.position.z = z; r.userData.a = -i * .16; r.userData.s = power;
    }
  }

  // ---- layout and camera -------------------------------------------------
  let half = [9, 9], corner = 9, perimeter = 1, size = [0, 0], inset = { top: 0, bottom: 0 };
  // One circle of letters. Only on a phone held sideways, it stretches into an oval so
  // the letters stay big enough to tap.
  const around = (h, c) => 4 * (h[0] + h[1] - 2 * c) + 2 * PI * c;
  function shape(rz) {
    const rx = rz + max(0, LETTERS.length * GAP - 2 * PI * rz) / 4;
    return { ring: [rx, rz], corner: rz };
  }
  const SHAPES = [shape(LETTERS.length * GAP / (2 * PI)), shape(3.7)];
  // A rounded rectangle walked by distance, starting at the middle of the front edge.
  function track(f, out, half_ = half, corner_ = corner) {
    const [a, b] = half_, corner = corner_, perimeter = around(half_, corner);
    const sx = a - corner, sz = b - corner, q = corner * PI / 2;
    let d = ((f % 1) + 1) % 1 * perimeter;
    const seg = [[sx, 0, b, 1, 0], [q], [2 * sz, a, sz, 0, -1], [q], [2 * sx, sx, -b, -1, 0], [q], [2 * sz, -a, -sz, 0, 1], [q], [sx, -sx, b, 1, 0]];
    for (let i = 0; i < seg.length; i++) {
      const [len, x, z, dx, dz] = seg[i];
      if (d > len && i < 8) { d -= len; continue; }
      if (seg[i].length > 1) { out.x = x + dx * d; out.z = z + dz * d; out.a = Math.atan2(-dz, dx); return out; }
      const k = (i - 1) / 2, t = d / corner, [cx, cz] = [[sx, sz], [sx, -sz], [-sx, -sz], [-sx, sz]][k];
      const ang = PI / 2 - k * PI / 2 - t;
      out.x = cx + cos(ang) * corner; out.z = cz + sin(ang) * corner; out.a = k * PI / 2 + t;
      return out;
    }
  }
  const v = new THREE.Vector3();
  function frame(hw, c, w, h) {
    // Pull back until the rope, and the shark's fin, sit inside the free area.
    const availW = w - 12, availH = max(120, h - inset.top - inset.bottom);
    const pts = [];
    for (let i = 0; i < 32; i++) { const o = track(i / 32, {}, [hw[0] + .85, hw[1] + .85], c + .85); pts.push([o.x, 0, o.z], [o.x, 1.2, o.z]); }
    camera.aspect = w / h; camera.clearViewOffset(); camera.updateProjectionMatrix();
    let lo = 8, hi = 150, box;
    for (let i = 0; i < 22; i++) {
      const d = (lo + hi) / 2;
      camera.position.set(0, sin(PITCH) * d, cos(PITCH) * d); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
      box = [1e9, -1e9, 1e9, -1e9];
      for (const p of pts) {
        v.set(...p).project(camera);
        const X = (v.x + 1) / 2 * w, Y = (1 - v.y) / 2 * h;
        box = [min(box[0], X), max(box[1], X), min(box[2], Y), max(box[3], Y)];
      }
      const ok = v.z < 1 && box[1] - box[0] <= availW && box[3] - box[2] <= availH;
      ok ? hi = d : lo = d;
    }
    return { d: hi, dy: (box[2] + box[3]) / 2 - (inset.top + availH / 2) };
  }
  function pickShape(w, h) {
    const [round, oval] = SHAPES.map(s => [frame(s.ring.map(r => r + REACH), s.corner + REACH, w, h), s]);
    return h < 520 && oval[0].d < round[0].d * .85 ? oval : round;
  }
  let base = new THREE.Vector3();
  function resize(first) {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    size = [w, h];
    renderer.setPixelRatio(min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    const [f, s] = pickShape(w, h);
    half = s.ring.map(r => r + REACH); corner = s.corner + REACH;
    perimeter = around(half, corner);
    // Clockwise from the top.
    const spots = pads.map((_, i) => { const o = track(.5 - i / pads.length, {}, s.ring, s.corner); return [o.x, o.z, o.a]; });
    spots.forEach(([x, z, a], i) => { const p = pads[i]; p.pad.rotation.y = a;   // flat sides meet the neighbours
      p.tx = x; p.tz = z; if (first) { p.x = x; p.z = z; } });
    base.set(0, sin(PITCH) * f.d, cos(PITCH) * f.d);
    camera.position.copy(base); camera.lookAt(0, 0, 0);
    camera.setViewOffset(w, h, 0, Math.round(f.dy), w, h);
    const shore = -half[1] - 2.1;
    water.material.uniforms.shore.value = shore;
    water.material.uniforms.depth.value = 2 * half[1] + 7;
    palms[0].position.set(-half[0] * .82, 0, shore - 2.4);
    palms[1].position.set(half[0] * .86, 0, shore - 2.9);
    palms[2].position.set(half[0] * .86 + 2.6, 0, shore - 4.2);
    umbrella.position.set(-half[0] * .2, 0, shore - 3.4);
    star.position.set(half[0] * .4, .06, shore - 1.9);
    const r = max(half[0], half[1]) + 9;
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r });
    sun.shadow.camera.updateProjectionMatrix();
  }

  // ---- input -------------------------------------------------------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let hover = -1, down = -1;
  const pick = e => {
    const r = canvas.getBoundingClientRect();
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2);
    ray.setFromCamera(ndc, camera);
    const h = ray.intersectObjects(hits, false).find(h => pads[h.object.userData.i].up);
    return h ? h.object.userData.i : -1;
  };
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') { hover = pick(e); canvas.style.cursor = hover >= 0 ? 'pointer' : ''; }
  });
  canvas.addEventListener('pointerleave', () => { hover = down = -1; });
  canvas.addEventListener('pointercancel', () => { down = -1; });
  canvas.addEventListener('pointerdown', e => { down = pick(e); if (down >= 0) pads[down].vy -= 1.6; });
  // Fire on release, inside a real click, so phones may open a keyboard.
  canvas.addEventListener('click', e => {
    // Sliding off a letter before letting go cancels it.
    const from = down, i = pick(e);
    down = -1;
    if (from >= 0 && i !== from) return;
    if (i >= 0 && pads[i].up) onTap(pads[i].ch);
  });

  // ---- animation ---------------------------------------------------------
  let time = 0, lap = 0, lapGoal = 0, sweepFrac = 0, tint = new THREE.Color('#ffd23e'), lunge = 0, shake = 0, duck = 0, armed = '';
  const pale = new THREE.Color('#fff'), alarm = new THREE.Color('#ff2f2f'), col = new THREE.Color(), pt = { x: 0, z: 0, a: 0 };

  function step(dt) {
    time += dt;
    water.material.uniforms.t.value = calm ? 1 : time;
    pads.forEach((p, i) => {
      p.x = ease(p.x, p.tx, dt, 5); p.z = ease(p.z, p.tz, dt, 5);
      if (p.delay > 0) { p.delay -= dt; if (p.delay <= 0 && p.up) splash(p.x, p.z, .35); }
      const bob = calm ? 0 : sin(time * 1.5 + p.wob) * .06;
      const lifted = (i === hover || p.ch === armed) ? .28 : 0;
      const goal = p.up && p.delay <= 0 ? bob + lifted : -4;
      // A damped spring: floats pop up past the surface, then settle.
      const k = p.up ? 70 : 34, c = p.up ? 7.5 : 9;
      p.vy += ((goal - p.y) * k - p.vy * c) * dt;
      p.y += p.vy * dt;
      const wob = calm ? 0 : .035;
      p.g.position.set(p.x, p.y, p.z);
      p.g.rotation.set(sin(time * 1.1 + p.wob) * wob + p.tilt, 0, cos(time * .9 + p.wob * 2) * wob);
      p.tilt = ease(p.tilt, 0, dt, 4);
      p.g.visible = p.y > -3.2;
      p.foam.position.set(p.x, .04, p.z);
      p.foam.visible = p.y > -.45 && p.y < .6;
      p.foam.scale.setScalar(1.22 + (calm ? 0 : sin(time * 1.5 + p.wob) * .035));
      p.foam.material.opacity = .5 * max(0, 1 - Math.abs(p.y) * 1.4);
    });

    // When a new lap begins the shark ducks under and comes up at the start.
    if (sweepFrac && lapGoal < lap - .04 && duck <= 0) duck = .5;
    if (duck > 0) duck -= dt;
    const under = duck > 0 ? sin((1 - duck / .5) * PI) : 0;
    if (duck <= .25) lap = lapGoal;
    const danger = lap > .7 && sweepFrac;
    for (let i = 0; i < FLOATS; i++) {
      const f = (i + .5) / FLOATS;
      track(f, pt);
      const passed = f < lapGoal;
      const near = Math.abs(((f - lap) % 1 + 1.5) % 1 - .5) * perimeter < 2;   // hidden by the shark
      const flash = danger && !passed && sin(time * 16) > 0;
      tmp.position.set(pt.x, passed ? -.12 : .1 + (calm ? 0 : sin(time * 2 + i * .7) * .04), pt.z);
      tmp.scale.setScalar(near ? 0 : passed ? .6 : i % 4 ? 1 : 1.35);
      tmp.rotation.set(0, 0, 0); tmp.updateMatrix();
      rope.setMatrixAt(i, tmp.matrix);
      rope.setColorAt(i, col.copy(passed || !sweepFrac ? pale : flash ? alarm : tint));
    }
    rope.instanceMatrix.needsUpdate = rope.instanceColor.needsUpdate = true;

    track(lap, pt);
    lunge = max(0, lunge - dt * .8);
    const jump = lunge > 0 ? sin(min(1, (1 - lunge) * 1.25) * PI) : 0;
    shark.position.set(lerp(pt.x, 0, jump * .55), -.16 + (calm ? 0 : sin(time * 3) * .05) + jump * 2.6 - under * 2.2, lerp(pt.z, 0, jump * .55));
    shark.userData.turn.rotation.set(0, pt.a + jump * .9, jump * .55);
    shark.scale.setScalar(1.15 + jump * .7);
    shark.userData.tail.rotation.y = sin(time * (danger ? 16 : 8)) * .45;
    wake.forEach((m, i) => {
      track(lap - (i * 1.0 + 1.6) / perimeter, pt);
      const k = i / wake.length;
      m.position.x = pt.x; m.position.z = pt.z;
      m.scale.setScalar(.45 + k * .75); m.material.opacity = jump || under ? 0 : (1 - k) * .4;
    });

    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.vy -= 16 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      if (d.y < 0) drops.splice(i, 1);
    }
    for (let i = 0; i < DROPS; i++) {
      const d = drops[i];
      if (d) { tmp.position.set(d.x, d.y, d.z); tmp.scale.setScalar(d.r); } else tmp.scale.setScalar(0);
      tmp.updateMatrix(); dropMesh.setMatrixAt(i, tmp.matrix);
    }
    dropMesh.instanceMatrix.needsUpdate = true;
    for (const r of ripples) {
      const a = r.userData.a += dt;
      r.visible = a > 0 && a < 1;
      r.scale.setScalar(.8 + a * 2.2 * (r.userData.s || 1)); r.material.opacity = .7 * (1 - a);
    }
    palms.forEach((p, i) => { p.userData.top.rotation.y = calm ? 0 : sin(time * .8 + i) * .06; });
    shake = max(0, shake - dt * 2);
    camera.position.copy(base);
    if (shake && !calm) camera.position.add(v.set(sin(time * 61), sin(time * 47), 0).multiplyScalar(shake * .35));
  }

  let last = 0, running = true;
  function loop(now) {
    if (!running) return;
    requestAnimationFrame(loop);
    // Long gaps (a hidden tab) are clamped so the springs never explode.
    let dt = min(.1, (now - last) / 1000 || 0); last = now;
    while (dt > 0) { step(min(dt, 1 / 50)); dt -= 1 / 50; }
    renderer.render(scene, camera);
  }
  resize(true);
  const ro = new ResizeObserver(() => resize());
  ro.observe(canvas);
  requestAnimationFrame(loop);

  return {
    setInsets(top, bottom) { if (top !== inset.top || bottom !== inset.bottom) { inset = { top, bottom }; resize(); } },
    // Bring the raft in line with the game, animating whatever changed.
    setSunk(sunk) {
      let order = 0;
      for (const p of pads) {
        const up = !sunk.includes(p.ch);
        if (up === p.up) continue;
        p.up = up;
        if (up) { p.y = -2.5; p.vy = 0; p.delay = .02 + order++ * .028; }
        else {
          p.vy = -7; p.delay = 0; splash(p.x, p.z, 1);
          for (const q of pads) { const d = hypot(q.x - p.x, q.z - p.z); if (q !== p && d < 4) { q.vy -= 2.6 / d; q.tilt += (q.z - p.z) / d * .12; } }
        }
      }
    },
    // f: 0..1 round the raft. active: whether a turn is really being timed.
    setLap(f, active, color) { lapGoal = f; sweepFrac = active; if (color) tint.set(color); },
    arm(ch) { armed = ch || ''; },
    refuse(ch) { const p = pads[LETTERS.indexOf(ch)]; if (p) p.tilt = .5; },
    chomp() {
      lunge = 1; shake = 1;
      for (const p of pads) if (p.up) p.vy += 2 + random() * 3;
      splash(0, 0, 2);
    },
    party() { for (let i = 0; i < 5; i++) setTimeout(() => splash((random() - .5) * half[0], (random() - .5) * half[1], 1.2), i * 260); },
    // The middle of the island on screen, and how many pixels one unit spans.
    middle() {
      v.set(0, .3, 0).project(camera);
      const x = (v.x + 1) / 2 * size[0], y = (1 - v.y) / 2 * size[1];
      v.set(1, .3, 0).project(camera);
      return [x, y, (v.x + 1) / 2 * size[0] - x];
    },
    // Where a letter sits on screen, for tests and for screen reader focus.
    where(ch) {
      const p = pads[LETTERS.indexOf(ch)];
      v.set(p.x, .4, p.z).project(camera);
      return [(v.x + 1) / 2 * size[0], (1 - v.y) / 2 * size[1]];
    },
  };
}
