// 우주 도감(F13)과 달 일기(F15). 그림은 모두 코드로 그린다. 그림 파일이 없다
import { BODIES, type Sky } from './sky.ts';
import { saved, save, dayKey } from './store.ts';
import { nameOf, sfx } from './ui.ts';
import data from './sky-data.json';

const DEG = Math.PI / 180;
const $ = (id: string) => document.getElementById(id)!;
const SVG = (body: string) => `<svg viewBox="-1 -1 2 2" aria-hidden="true">${body}</svg>`;
const ALL = [...BODIES, ...data.constellations.map(c => c.id)]; // 27칸
const COLORS: Record<string, string> = {
  sun: '#ffb347', moon: '#e9e6d8', mercury: '#b0b0b0', venus: '#f3dfa8', mars: '#e0603f', jupiter: '#dcb98e', saturn: '#e6cf8f',
};

/** 위상각(0 삭, 180 보름)의 달 모양. 북반구 기준이라 차는 달은 오른쪽이 밝다 */
function phaseSvg(deg: number): string {
  const r = 0.8, p = deg <= 180 ? deg : 360 - deg, rx = r * Math.abs(Math.cos(p * DEG));
  const d = `M0 ${-r}A${r} ${r} 0 0 1 0 ${r}A${rx} ${r} 0 0 ${p < 90 ? 0 : 1} 0 ${-r}Z`;
  return SVG(`<circle r="${r}" fill="#2a3350"/><path d="${d}" fill="#f4eecf"${deg > 180 ? ' transform="scale(-1,1)"' : ''}/>`);
}

function sticker(id: string): string {
  if (id === 'moon') return phaseSvg(180);
  if (id === 'saturn') return SVG(`<ellipse rx=".95" ry=".3" fill="none" stroke="#cdb77a" stroke-width=".12"/><circle r=".5" fill="${COLORS.saturn}"/>`);
  if (id in COLORS) return SVG(`<circle r=".65" fill="${COLORS[id]}"/>`);
  // 별자리: 가운데 둘레로 평면에 편다. 하늘에서는 북쪽이 위일 때 동쪽이 왼쪽이다
  const lines = data.constellations.find(c => c.id === id)!.lines;
  const unit = (ra: number, dec: number) => [Math.cos(dec * DEG) * Math.cos(ra * DEG), Math.cos(dec * DEG) * Math.sin(ra * DEG), Math.sin(dec * DEG)];
  const pts = lines.map(pl => { const o: number[][] = []; for (let i = 0; i < pl.length; i += 2) o.push(unit(pl[i], pl[i + 1])); return o; });
  const c = [0, 0, 0];
  for (const v of pts.flat()) for (let k = 0; k < 3; k++) c[k] += v[k];
  const cn = Math.hypot(c[0], c[1], c[2]), cx = c[0] / cn, cy = c[1] / cn, cz = c[2] / cn;
  const en = Math.hypot(cx, cy), e = [-cy / en, cx / en, 0];                              // 동쪽 = z × c
  const n = [cy * e[2] - cz * e[1], cz * e[0] - cx * e[2], cx * e[1] - cy * e[0]];          // 북쪽 = c × e
  const flat = pts.map(pl => pl.map(v => [-(v[0] * e[0] + v[1] * e[1]), -(v[0] * n[0] + v[1] * n[1] + v[2] * n[2])]));
  const k = 0.85 / Math.max(...flat.flat().map(p => Math.max(Math.abs(p[0]), Math.abs(p[1]))));
  return SVG(flat.map(pl =>
    `<polyline points="${pl.map(p => `${(p[0] * k).toFixed(3)},${(p[1] * k).toFixed(3)}`).join(' ')}" fill="none" stroke="#9fb4ff" stroke-width=".06" stroke-linecap="round" stroke-linejoin="round"/>`,
  ).join('') + flat.flat().map(p => `<circle cx="${(p[0] * k).toFixed(3)}" cy="${(p[1] * k).toFixed(3)}" r=".07" fill="#fff"/>`).join(''));
}

