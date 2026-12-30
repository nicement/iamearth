import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { Body, Observer, MakeTime, Equator, Horizon, Illumination, SearchMoonPhase, SearchHourAngle } from 'astronomy-engine';
import { computeSky, horToScene, moonPhaseName, BODIES, type Vec3 } from './sky.ts';
import { deviceQuat, cameraQuat, yawFromCompass, moonQuat, arrowAngle } from './sensors.ts';

const SEOUL = { lat: 37.5665, lon: 126.978 };
const DEG = Math.PI / 180;
const angle = (a: Vec3, b: Vec3) => Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) / DEG;
const AE = { sun: Body.Sun, moon: Body.Moon, mercury: Body.Mercury, venus: Body.Venus, mars: Body.Mars, jupiter: Body.Jupiter, saturn: Body.Saturn };
const altAz = (v: Vec3) => ({ alt: Math.asin(v[1]) / DEG, az: ((Math.atan2(v[0], -v[2]) / DEG) + 360) % 360 });
const fwd = (q: Quaternion) => new Vector3(0, 0, -1).applyQuaternion(q).toArray().map(x => +x.toFixed(6) + 0);
const up = (q: Quaternion) => new Vector3(0, 1, 0).applyQuaternion(q).toArray().map(x => +x.toFixed(6) + 0);

test('행렬 경로와 Horizon() 경로가 같은 방향을 낸다', () => {
  let worst = 0;
  for (let i = 0; i < 200; i++) {
    const date = new Date(Date.UTC(2026, 0, 1) + i * 37.7 * 3600e3);
    const sky = computeSky(date, SEOUL.lat, SEOUL.lon);
    const time = MakeTime(date), obs = new Observer(SEOUL.lat, SEOUL.lon, 0);
    for (const id of BODIES) {
      const eq = Equator(AE[id], time, obs, true, true);
      const h = Horizon(time, obs, eq.ra, eq.dec);
      worst = Math.max(worst, angle(sky.dirs[id], horToScene(h.azimuth, h.altitude)));
    }
  }
  console.log('  최대 차이(도):', worst.toExponential(2));
  assert.ok(worst < 0.01);
});

test('하지 남중 때 서울의 해 고도는 90 - 위도 + 23.44', () => {
  const obs = new Observer(SEOUL.lat, SEOUL.lon, 0);
  const transit = SearchHourAngle(Body.Sun, obs, 0, MakeTime(new Date('2026-06-21T00:00:00+09:00')));
  const { alt, az } = altAz(computeSky(transit.time.date, SEOUL.lat, SEOUL.lon).dirs.sun);
  console.log('  남중:', transit.time.date.toISOString(), '고도', alt.toFixed(3), '방위', az.toFixed(3));
  assert.ok(Math.abs(alt - (90 - SEOUL.lat + 23.44)) < 0.05);
  assert.ok(Math.abs(az - 180) < 0.05);
});

test('북극성은 북쪽, 고도는 위도와 1도 안', () => {
  const sky = computeSky(new Date('2026-10-14T12:00:00Z'), SEOUL.lat, SEOUL.lon);
  const ra = 37.9546 * DEG, dec = 89.2641 * DEG; // J2000
  const e = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)], m = sky.eqjToScene;
  const v: Vec3 = [0, 1, 2].map(r => m[r] * e[0] + m[3 + r] * e[1] + m[6 + r] * e[2]) as Vec3;
  const { alt, az } = altAz(v);
  console.log('  북극성 고도', alt.toFixed(3), '방위', az.toFixed(3));
  assert.ok(Math.abs(alt - SEOUL.lat) < 1);
  assert.ok(Math.min(az, 360 - az) < 1.5);
});

test('알려진 보름·삭 시각과 위상 이름', () => {
  const full = SearchMoonPhase(180, MakeTime(new Date('2026-03-01T00:00:00Z')), 10)!;
  const neu = SearchMoonPhase(0, MakeTime(new Date('2026-08-10T00:00:00Z')), 10)!;
  const fq = SearchMoonPhase(90, MakeTime(new Date('2026-10-14T00:00:00Z')), 30)!;
  console.log('  보름', full.date.toISOString(), '삭', neu.date.toISOString(), '다음 상현', fq.date.toISOString());
  assert.ok(Math.abs(full.date.getTime() - Date.parse('2026-03-03T11:38:00Z')) < 3 * 60e3);
  assert.ok(Math.abs(neu.date.getTime() - Date.parse('2026-08-12T17:37:00Z')) < 3 * 60e3);
  assert.equal(moonPhaseName(computeSky(full.date, SEOUL.lat, SEOUL.lon).moonPhaseDeg), '보름달');
  assert.equal(moonPhaseName(computeSky(neu.date, SEOUL.lat, SEOUL.lon).moonPhaseDeg), '삭');
  assert.equal(moonPhaseName(computeSky(fq.date, SEOUL.lat, SEOUL.lon).moonPhaseDeg), '상현달');
  assert.deepEqual([5, 45, 90, 135, 180, 225, 270, 315, 355].map(moonPhaseName),
    ['삭', '초승달', '상현달', '차가는 달', '보름달', '기우는 달', '하현달', '그믐달', '삭']);
});

