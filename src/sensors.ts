import { Euler, Quaternion, Vector3, Matrix4 } from 'three';
import { saved } from './store.ts';

const DEG = Math.PI / 180;
const Q_CAM = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2); // X축 -90°: 카메라가 폰 뒷면을 본다
const UP = new Vector3(0, 1, 0), FWD_Z = new Vector3(0, 0, 1);

/** W3C alpha/beta/gamma(도) → 기기 자세 쿼터니언 (장면 좌표, 기기 x=오른쪽 y=위쪽 z=화면 밖) */
export function deviceQuat(alpha: number, beta: number, gamma: number, out = new Quaternion()): Quaternion {
  return out.setFromEuler(new Euler(beta * DEG, alpha * DEG, -gamma * DEG, 'YXZ')).multiply(Q_CAM);
}

/** 기기 자세 + 방위 보정(yaw, 라디안, 위쪽 축 기준 반시계) + 화면 회전각(도) → 카메라 쿼터니언 */
export function cameraQuat(qDev: Quaternion, yawRad: number, screenAngleDeg: number, out = new Quaternion()): Quaternion {
  return out.setFromAxisAngle(UP, yawRad).multiply(qDev).multiply(new Quaternion().setFromAxisAngle(FWD_Z, -screenAngleDeg * DEG));
}

/**
 * iOS: 상대 자세(qDevRel)와 나침반 방위(진북 기준, 도)로 yaw 보정값을 구한다.
 * 화면이 위를 보고(평평~70° 세움) 좌우로 기울지 않은 자세에서만 값을 낸다. 그 밖은 null.
 */
export function yawFromCompass(qDevRel: Quaternion, headingTrueDeg: number, gate = true): number | null {
  const top = new Vector3(0, 1, 0).applyQuaternion(qDevRel);
  const out = new Vector3(0, 0, 1).applyQuaternion(qDevRel);
  const right = new Vector3(1, 0, 0).applyQuaternion(qDevRel);
  if (gate && (out.y < 0.34 || Math.abs(right.y) > 0.26)) return null;
  return Math.atan2(top.x, -top.z) - headingTrueDeg * DEG;
}

/** 달 메시 방향: 로컬 +X가 관찰자를, 로컬 +Y가 달 북극(시선에 수직 성분)을 향한다 */
export function moonQuat(moonDir: [number, number, number], north: [number, number, number], out = new Quaternion()): Quaternion {
  const x = new Vector3(...moonDir).negate();
  const n = new Vector3(...north);
  const y = n.addScaledVector(x, -n.dot(x)).normalize();
  const z = new Vector3().crossVectors(x, y);
  return out.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}

/** 목표가 화면 밖일 때 화살표 각도(라디안, 화면 오른쪽 0, 위쪽 +π/2). 카메라 좌표의 목표 방향을 쓴다 */
export function arrowAngle(targetDir: [number, number, number], qCam: Quaternion): number {
  const v = new Vector3(...targetDir).applyQuaternion(qCam.clone().invert());
  return Math.hypot(v.x, v.y) < 1e-6 ? 0 : Math.atan2(v.y, v.x);
}

// ── 입력: 센서와 드래그. 아래부터는 브라우저에서만 불린다 ──

// ponytail: 한국 고정 편각. 해외를 지원하면 위치로 WMM을 계산한다
const DECLINATION_DEG = -8.5;
const MAX_PITCH_TRIM_DEG = 20; // 높이 보정 한도. 센서가 아니라 폰을 드는 버릇을 맞추는 값이라 크지 않다
const SMOOTH_MS = 80, IOS_YAW_GAIN = 0.02, IOS_MAX_ACCURACY_DEG = 25;

const RIGHT = new Vector3(1, 0, 0), qTrim = new Quaternion();
const qDev = new Quaternion(), qTarget = new Quaternion(), qSmooth = new Quaternion(), euler = new Euler();
let hasData = false, isIOS = false, iosYaw = 0, iosFixed = false, first = true;
let lookAz = 180, lookAlt = 30;
let calibrating = false, poorSince = 0;
/** ?debug 표시용 원시 값 */
export const raw = { alpha: 0, beta: 0, gamma: 0, heading: NaN, accuracy: NaN, yawDeg: 0 };