/** clock: 지금 시각(ms). onPick: 도감에서 고른 것을 찾기 목표로 */
export function initCollection(clock: () => number, onPick: (id: string) => void) {
  const dialog = $('book') as HTMLDialogElement, grid = $('stickers'), diary = $('diary'), cal = $('diary-grid');
  const tabs = [$('tab-stickers'), $('tab-diary')];
  let month = new Date(clock()), celebrateUntil = 0;

  const count = () => ALL.filter(id => saved.caught.includes(id)).length;
  /** 아래 도감 버튼의 숫자: 모은 개수 / 전체 */
  function badge() {
    const n = count();
    $('book-badge').textContent = `${n}/${ALL.length}`;
    $('book-open').setAttribute('aria-label', `우주 도감. ${ALL.length}개 가운데 ${n}개 찾음`);
  }
  badge();
  document.addEventListener('saved-cleared', badge);

  function drawStickers() {
    const n = count();
    $('book-count').textContent = `${n} / ${ALL.length}`;
    $('book-count').setAttribute('aria-label', `${ALL.length}개 가운데 ${n}개 찾음`);
    grid.replaceChildren(...ALL.map(id => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = saved.caught.includes(id) ? '' : 'dim';
      b.innerHTML = sticker(id);
      b.append(nameOf(id));
      b.setAttribute('aria-label', `${nameOf(id)} ${saved.caught.includes(id) ? '찾음' : '아직 못 찾음'}. 누르면 찾으러 가요`);
      b.addEventListener('click', () => { dialog.close(); onPick(id); });
      return b;
    }));
  }

  function drawDiary() {
    const y = month.getFullYear(), m = month.getMonth();
    $('diary-title').textContent = `${y}년 ${m + 1}월`;
    const cells: HTMLElement[] = [];
    for (let i = 0; i < new Date(y, m, 1).getDay(); i++) cells.push(document.createElement('span'));
    for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
      const el = document.createElement('span'), phase = saved.diary[dayKey(new Date(y, m, d))];
      if (phase !== undefined) el.innerHTML = phaseSvg(phase);
      el.append(String(d));
      cells.push(el);
    }
    cal.replaceChildren(...cells);
  }

  function show(tab: number) {
    tabs.forEach((t, i) => t.setAttribute('aria-pressed', String(i === tab)));
    grid.hidden = tab !== 0;
    $('book-count').hidden = tab !== 0;
    diary.hidden = tab !== 1;
    if (tab === 0) drawStickers(); else drawDiary();
  }
  tabs.forEach((t, i) => t.addEventListener('click', () => show(i)));
  for (const [id, step] of [['diary-prev', -1], ['diary-next', 1]] as const)
    $(id).addEventListener('click', () => { month = new Date(month.getFullYear(), month.getMonth() + step, 1); drawDiary(); });
  $('book-open').addEventListener('click', () => { sfx('tap'); month = new Date(clock()); show(0); dialog.showModal(); });

  /** 스티커가 화면 가운데에서 도감 버튼으로 날아간다 */
  function fly(id: string) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = document.createElement('div'), to = $('book-open').getBoundingClientRect();
    el.className = 'fly';
    el.innerHTML = sticker(id);
    document.body.append(el);
    const dx = to.left + to.width / 2 - innerWidth / 2, dy = to.top + to.height / 2 - innerHeight / 2;
    el.animate(
      [{ transform: 'translate(-50%, -50%) scale(1.6)' }, { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.3)`, opacity: 0.6 }],
      { duration: 900, delay: 500, easing: 'ease-in', fill: 'both' },
    ).finished.then(() => el.remove());
  }

  return {
    celebrating: () => performance.now() < celebrateUntil,
    /** 잡았을 때 부른다. 처음 잡은 것이면 도감에 붙이고 true */
    record(id: string, sky: Sky): boolean {
      if (id === 'moon') saved.diary[dayKey(new Date(clock()))] = sky.moonPhaseDeg; // 하루에 하나, 다시 잡으면 덮어쓴다
      const first = !saved.caught.includes(id);
      if (first) {
        saved.caught.push(id);
        badge();
        fly(id);
        if (saved.caught.length === ALL.length) celebrateUntil = performance.now() + 8000; // 다 모았을 때 한 번
      }
      if (first || id === 'moon') save();
      return first;
    },
  };
}
