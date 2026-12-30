// 사용: node scripts/build-sky-data.mjs <d3-celestial data 폴더> <출력 json>
import { readFileSync, writeFileSync } from 'node:fs';
const [dir, out] = process.argv.slice(2);
const J = f => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
const MAG_LIMIT = 5;
const NAMES = {
  Ari: '양자리', Tau: '황소자리', Gem: '쌍둥이자리', Cnc: '게자리', Leo: '사자자리', Vir: '처녀자리',
  Lib: '천칭자리', Sco: '전갈자리', Sgr: '궁수자리', Cap: '염소자리', Aqr: '물병자리', Psc: '물고기자리',
  UMa: '큰곰자리', UMi: '작은곰자리', Cas: '카시오페이아자리', Ori: '오리온자리',
  Cyg: '백조자리', Lyr: '거문고자리', Aql: '독수리자리', CMa: '큰개자리',
};
const ra = lon => +(((lon % 360) + 360) % 360).toFixed(3), r3 = x => +x.toFixed(3);
const stars = J('stars.6.json').features
  .filter(f => f.properties.mag <= MAG_LIMIT)
  .sort((a, b) => a.properties.mag - b.properties.mag)
  .flatMap(f => [ra(f.geometry.coordinates[0]), r3(f.geometry.coordinates[1]), f.properties.mag]);
const lines = J('constellations.lines.json').features;
const constellations = Object.entries(NAMES).map(([id, name]) => {
  const f = lines.find(l => l.id === id);
  if (!f) throw new Error(`별자리 선 없음: ${id}`);
  return { id: id.toLowerCase(), name, lines: f.geometry.coordinates.map(pl => pl.flatMap(([lon, lat]) => [ra(lon), r3(lat)])) };
});
writeFileSync(out, JSON.stringify({ stars, constellations }));
console.log(`별 ${stars.length / 3}개, 별자리 ${constellations.length}개 → ${out}`);
