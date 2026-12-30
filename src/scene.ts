import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Points, PointsMaterial, BufferGeometry, Float32BufferAttribute,
  LineSegments, LineLoop, LineBasicMaterial, Mesh, SphereGeometry, RingGeometry, MeshLambertMaterial, MeshBasicMaterial,
  DirectionalLight, AmbientLight, TextureLoader, CanvasTexture, Sprite, SpriteMaterial, SRGBColorSpace, Color,
  BackSide, DoubleSide, Vector3, type Quaternion,
} from 'three';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { horToScene, BODIES, type Sky, type BodyId } from './sky.ts';
import { moonQuat } from './sensors.ts';
import data from './sky-data.json';
import moonUrl from './moon.jpg';
import mercuryUrl from './planets/mercury.jpg';
import venusUrl from './planets/venus.jpg';
import marsUrl from './planets/mars.jpg';
import jupiterUrl from './planets/jupiter.jpg';
import saturnUrl from './planets/saturn.jpg';
import ringUrl from './planets/saturn-ring.png';
import sunUrl from './planets/sun.jpg';

const DEG = Math.PI / 180;
// 거리는 겹치는 순서만 정한다
const R_STAR = 110, R_MOON = 100, R_SUN = 99, R_PLANET = 98, R_GROUND = 90;
const SUN_MOON_RADIUS_DEG = 1.6, MIN_SUN_MOON_PX = 56;
const MOON_LIGHT = 6, MOON_AMBIENT = 0.06;
const STAR_SIZES = [[-2, 1.5, 7], [1.5, 3, 5], [3, 4, 3.5], [4, 5.01, 2.5]]; // [등급 이상, 미만, px]
// 크기 순서(목성 > 토성 > 금성 > 화성 > 수성)는 실제와 같고 비율은 줄였다.
// 실제 비율(목성이 수성의 29배, 하늘에서는 달의 1/40 이하)대로면 작은 행성이 점으로도 안 보인다.
const PLANETS: [BodyId, string, string, number, number][] = [ // [id, 이름, 텍스처, 각반지름(도), 최소 지름(px)]
  ['mercury', '수성', mercuryUrl, 0.45, 22], ['venus', '금성', venusUrl, 0.7, 30], ['mars', '화성', marsUrl, 0.55, 26],
  ['jupiter', '목성', jupiterUrl, 1.2, 44], ['saturn', '토성', saturnUrl, 1.05, 40],
];

/** 화면에 그려지는 각반지름(라디안). 각도 크기를 과장하고 최소 픽셀 크기를 지킨다 */
export function drawRadius(id: BodyId, fov: number): number {
  const p = PLANETS.find(p => p[0] === id);
  const [deg, minPx] = p ? [p[3], p[4]] : [SUN_MOON_RADIUS_DEG, MIN_SUN_MOON_PX];
  const focalPx = innerHeight / 2 / Math.tan((fov / 2) * DEG);
  return Math.max(deg * DEG, Math.atan(minPx / 2 / focalPx));
}

// 이름표가 겹치면 순위가 낮은 쪽을 숨긴다. 0 해·달, 1 행성, 2 방위, 3 별자리
const labelEls: { el: HTMLElement; rank: number }[] = [];

