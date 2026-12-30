import { Vector3, type Quaternion } from 'three';
import { BODIES, type Sky, type BodyId, type Vec3 } from './sky.ts';
import { drawRadius } from './scene.ts';
import data from './sky-data.json';

const DEG = Math.PI / 180;
const RETICLE_FRAC = 0.07; // 가운데 원의 반지름 ÷ 화면 높이. style.css의 #reticle과 맞춘다
const DWELL_MS = 1000;

// 별자리 선 꼭짓점, J2000 단위벡터
const CONS = data.constellations.map(c => {
  const v = c.lines.flatMap(pl => {
    const out: number[] = [];
    for (let i = 0; i < pl.length; i += 2) {
      const ra = pl[i] * DEG, dec = pl[i + 1] * DEG;
      out.push(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec));
    }
    return out;
  });
  const mid = [0, 0, 0]; // 꼭짓점 평균 방향
  for (let i = 0; i < v.length; i++) mid[i % 3] += v[i];
  const n = Math.hypot(mid[0], mid[1], mid[2]);
  return { id: c.id, v, mid: mid.map(x => x / n) };
});

const toScene = (m: number[], x: number, y: number, z: number): Vec3 =>
  [m[0] * x + m[3] * y + m[6] * z, m[1] * x + m[4] * y + m[7] * z, m[2] * x + m[5] * y + m[8] * z];

/** 천체나 별자리(가운데)의 방향, 장면 단위벡터 */
export function dirOf(id: string, sky: Sky): Vec3 {
  if (id in sky.dirs) return sky.dirs[id as BodyId];
  const c = CONS.find(c => c.id === id)!;
  return toScene(sky.eqjToScene, c.mid[0], c.mid[1], c.mid[2]);
}

const fwd = new Vector3();

/** 가운데 원 안에 있는 천체나 별자리의 id. 천체가 먼저다 */
export function nearest(sky: Sky, q: Quaternion, fov: number): string | null {
  fwd.set(0, 0, -1).applyQuaternion(q);
  const reticle = Math.atan(2 * RETICLE_FRAC * Math.tan((fov / 2) * DEG));
  let best: string | null = null, bestAng = Infinity;
  for (const id of BODIES) {
    const d = sky.dirs[id];
    const ang = Math.acos(Math.min(1, fwd.x * d[0] + fwd.y * d[1] + fwd.z * d[2]));
    if (ang <= Math.max(drawRadius(id, fov), reticle) && ang < bestAng) { best = id; bestAng = ang; }
  }
  if (best) return best;
  // 정면을 J2000 좌표로 돌려(전치 행렬) 꼭짓점과 견준다
  const m = sky.eqjToScene;
  const ex = m[0] * fwd.x + m[1] * fwd.y + m[2] * fwd.z;
  const ey = m[3] * fwd.x + m[4] * fwd.y + m[5] * fwd.z;
  const ez = m[6] * fwd.x + m[7] * fwd.y + m[8] * fwd.z;
  let bestDot = Math.cos(reticle);
  for (const c of CONS)
    for (let i = 0; i < c.v.length; i += 3) {
      const dot = ex * c.v[i] + ey * c.v[i + 1] + ez * c.v[i + 2];
      if (dot > bestDot) { bestDot = dot; best = c.id; }
    }
  return best;
}

let dwellId: string | null = null, dwellMs = 0, fired = false;

/**
 * 같은 것이 가운데에 1초 머물면 잡힌다. 목표가 있으면 목표만 잡힌다.
 * 한 번 잡은 것은 원을 벗어났다 돌아와야 다시 잡힌다.
 */
export function dwell(id: string | null, dtMs: number, target: string | null): { progress: number; caught: string | null } {
  const cur = id !== null && (target === null || id === target) ? id : null;
  if (cur !== dwellId) { dwellId = cur; dwellMs = 0; fired = false; }
  else if (cur && !fired) {
    dwellMs += dtMs;
    if (dwellMs >= DWELL_MS) { fired = true; return { progress: 0, caught: cur }; }
  }
  return { progress: cur && !fired ? dwellMs / DWELL_MS : 0, caught: null };
}

const cam = new Vector3();
let qInv: Quaternion | null = null;

/** 화면 좌표(px)에 있는 천체나 별자리. 탭 반응에 쓴다. 대상이 30개 안쪽이라 레이캐스트를 쓰지 않는다 */
export function pick(x: number, y: number, sky: Sky, q: Quaternion, fov: number): string | null {
  const focal = innerHeight / 2 / Math.tan((fov / 2) * DEG);
  qInv = (qInv ?? q.clone()).copy(q).invert();
  const px = (d: Vec3) => {
    cam.set(d[0], d[1], d[2]).applyQuaternion(qInv!);
    return cam.z < 0 ? Math.hypot(innerWidth / 2 + (cam.x / -cam.z) * focal - x, innerHeight / 2 - (cam.y / -cam.z) * focal - y) : Infinity;
  };
  let best: string | null = null, bestPx = Infinity;
  for (const id of BODIES) {
    const d = px(sky.dirs[id]);
    if (d <= Math.max(32, Math.tan(drawRadius(id, fov)) * focal) && d < bestPx) { best = id; bestPx = d; }
  }
  if (best) return best;
  bestPx = 32;
  for (const c of CONS)
    for (let i = 0; i < c.v.length; i += 3) {
      const d = px(toScene(sky.eqjToScene, c.v[i], c.v[i + 1], c.v[i + 2]));
      if (d < bestPx) { bestPx = d; best = c.id; }
    }
  return best;
}
