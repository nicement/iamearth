// 기기에 남기는 값 전부. 위치·시각(시·분)·이름은 저장하지 않는다
const KEY = 'iamearth:v1';

export interface Saved {
  yawDeg: number;                // 보호자 방위 보정 (좌우)
  pitchDeg: number;              // 보호자 높이 보정 (위아래)
  sound: boolean;
  caught: string[];              // 도감: 'sun', 'moon', 'mars', 'ori', …
  diary: Record<string, number>; // 달 일기: '2026-10-14' → 위상각
}

export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function load(): Saved {
  const base: Saved = { yawDeg: 0, pitchDeg: 0, sound: true, caught: [], diary: {} };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (Number.isFinite(raw.yawDeg)) base.yawDeg = raw.yawDeg;
    if (Number.isFinite(raw.pitchDeg)) base.pitchDeg = raw.pitchDeg;
    if (typeof raw.sound === 'boolean') base.sound = raw.sound;
    if (Array.isArray(raw.caught)) base.caught = raw.caught.filter((x: unknown) => typeof x === 'string');
    // 달 일기는 최근 12개월만 남긴다
    const cut = new Date();
    cut.setFullYear(cut.getFullYear() - 1);
    const cutKey = dayKey(cut);
    for (const [k, v] of Object.entries(raw.diary ?? {})) if (k >= cutKey && Number.isFinite(v)) base.diary[k] = v as number;
  } catch { /* 저장이 막혔거나 값이 깨졌다. 기본값으로 간다 */ }
  return base;
}

export const saved = load();
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* 저장 불가 환경 */ }
}
