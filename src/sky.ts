import { Body, Observer, Vector, MakeTime, Equator, MoonPhase, Rotation_EQJ_HOR, RotateVector, RotationAxis } from 'astronomy-engine';

export type Vec3 = [number, number, number];
export const BODIES = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'] as const;
export type BodyId = (typeof BODIES)[number];
const AE: Record<BodyId, Body> = {
  sun: Body.Sun, moon: Body.Moon, mercury: Body.Mercury, venus: Body.Venus,
  mars: Body.Mars, jupiter: Body.Jupiter, saturn: Body.Saturn,
};
const DEG = Math.PI / 180;

/** 지평 좌표(방위: 북→동, 고도) → 장면 단위벡터 (X=동, Y=위, Z=남) */
export function horToScene(azDeg: number, altDeg: number): Vec3 {
  const az = azDeg * DEG, alt = altDeg * DEG;
  return [Math.cos(alt) * Math.sin(az), Math.sin(alt), -Math.cos(alt) * Math.cos(az)];
}

export interface Sky {
  dirs: Record<BodyId, Vec3>; // 관찰자 → 천체, 장면 단위벡터
  eqjToScene: number[];       // 3x3, 열 우선. J2000 적도 좌표 → 장면
  moonPhaseDeg: number;       // 0 삭, 90 상현, 180 보름, 270 하현
  moonNorth: Vec3;            // 달 자전축 북쪽, 장면
}

export function computeSky(date: Date, latDeg: number, lonDeg: number): Sky {
  const time = MakeTime(date);
  const obs = new Observer(latDeg, lonDeg, 0);
  const rot = Rotation_EQJ_HOR(time, obs); // HOR: x=북, y=서, z=천정
  const toScene = (v: Vector): Vec3 => {
    const h = RotateVector(rot, v), n = Math.hypot(h.x, h.y, h.z);
    return [-h.y / n, h.z / n, -h.x / n];
  };
  const dirs = {} as Record<BodyId, Vec3>;
  for (const id of BODIES) dirs[id] = toScene(Equator(AE[id], time, obs, false, true).vec);
  const col = (x: number, y: number, z: number) => toScene(new Vector(x, y, z, time));
  return {
    dirs,
    eqjToScene: [...col(1, 0, 0), ...col(0, 1, 0), ...col(0, 0, 1)],
    moonPhaseDeg: MoonPhase(time),
    moonNorth: toScene(RotationAxis(Body.Moon, time).north),
  };
}

const PRINCIPAL = 12; // 삭·상현·보름·하현으로 부르는 폭(±도)
export function moonPhaseName(deg: number): string {
  const d = ((deg % 360) + 360) % 360;
  const near = (c: number) => Math.abs(((d - c + 540) % 360) - 180) <= PRINCIPAL;
  if (near(0)) return '삭';
  if (near(90)) return '상현달';
  if (near(180)) return '보름달';
  if (near(270)) return '하현달';
  return d < 90 ? '초승달' : d < 180 ? '차가는 달' : d < 270 ? '기우는 달' : '그믐달';
}
