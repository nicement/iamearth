import { Vector3, type Quaternion } from 'three';
import { dragLook, arrowAngle } from './sensors.ts';
import { dirOf } from './catch.ts';
import { moonPhaseName, type Sky, type BodyId } from './sky.ts';
import data from './sky-data.json';
import { saved, save } from './store.ts';

export const FOV_DEFAULT = 70, FOV_MIN = 10, FOV_MAX = 100;
const clamp = (x: number) => Math.max(FOV_MIN, Math.min(FOV_MAX, x));

/** 핀치·휠 줌, 드래그 둘러보기, 두 번 탭. 현재 세로 시야각을 돌려주는 함수를 낸다 */
export function bindGestures(el: HTMLElement, onTap: (x: number, y: number) => void): () => number {
  let fov = FOV_DEFAULT, pinch0 = 0, fov0 = fov, lastTap = 0, moved = 0;
  const pts = new Map<number, PointerEvent>();
  const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); };

  el.addEventListener('pointerdown', e => {
    el.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, e);
    moved = 0;
    if (pts.size === 2) { pinch0 = dist(); fov0 = fov; }
  });
  el.addEventListener('pointermove', e => {
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    pts.set(e.pointerId, e);
    if (pts.size === 2) fov = clamp((fov0 * pinch0) / dist());
    else if (pts.size === 1) {
      const dx = e.clientX - prev.clientX, dy = e.clientY - prev.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      dragLook(dx, dy, fov / innerHeight);
    }
  });
  const up = (e: PointerEvent) => {
    if (pts.delete(e.pointerId) && pts.size === 0 && moved < 10) {
      if (e.timeStamp - lastTap < 300) fov = FOV_DEFAULT; // 두 번 탭
      else onTap(e.clientX, e.clientY);
      lastTap = e.timeStamp;
    }
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', e => { e.preventDefault(); fov = clamp(fov * Math.exp(e.deltaY * 0.001)); }, { passive: false });
  addEventListener('gesturestart', e => e.preventDefault()); // iOS 페이지 확대 막기
  return () => fov;
}

// ── 찾기 안내: 조준 원, 화살표, 천체 카드, 해·달 버튼 ──


const DEG = Math.PI / 180, CARD_MS = 3000;
const $ = (id: string) => document.getElementById(id)!;

// [이름, 한 줄 설명]
const INFO: Record<string, [string, string]> = {
  sun: ['해', ''], moon: ['달', ''],
  mercury: ['수성', '해에서 가장 가까운 행성이에요.'],
  venus: ['금성', '가장 밝게 빛나는 행성이에요.'],
  mars: ['화성', '붉은 흙으로 덮인 행성이에요.'],
  jupiter: ['목성', '가장 큰 행성이에요.'],
  saturn: ['토성', '멋진 고리를 가진 행성이에요.'],
};
const CONS_INFO: Record<string, string> = {
  ari: '황금 털을 가진 양이에요.', tau: '붉은 눈을 가진 황소예요.', gem: '사이좋은 쌍둥이 형제예요.',
  cnc: '옆으로 걷는 게예요.', leo: '용감한 사자예요.', vir: '이삭을 든 여신이에요.',
  lib: '무게를 재는 저울이에요.', sco: '꼬리에 독침이 있는 전갈이에요.', sgr: '활을 쏘는 궁수예요.',
  cap: '물고기 꼬리를 가진 염소예요.', aqr: '물을 붓는 물병이에요.', psc: '끈으로 묶인 물고기 두 마리예요.',
  uma: '꼬리에 북두칠성이 있어요.', umi: '꼬리 끝이 북극성이에요.', cas: 'W 모양으로 빛나요.',
  ori: '별 세 개가 나란한 사냥꾼이에요.', cyg: '날개를 편 백조예요.', lyr: '아름다운 소리를 내는 악기예요.',
  aql: '하늘을 나는 독수리예요.', cma: '가장 밝은 별 시리우스가 있어요.',
};
for (const c of data.constellations) INFO[c.id] = [c.name, CONS_INFO[c.id]];
export const nameOf = (id: string) => INFO[id][0];