test('해 방향 평행광으로 그린 달의 밝은 면 비율이 실제와 같다', () => {
  let worstParallel = 0, worstPoint = 0;
  for (let i = 0; i < 400; i++) {
    const date = new Date(Date.UTC(2026, 0, 1) + i * 22.3 * 3600e3);
    const sky = computeSky(date, SEOUL.lat, SEOUL.lon);
    const truth = Illumination(Body.Moon, MakeTime(date)).phase_fraction;
    const s = sky.dirs.sun, m = sky.dirs.moon;
    // 평행광: 달에서 본 해 방향 = s, 관찰자 방향 = -m
    const kParallel = (1 + (-(s[0] * m[0] + s[1] * m[1] + s[2] * m[2]))) / 2;
    // 잘못된 방식: 해와 달을 같은 반지름 구에 놓고 그 사이 벡터로 비춤
    const d = [s[0] - m[0], s[1] - m[1], s[2] - m[2]], dn = Math.hypot(d[0], d[1], d[2]);
    const kPoint = (1 + (-(d[0] * m[0] + d[1] * m[1] + d[2] * m[2]) / dn)) / 2;
    worstParallel = Math.max(worstParallel, Math.abs(kParallel - truth));
    worstPoint = Math.max(worstPoint, Math.abs(kPoint - truth));
  }
  console.log('  평행광 최대 오차:', worstParallel.toFixed(4), '/ 장면 위치 기준 조명 최대 오차:', worstPoint.toFixed(4));
  assert.ok(worstParallel < 0.01);
  assert.ok(worstPoint > 0.2);
});

test('기기 자세 → 카메라 방향', () => {
  assert.deepEqual(fwd(deviceQuat(0, 90, 0)), [0, 0, -1]);   // 세워서 북쪽
  assert.deepEqual(up(deviceQuat(0, 90, 0)), [0, 1, 0]);
  assert.deepEqual(fwd(deviceQuat(270, 90, 0)), [1, 0, 0]);  // 방위 90° = 동쪽
  assert.deepEqual(fwd(deviceQuat(90, 90, 0)), [-1, 0, 0]);  // 서쪽
  assert.deepEqual(fwd(deviceQuat(0, 180, 0)), [0, 1, 0]);   // 머리 위로 뒤집어 들면 천정
  assert.deepEqual(fwd(deviceQuat(0, 0, 0)), [0, -1, 0]);    // 바닥에 놓으면 발밑
  assert.deepEqual(fwd(deviceQuat(0, 135, 0)).map(x => +x.toFixed(3)), [0, 0.707, -0.707]); // 북쪽 고도 45°
});

test('편각·보정 yaw와 화면 회전', () => {
  const q = deviceQuat(0, 90, 0);
  // 자북을 향한 폰. 한국 편각 -8.5°(서편) → 진방위 351.5°. yaw = -편각
  const { az } = altAz(new Vector3(0, 0, -1).applyQuaternion(cameraQuat(q, 8.5 * DEG, 0)).toArray() as Vec3);
  assert.ok(Math.abs(az - 351.5) < 1e-6);
  // 폰을 반시계로 90° 돌려 가로로 들어도(화면 회전각 90) 보이는 방향·위쪽은 같다
  const qLand = q.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 90 * DEG));
  assert.deepEqual(fwd(cameraQuat(qLand, 0, 90)), [0, 0, -1]);
  assert.deepEqual(up(cameraQuat(qLand, 0, 90)), [0, 1, 0]);
});

test('iOS: 나침반으로 상대 yaw 복원', () => {
  let n = 0;
  for (let i = 0; i < 2000; i++) {
    const r = (k: number) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
    const alphaAbs = r(1) * 360, beta = r(2) * 180 - 20, gamma = r(3) * 60 - 30, psi0 = r(4) * 360;
    const qAbs = deviceQuat(alphaAbs, beta, gamma);
    const top = new Vector3(0, 1, 0).applyQuaternion(qAbs);
    const heading = Math.atan2(top.x, -top.z) / DEG;            // 폰 위쪽 축의 방위 = 나침반 값(가정)
    const qRel = deviceQuat(alphaAbs - psi0, beta, gamma);       // iOS가 주는 상대 자세
    const yaw = yawFromCompass(qRel, heading);
    if (yaw === null) continue;
    n++;
    const back = cameraQuat(qRel, yaw, 0);
    assert.ok(back.angleTo(qAbs) < 1e-6);
  }
  console.log('  게이트 통과 표본:', n, '/ 2000');
  assert.ok(n > 100);
});

test('달 메시 방향과 화살표', () => {
  const m: Vec3 = horToScene(120, 40), north: Vec3 = [0.1, 0.9, -0.42];
  const q = moonQuat(m, north);
  const x = new Vector3(1, 0, 0).applyQuaternion(q), y = new Vector3(0, 1, 0).applyQuaternion(q);
  assert.ok(x.distanceTo(new Vector3(...m).negate()) < 1e-9);       // +X가 관찰자 쪽
  assert.ok(Math.abs(y.dot(x)) < 1e-9 && y.dot(new Vector3(...north)) > 0);
  const cam = deviceQuat(0, 90, 0); // 북쪽을 봄
  assert.ok(Math.abs(arrowAngle([1, 0, 0], cam) - 0) < 1e-9);              // 동쪽 목표 → 오른쪽
  assert.ok(Math.abs(arrowAngle([0, 1, 0], cam) - Math.PI / 2) < 1e-9);    // 천정 → 위
  assert.ok(Math.abs(Math.abs(arrowAngle([-1, 0, 0], cam)) - Math.PI) < 1e-9); // 서쪽 → 왼쪽
  assert.ok(Math.abs(arrowAngle([0, -1, 0], cam) + Math.PI / 2) < 1e-9);   // 발밑 → 아래
});
