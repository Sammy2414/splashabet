// The alphabet, drawn from scratch as bent foam noodles. Each letter is a list
// of strokes on a flat plane (about 1 wide, 1.4 tall); each stroke is swept
// into a round tube with ball ends.
import { BufferGeometry, Float32BufferAttribute, SphereGeometry } from 'three';

const arc = (cx, cy, rx, ry, from, to, n = 18) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = (from + (to - from) * i / n) * Math.PI / 180;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
  });
const line = (...p) => p;           // corners get a ball joint, see build()
const L = -.44, R = .44, T = .7, B = -.7;

const SHAPES = {
  A: [line([-.52, B], [0, T], [.52, B]), line([-.3, -.2], [.3, -.2])],
  B: [line([L, B], [L, T]), [[L, T], ...arc(.06, .37, .34, .33, 90, -90), [L, .04]], [[L, .04], ...arc(.1, -.33, .38, .37, 90, -90), [L, B]]],
  C: [arc(.06, 0, .54, T, 48, 312, 26)],
  D: [line([L, B], [L, T]), [[L, T], ...arc(-.06, 0, .54, T, 90, -90, 24), [L, B]]],
  E: [line([.4, T], [L, T], [L, B], [.4, B]), line([L, 0], [.26, 0])],
  F: [line([.42, T], [L, T], [L, B]), line([L, 0], [.26, 0])],
  G: [arc(.04, 0, .54, T, 48, 335, 28), line([.53, -.3], [.53, -.04], [.12, -.04])],
  H: [line([L, B], [L, T]), line([R, B], [R, T]), line([L, 0], [R, 0])],
  I: [line([0, B], [0, T]), line([-.28, T], [.28, T]), line([-.28, B], [.28, B])],
  J: [[[.3, T], [.3, -.28], ...arc(-.08, -.28, .38, .42, 0, -165)]],
  K: [line([L, B], [L, T]), line([.44, T], [L, -.08]), line([-.14, .16], [.48, B])],
  L: [line([L + .04, T], [L + .04, B], [.42, B])],
  M: [line([-.56, B], [-.56, T], [0, -.12], [.56, T], [.56, B])],
  N: [line([L, B], [L, T], [R, B], [R, T])],
  O: [arc(0, 0, .56, T, 0, 360, 36)],
  P: [line([L, B], [L, T]), [[L, T], ...arc(.06, .32, .4, .38, 90, -90), [L, -.06]]],
  Q: [arc(0, .02, .56, .68, 0, 360, 36), line([.14, -.32], [.56, -.76])],
  R: [line([L, B], [L, T]), [[L, T], ...arc(.06, .34, .38, .36, 90, -90), [L, -.02]], line([.04, -.02], [.46, B])],
  S: [[...arc(0, .35, .43, .35, 32, 270, 20), ...arc(0, -.35, .46, .35, 90, -148, 20).slice(1)]],
  T: [line([-.54, T], [.54, T]), line([0, T], [0, B])],
  U: [[[L, T], [L, -.26], ...arc(0, -.26, .44, .44, 180, 360), [R, T]]],
  V: [line([-.52, T], [0, B], [.52, T])],
  W: [line([-.64, T], [-.34, B], [0, .3], [.34, B], [.64, T])],
  X: [line([-.48, T], [.48, B]), line([.48, T], [-.48, B])],
  Y: [line([-.5, T], [0, 0], [.5, T]), line([0, 0], [0, B])],
  Z: [line([-.46, T], [.46, T], [-.46, B], [.46, B])],
};

const RADIUS = .165, SIDES = 10;

function build(strokes) {
  const pos = [], nor = [], idx = [];
  const ball = new SphereGeometry(RADIUS, 12, 8);
  const addBall = ([x, y]) => {
    const o = pos.length / 3, p = ball.attributes.position, n = ball.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    for (const i of ball.index.array) idx.push(o + i);
  };
  const tube = pts => {
    const o = pos.length / 3;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
      for (let s = 0; s <= SIDES; s++) {
        const t = s / SIDES * Math.PI * 2, c = Math.cos(t), z = Math.sin(t);
        pos.push(p[0] + nx * c * RADIUS, p[1] + ny * c * RADIUS, z * RADIUS);
        nor.push(nx * c, ny * c, z);
      }
      if (i) for (let s = 0; s < SIDES; s++) {
        const q = o + i * (SIDES + 1) + s, r = q - SIDES - 1;
        idx.push(r, r + 1, q, q, r + 1, q + 1);
      }
    });
  };
  for (const pts of strokes) {
    // Split at sharp corners so straight legs keep their full thickness.
    let run = [pts[0]];
    addBall(pts[0]);
    for (let i = 1; i < pts.length; i++) {
      run.push(pts[i]);
      const n = pts[i + 1];
      if (!n) break;
      const a = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]);
      const b = Math.atan2(n[1] - pts[i][1], n[0] - pts[i][0]);
      if (Math.cos(a - b) < .85) { tube(run); addBall(pts[i]); run = [pts[i]]; }
    }
    tube(run);
    addBall(pts[pts.length - 1]);
  }
  ball.dispose();
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export const letterGeometry = ch => build(SHAPES[ch]);