const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));

function onOrientation(e: DeviceOrientationEvent) {
  const heading: number | undefined = (e as any).webkitCompassHeading;
  // 절대 방위가 없는 일반 deviceorientation(Android·데스크톱)은 쓰지 않는다
  if (e.type === 'deviceorientation' && heading === undefined) return;
  if (e.alpha === null || e.beta === null || e.gamma === null) return;
  deviceQuat(e.alpha, e.beta, e.gamma, qDev);
  hasData = true;
  Object.assign(raw, { alpha: e.alpha, beta: e.beta, gamma: e.gamma });
  if (heading === undefined) return;
  isIOS = true;
  const acc: number = (e as any).webkitCompassAccuracy;
  Object.assign(raw, { heading, accuracy: acc });
  if (!(acc >= 0 && acc <= IOS_MAX_ACCURACY_DEG)) { poorSince ||= performance.now(); return; }
  poorSince = 0;
  const y = yawFromCompass(qDev, heading + DECLINATION_DEG);
  if (y !== null) { iosYaw = iosFixed ? iosYaw + wrap(y - iosYaw) * IOS_YAW_GAIN : y; iosFixed = true; }
  else if (!iosFixed) iosYaw = yawFromCompass(qDev, heading + DECLINATION_DEG, false)!;
}

/** 권한을 받은 뒤 한 번 부른다. 값이 오지 않으면 드래그 모드로 남는다 */
export function startSensors() {
  addEventListener('deviceorientationabsolute', onOrientation as EventListener);
  addEventListener('deviceorientation', onOrientation);
}

export const sensorMode = () => (hasData ? 'sensor' : 'drag');
export function setCalibrating(on: boolean) { calibrating = on; }
/** 아이폰 나침반 정확도가 3초 넘게 나쁘다 */
export const compassPoor = () => poorSince > 0 && performance.now() - poorSince > 3000;

/** 드래그 모드에서 손가락 이동(px)을 시선에 반영한다. 하늘이 손가락을 따라온다 */
export function dragLook(dx: number, dy: number, degPerPx: number) {
  if (hasData) {
    // 보정 모드에서만: 끌면 하늘이 손가락을 따라온다. 좌우는 방위, 위아래는 높이
    if (calibrating) {
      saved.yawDeg -= dx * degPerPx;
      saved.pitchDeg = Math.max(-MAX_PITCH_TRIM_DEG, Math.min(MAX_PITCH_TRIM_DEG, saved.pitchDeg + dy * degPerPx));
    }
    return;
  }
  lookAz = (lookAz - dx * degPerPx + 360) % 360;
  lookAlt = Math.max(-89, Math.min(89, lookAlt + dy * degPerPx));
}

/** 프레임마다 부른다. 보간까지 끝난 카메라 쿼터니언을 돌려준다 */
export function cameraNow(dtMs: number, fov: number): Quaternion {
  if (hasData) {
    const yaw = isIOS ? iosYaw - saved.yawDeg * DEG : -(DECLINATION_DEG + saved.yawDeg) * DEG;
    raw.yawDeg = yaw / DEG;
    cameraQuat(qDev, yaw, screen.orientation?.angle ?? 0, qTarget).multiply(qTrim.setFromAxisAngle(RIGHT, saved.pitchDeg * DEG)); // 화면 오른쪽 축으로 든다
  } else {
    qTarget.setFromEuler(euler.set(lookAlt * DEG, -lookAz * DEG, 0, 'YXZ'));
  }
  if (first) { qSmooth.copy(qTarget); first = false; return qSmooth; }
  const tau = SMOOTH_MS * Math.min(3, Math.max(1, 70 / fov));
  return qSmooth.slerp(qTarget, 1 - Math.exp(-dtMs / tau));
}