function label(text: string, x: number, y: number, z: number, rank: number) {
  const el = document.createElement('div');
  el.textContent = text;
  labelEls.push({ el, rank });
  const o = new CSS2DObject(el);
  o.position.set(x, y, z);
  return o;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!, grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,200,90,.9)');
  grad.addColorStop(0.45, 'rgba(255,190,80,.55)'); // 해의 가장자리
  grad.addColorStop(1, 'rgba(255,170,60,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  return new CanvasTexture(c);
}

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!, grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(0.35, 'rgba(255,255,255,.9)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

const eqj = (ra: number, dec: number, r: number) =>
  [r * Math.cos(dec * DEG) * Math.cos(ra * DEG), r * Math.cos(dec * DEG) * Math.sin(ra * DEG), r * Math.sin(dec * DEG)];

/** WebGL을 못 쓰면 던진다 */
export function createScene(canvas: HTMLCanvasElement, labelsEl: HTMLElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const labels = new CSS2DRenderer({ element: labelsEl });
  const scene = new Scene();
  scene.background = new Color(0x02030a);
  const camera = new PerspectiveCamera(70, 1, 1, 1000);
  const dot = dotTexture();

  // 별·별자리: J2000 좌표로 한 번 배치하고 그룹 행렬만 갱신한다
  const stars = new Group();
  stars.matrixAutoUpdate = false;
  const lines = new Map<string, { mat: LineBasicMaterial; el: HTMLElement }>();
  let lit: string | null = null;
  let reacting: { id: string; t0: number } | null = null;
  for (const [lo, hi, px] of STAR_SIZES) {
    const pos: number[] = [];
    for (let i = 0; i < data.stars.length; i += 3)
      if (data.stars[i + 2] >= lo && data.stars[i + 2] < hi) pos.push(...eqj(data.stars[i], data.stars[i + 1], R_STAR));
    const pts = new Points(
      new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pos, 3)),
      new PointsMaterial({ size: px, sizeAttenuation: false, map: dot, transparent: true, depthWrite: false }),
    );
    pts.renderOrder = -2;
    stars.add(pts);
  }
  for (const c of data.constellations) {
    const pos: number[] = [], sum = [0, 0, 0];
    for (const pl of c.lines)
      for (let i = 0; i + 3 < pl.length; i += 2) {
        const a = eqj(pl[i], pl[i + 1], R_STAR), b = eqj(pl[i + 2], pl[i + 3], R_STAR);
        pos.push(...a, ...b);
        for (let k = 0; k < 3; k++) sum[k] += a[k] + b[k];
      }
    const seg = new LineSegments(
      new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pos, 3)),
      new LineBasicMaterial({ color: 0x7f9cff, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    seg.renderOrder = -1;
    const n = Math.hypot(sum[0], sum[1], sum[2]) / R_STAR;
    const tag = label(c.name, sum[0] / n, sum[1] / n, sum[2] / n, 3);
    seg.add(tag);
    lines.set(c.id, { mat: seg.material, el: tag.element });
    stars.add(seg);
  }

  const moon = new Mesh(
    new SphereGeometry(1, 48, 24),
    new MeshLambertMaterial({ map: new TextureLoader().load(moonUrl, t => { t.colorSpace = SRGBColorSpace; }) }),
  );
  // 해는 불투명한 공이라 뒤의 별이 비치지 않는다. 빛무리는 그 뒤에 따로 둔다
  const sun = new Mesh(
    new SphereGeometry(1, 32, 16),
    new MeshBasicMaterial({ map: new TextureLoader().load(sunUrl, t => { t.colorSpace = SRGBColorSpace; }) }),
  );
  const glow = new Sprite(new SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false }));
  // 달만 이 빛을 받는다. 위치 = 해 방향, 목표 = 원점 → 해 방향 평행광
  const sunLight = new DirectionalLight(0xffffff, MOON_LIGHT);
  // 해·달 이름표는 화면 아래쪽에 붙인다. 달 메시는 기울어 있어 자식으로 두면 이름표가 돈다
  const sunLabel = label('해', 0, 0, 0, 0), moonLabel = label('달', 0, 0, 0, 0), down = new Vector3();
  const loader = new TextureLoader();
  const tex = (url: string) => loader.load(url, t => { t.colorSpace = SRGBColorSpace; });
  // 행성은 조명을 받지 않는다. 받으면 목성이 반달처럼 보이는 틀린 위상이 생긴다
  const planets = PLANETS.map(([, name, url]) => {
    const m = new Mesh(new SphereGeometry(1, 32, 16), new MeshBasicMaterial({ map: tex(url) }));
    m.add(label(name, 0, -2.4, 0, 1));
    return m;
  });
  const ringGeo = new RingGeometry(1.25, 2.3, 64);
  const rp = ringGeo.attributes.position, ruv = ringGeo.attributes.uv;
  for (let i = 0; i < rp.count; i++) ruv.setXY(i, (Math.hypot(rp.getX(i), rp.getY(i)) - 1.25) / 1.05, 0.5); // 고리 띠를 안→밖으로 편다
  const ring = new Mesh(ringGeo, new MeshBasicMaterial({ map: tex(ringUrl), transparent: true, side: DoubleSide, depthWrite: false }));
  ring.rotation.x = 70 * DEG;
  planets[4].add(ring);

  const ground = new Mesh(
    new SphereGeometry(R_GROUND, 48, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    new MeshBasicMaterial({ color: 0x123a5a, transparent: true, opacity: 0.55, side: BackSide, depthWrite: false }),
  );
  ground.renderOrder = 10;
  const hz: number[] = [];
  for (let a = 0; a < 360; a += 3) hz.push(...horToScene(a, 0).map(x => x * R_GROUND));
  const horizon = new LineLoop(
    new BufferGeometry().setAttribute('position', new Float32BufferAttribute(hz, 3)),
    new LineBasicMaterial({ color: 0x4fd1c5 }),
  );
  horizon.renderOrder = 11;

  scene.add(stars, moon, sun, glow, sunLight, sunLabel, moonLabel, new AmbientLight(0xffffff, MOON_AMBIENT), ground, horizon, ...planets);
  for (const [t, az] of [['북', 0], ['동', 90], ['남', 180], ['서', 270]] as const) {
    const [x, y, z] = horToScene(az, 2);
    scene.add(label(t, x * R_GROUND, y * R_GROUND, z * R_GROUND, 2));
  }

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    labels.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();
  labelEls.sort((a, b) => a.rank - b.rank);
  const kept: DOMRect[] = [];

  return {
    update(sky: Sky, q: Quaternion, fov: number) {
      if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
      camera.quaternion.copy(q);
      const e = sky.eqjToScene; // 열 우선
      stars.matrix.set(e[0], e[3], e[6], 0, e[1], e[4], e[7], 0, e[2], e[5], e[8], 0, 0, 0, 0, 1);
      moon.position.set(...sky.dirs.moon).multiplyScalar(R_MOON);
      moon.scale.setScalar(R_MOON * Math.tan(drawRadius('moon', fov)));
      moonQuat(sky.dirs.moon, sky.moonNorth, moon.quaternion);
      sun.position.set(...sky.dirs.sun).multiplyScalar(R_SUN);
      sun.scale.setScalar(R_SUN * Math.tan(drawRadius('sun', fov)));
      glow.position.set(...sky.dirs.sun).multiplyScalar(R_SUN + 0.5);
      glow.scale.setScalar(sun.scale.x * 2 * 2.2);
      sunLight.position.set(...sky.dirs.sun);
      down.set(0, -1, 0).applyQuaternion(q);
      moonLabel.position.copy(moon.position).addScaledVector(down, moon.scale.x * 1.5);
      sunLabel.position.copy(sun.position).addScaledVector(down, sun.scale.x * 2.6);
      planets.forEach((p, i) => {
        p.position.set(...sky.dirs[PLANETS[i][0]]).multiplyScalar(R_PLANET);
        p.scale.setScalar(R_PLANET * Math.tan(drawRadius(PLANETS[i][0], fov)));
        p.lookAt(0, 0, 0);
      });
      ring.rotation.x = 70 * DEG;
      // 탭 반응: 1초 동안만, 위치·위상·크기는 그대로 두고 끝나면 원래대로
      if (reacting) {
        const k = (performance.now() - reacting.t0) / 1000, id = reacting.id, line = lines.get(id);
        if (k >= 1) { if (line) line.mat.opacity = lit === id ? 1 : 0.55; reacting = null; }
        else if (id === 'sun') glow.scale.multiplyScalar(1 + 0.4 * Math.sin(Math.PI * k));
        else if (id === 'moon') moon.position.addScaledVector(down, -moon.scale.x * 0.8 * Math.abs(Math.sin(2 * Math.PI * k)));
        else if (id === 'saturn') ring.rotation.x += 2 * Math.PI * k;
        else if (line) line.mat.opacity = 0.55 + 0.45 * Math.abs(Math.sin(3 * Math.PI * k));
        else planets[PLANETS.findIndex(p => p[0] === id)]?.rotateY(2 * Math.PI * k);
      }
    },
    /** 탭한 천체나 별자리가 1초 동안 반응한다 */
    react(id: string) { reacting = { id, t0: performance.now() }; },
    /** 가운데 온 별자리의 선과 이름을 강조한다. 별자리가 아니면 강조를 푼다 */
    highlight(id: string | null) {
      if (id === lit) return;
      for (const [k, { mat, el }] of lines) {
        mat.opacity = k === id ? 1 : 0.55;
        el.classList.toggle('on', k === id);
      }
      lit = id;
    },
    render() {
      renderer.render(scene, camera);
      labels.render(scene, camera);
      // 화면 밖 이름표는 렌더러가 display로 숨긴다. 겹침은 visibility로 따로 숨겨 서로 건드리지 않는다
      kept.length = 0;
      for (const { el } of labelEls) {
        if (el.style.display === 'none') continue;
        const r = el.getBoundingClientRect();
        const hit = kept.some(k => r.left < k.right && r.right > k.left && r.top < k.bottom && r.bottom > k.top);
        el.style.visibility = hit ? 'hidden' : '';
        if (!hit) kept.push(r);
      }
    },
  };
}

export type SceneApi = ReturnType<typeof createScene>;
// BODIES는 sky.ts가 기준이다. 행성 목록이 어긋나면 빌드에서 잡는다
PLANETS.map(p => p[0]) satisfies readonly (typeof BODIES)[number][];