/** 받침이 있으면 '을', 없으면 '를' */
const eul = (word: string) => ((word.charCodeAt(word.length - 1) - 0xac00) % 28 ? '을' : '를');

export function createHud(onTarget: (id: string | null) => void) {
  const hud = $('hud'), reticle = $('reticle'), arrow = $('arrow'), card = $('card');
  const buttons: [BodyId, HTMLElement][] = [['sun', $('find-sun')], ['moon', $('find-moon')]];
  const v = new Vector3();
  let qInv: Quaternion | null = null;
  let target: string | null = null, cardTimer = 0;

  function setTarget(id: string | null) {
    target = id;
    for (const [b, el] of buttons) el.setAttribute('aria-pressed', String(b === id));
    onTarget(id);
  }
  for (const [id, el] of buttons) el.addEventListener('click', () => { sfx('tap'); setTarget(target === id ? null : id); });
  reticle.addEventListener('animationend', () => reticle.classList.remove('caught'));

  return {
    show() { hud.hidden = false; },
    setTarget,
    /** 프레임마다: 머무름 진행(0~1)과 목표 화살표를 갱신한다 */
    update(sky: Sky, q: Quaternion, fov: number, progress: number) {
      reticle.style.setProperty('--p', String(progress));
      if (!target) { arrow.hidden = true; return; }
      const d = dirOf(target, sky);
      qInv = (qInv ?? q.clone()).copy(q).invert();
      v.set(d[0], d[1], d[2]).applyQuaternion(qInv);
      const t = Math.tan((fov / 2) * DEG), w = innerWidth, h = innerHeight;
      const onScreen = v.z < 0 && Math.abs(v.x / -v.z / (t * w / h)) < 0.9 && Math.abs(v.y / -v.z / t) < 0.9;
      arrow.hidden = onScreen;
      if (onScreen) return;
      // 화면 중심에서 목표 방향으로, 가장자리 40px 안쪽 사각형에 닿는 곳
      const a = arrowAngle(d, q), c = Math.cos(a), s = Math.sin(a);
      const k = Math.min((w / 2 - 40) / Math.abs(c || 1e-9), (h / 2 - 40) / Math.abs(s || 1e-9));
      const size = 96 - (Math.acos(Math.max(-1, Math.min(1, -v.z))) / Math.PI) * 40; // 가까울수록 크다
      arrow.style.fontSize = `${size}px`;
      arrow.style.transform = `translate(${w / 2 + k * c}px, ${h / 2 - k * s}px) translate(-50%, -50%) rotate(${-a}rad)`;
    },
    /** 잡았을 때: 효과와 카드 */
    caught(id: string, sky: Sky) {
      const [name, desc] = INFO[id];
      const line =
        id === 'moon' ? `오늘은 ${moonPhaseName(sky.moonPhaseDeg)}이에요.`
        : id === 'sun' ? (sky.dirs.sun[1] < 0 ? '지금은 지구 반대편을 비추고 있어요.' : '진짜 해는 눈으로 보면 안 돼요!')
        : desc;
      card.children[0].textContent = `${name}${eul(name)} 찾았어요!`;
      card.children[1].textContent = line;
      card.hidden = false;
      clearTimeout(cardTimer);
      cardTimer = window.setTimeout(() => { card.hidden = true; }, CARD_MS);
      reticle.classList.remove('caught');
      void reticle.offsetWidth; // 애니메이션 다시 시작
      reticle.classList.add('caught');
      sfx('catch');
      // 음성 안내. 새 말이 오면 앞의 말을 끊는다
      if (saved.sound && 'speechSynthesis' in window) {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(`${card.children[0].textContent} ${line}`);
        u.lang = 'ko-KR';
        speechSynthesis.speak(u);
      }
      if (id === target) setTarget(null);
    },
  };
}

// ── 소리 ──

let audio: AudioContext | null = null;
/** 사용자 탭 안에서 불러야 아이폰이 소리를 허락한다 */
export function unlockAudio() {
  try { audio ??= new AudioContext(); void audio.resume(); } catch { /* 소리 없이 간다 */ }
}

