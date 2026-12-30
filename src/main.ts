import './style.css';
import { computeSky, moonPhaseName, type Sky } from './sky.ts';
import { startSensors, cameraNow, sensorMode, raw, setCalibrating, compassPoor } from './sensors.ts';
import { createScene, type SceneApi } from './scene.ts';
import { bindGestures, createHud, bindGuardian, bindLegal, unlockAudio, hint, sfx } from './ui.ts';
import { initCollection } from './collection.ts';
import { saved } from './store.ts';
import type { Quaternion } from 'three';
import { nearest, dwell, pick } from './catch.ts';

// 저장 공간은 주소마다 따로다. firebaseapp.com으로 열면 web.app으로 보낸다
if (location.hostname.endsWith('.firebaseapp.com'))
  location.replace(`https://${location.hostname.replace('.firebaseapp.com', '.web.app')}${location.pathname}${location.search}`);

const SKY_UPDATE_MS = 250;
const SEOUL = { lat: 37.5665, lon: 126.978 };
const DEG = Math.PI / 180;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ?t=2026-03-03T11:38:00Z (UTC), ?lat=&lon=, ?debug
const params = new URLSearchParams(location.search);
const offset = (Date.parse(params.get('t') ?? '') || Date.now()) - Date.now();
const clock = () => Date.now() + offset;
const fixedPlace = params.has('lat') && params.has('lon');
const obs = fixedPlace ? { lat: +params.get('lat')!, lon: +params.get('lon')! } : { ...SEOUL };

const canvas = $<HTMLCanvasElement>('sky'), debugEl = $('debug');
let scene: SceneApi;
try {
  scene = createScene(canvas, $('labels'));
} catch {
  $('start').hidden = true;
  $('nogl').hidden = false;
  throw new Error('WebGL을 쓸 수 없다');
}
let sky: Sky, lastQ: Quaternion | null = null;
const fovNow = bindGestures(canvas, (x, y) => {
  // 탭한 천체가 반응한다. 잡기와는 별개다
  const id = started && lastQ ? pick(x, y, sky, lastQ, fovNow()) : null;
  if (id) { scene.react(id); sfx('tap'); }
});
let target: string | null = null, started = false;
const hud = createHud(id => { target = id; });
let calibrating = false, introUntil = 0;
bindGuardian(on => { calibrating = on; setCalibrating(on); });
bindLegal();
const book = initCollection(clock, id => hud.setTarget(id));

// 뒤로 가기는 페이지를 떠나지 않고 열린 창을 닫는다. 창이 열려 있는 동안만 방문 기록에 한 칸을 둔다
const dialogs = [...document.querySelectorAll('dialog')];
const anyOpen = () => dialogs.some(d => d.open);
let selfBack = false; // 닫기 버튼으로 닫아 우리가 한 칸을 되돌리는 중
const watcher = new MutationObserver(() => { if (anyOpen() && !history.state?.dialog) history.pushState({ dialog: true }, ''); });
for (const d of dialogs) {
  watcher.observe(d, { attributeFilter: ['open'] });
  d.addEventListener('close', () => { if (!anyOpen() && history.state?.dialog) { selfBack = true; history.back(); } });
}
addEventListener('popstate', () => {
  if (!selfBack) return dialogs.forEach(d => d.close());
  selfBack = false;
  if (anyOpen()) history.pushState({ dialog: true }, ''); // 되돌리는 사이에 다른 창이 열렸다 (메뉴 → 약관)
});

const keepAwake = () => { (navigator as any).wakeLock?.request('screen').catch(() => {}); };

let skyAt = -Infinity, last = performance.now();
document.addEventListener('visibilitychange', () => {
  skyAt = -Infinity;
  if (started && !document.hidden) keepAwake(); // 화면이 가려지면 잠금이 풀린다
});

function frame(t: number) {
  const dt = t - last;
  last = t;
  const now = clock(), fov = fovNow();
  if (now - skyAt >= SKY_UPDATE_MS) { sky = computeSky(new Date(now), obs.lat, obs.lon); skyAt = now; }
  const q = (lastQ = cameraNow(dt, fov));
  scene.update(sky, q, fov);
  if (started) {
    hint(
      calibrating ? (sensorMode() === 'sensor' ? '폰을 진짜 달 쪽으로 들고, 화면의 달을 가운데 원으로 끌어오세요.' : '센서가 없어 보정할 것이 없어요.')
      : compassPoor() ? '폰을 8자 모양으로 흔들어 주세요 ∞'
      : book.celebrating() ? '도감을 다 모았어요! 🎉'
      : t < introUntil ? '한 자리에 서서 둘러보세요.'
      : '',
    );
    const near = nearest(sky, q, fov);
    scene.highlight(near);
    const { progress, caught } = dwell(near, dt, target);
    hud.update(sky, q, fov, progress);
    if (caught) { book.record(caught, sky); hud.caught(caught, sky); }
  }
  scene.render();
  if (!debugEl.hidden) {
    const m = sky.dirs.moon, f = (x: number) => x.toFixed(1);
    debugEl.textContent =
      `${new Date(now).toISOString()}  ${sensorMode()}  fov ${f(fov)}\n` +
      `alpha ${f(raw.alpha)} beta ${f(raw.beta)} gamma ${f(raw.gamma)}\n` +
      `heading ${f(raw.heading)} acc ${f(raw.accuracy)} yaw ${f(raw.yawDeg)} 보정 ${f(saved.yawDeg)}, ${f(saved.pitchDeg)}\n` +
      `달 방위 ${f(((Math.atan2(m[0], -m[2]) / DEG) + 360) % 360)} 고도 ${f(Math.asin(m[1]) / DEG)} ` +
      `위상 ${f(sky.moonPhaseDeg)} ${moonPhaseName(sky.moonPhaseDeg)}\n` +
      `위치 ${obs.lat.toFixed(2)}, ${obs.lon.toFixed(2)}`;
  }
  requestAnimationFrame(frame);
}
debugEl.hidden = !params.has('debug');
requestAnimationFrame(frame);

$('go').addEventListener('click', () => { $('start').hidden = true; $('consent').hidden = false; });

$('allow').addEventListener('click', async () => {
  // iOS는 탭 안에서, 다른 await보다 먼저 소리를 풀고 권한을 요청해야 한다
  unlockAudio();
  const ask = (DeviceOrientationEvent as any).requestPermission?.() as Promise<string> | undefined;
  $('consent').hidden = true;
  hud.show();
  started = true;
  introUntil = performance.now() + 4000;
  keepAwake();
  if (!ask || (await ask.catch(() => 'denied')) === 'granted') startSensors();
  if (!fixedPlace)
    navigator.geolocation?.getCurrentPosition(
      p => { obs.lat = p.coords.latitude; obs.lon = p.coords.longitude; skyAt = -Infinity; },
      () => {}, // 거부·실패 시 서울 그대로
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 3600000 },
    );
});