// ponytail: 합성음. 소리 디자인이 필요해지면 녹음 파일로 바꾼다
/** 'catch' 올라가는 두 음, 'tap' 짧은 한 음 */
export function sfx(kind: 'catch' | 'tap') {
  if (!audio || !saved.sound) return;
  const notes = kind === 'catch' ? [[660, 0], [990, 0.12]] : [[520, 0]];
  for (const [freq, at] of notes) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (kind === 'catch' ? 0.35 : 0.1));
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + 0.4);
  }
}

// ── 화면 위쪽 안내 한 줄 ──

let hintText = '';
export function hint(text: string) {
  if (text === hintText) return;
  hintText = text;
  const el = $('hint');
  el.textContent = text;
  el.hidden = !text;
}

// ── 보호자 메뉴 ──

const HOLD_MS = 2000;

/** 오른쪽 위 ☰ 메뉴와 그 안의 보호자 설정. 보호자 설정은 2초 길게 눌러야 열린다. 보정 모드를 켜고 끌 때 onCalibrate를 부른다 */
export function bindGuardian(onCalibrate: (on: boolean) => void) {
  const open = $('guardian-open'), dialog = $('guardian') as HTMLDialogElement, done = $('calib-done');
  const menu = $('menu') as HTMLDialogElement;
  $('menu-open').addEventListener('click', () => { sfx('tap'); menu.showModal(); });
  $('menu-book').addEventListener('click', () => { menu.close(); $('book-open').click(); });
  const share = $('share'), shareLabel = share.textContent;
  share.addEventListener('click', async () => {
    const url = 'https://iamearth.web.app/';
    // 폰은 공유 창(카카오톡·문자 등)을 띄우고, 없으면 주소를 복사한다
    if (navigator.share) return void navigator.share({ title: '나는 지구', text: '달은 지금 어디 있을까?', url }).catch(() => {}); // 취소는 오류가 아니다
    share.textContent = await navigator.clipboard.writeText(url).then(() => '주소를 복사했어요', () => url);
    setTimeout(() => { share.textContent = shareLabel; }, 2500);
  });
  const sound = $('sound') as HTMLInputElement;
  let timer = 0;
  const cancel = () => { clearTimeout(timer); open.classList.remove('holding'); };
  open.addEventListener('pointerdown', () => {
    open.classList.add('holding');
    timer = window.setTimeout(() => { cancel(); menu.close(); sound.checked = saved.sound; dialog.showModal(); }, HOLD_MS);
  });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) open.addEventListener(type, cancel);
  open.addEventListener('contextmenu', e => e.preventDefault());

  sound.addEventListener('change', () => { saved.sound = sound.checked; save(); });
  $('calib-reset').addEventListener('click', () => { saved.yawDeg = 0; saved.pitchDeg = 0; save(); dialog.close(); });
  $('clear').addEventListener('click', () => {
    if (!confirm('모은 도감과 달 일기를 모두 지울까요?')) return;
    saved.caught = []; saved.diary = {}; save(); dialog.close();
    document.dispatchEvent(new Event('saved-cleared'));
  });
  $('calib-start').addEventListener('click', () => { dialog.close(); done.hidden = false; onCalibrate(true); });
  done.addEventListener('click', () => { done.hidden = true; save(); onCalibrate(false); });
}

// ── 이용약관·개인정보처리방침: 페이지를 떠나지 않고 창으로 보여 준다 ──

/** 떠났다 돌아오면 시작 화면부터 다시라서, 같은 문서를 받아 와 창 안에 넣는다. 실패하면 그냥 이동한다 */
export function bindLegal() {
  const dialog = $('legal') as HTMLDialogElement, body = $('legal-body');
  document.addEventListener('click', async e => {
    const a = (e.target as Element).closest?.('a[href="/terms.html"], a[href="/privacy.html"]') as HTMLAnchorElement | null;
    if (!a) return;
    e.preventDefault();
    try {
      const res = await fetch(a.href);
      if (!res.ok) throw new Error(String(res.status));
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      doc.querySelector('.back')?.remove();
      body.replaceChildren(...doc.body.children);
      ($('menu') as HTMLDialogElement).close();
      dialog.showModal();
      dialog.scrollTop = 0;
    } catch { location.href = a.href; }
  });
}
