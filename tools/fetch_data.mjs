// 從台鐵開放資料（ODS）抓車站與每日時刻表，整理成模擬器用的精簡格式。
//
//   npm run data            抓全部可用日期（約 60 天）
//   npm run data -- --days 7
//   npm run data -- --cache <dir>   原始檔快取目錄，重跑時不重抓
//
// ODS 不開放跨網域讀取（沒有 CORS 標頭），所以網頁不能直接抓，要先存成靜態檔。
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { buildStations, buildTimetable } from './normalize.mjs';

const BASE = 'https://ods.railway.gov.tw';
const LIST = `${BASE}/tra-ods-web/ods/download/dataResource/railway_schedule/JSON/list`;
const STATIONS = `${BASE}/tra-ods-web/ods/download/dataResource/0518b833e8964d53bfea3f7691aea0ee`;
const OUT = path.resolve(import.meta.dirname, '../data');

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const days = Number(arg('days') ?? 90);
const cacheDir = arg('cache');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function download(url, cacheName) {
  const file = cacheDir && path.join(cacheDir, cacheName);
  if (file && existsSync(file)) return readFile(file, 'utf8');
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (file) await writeFile(file, text);
      await sleep(400); // 對公家機關的伺服器客氣一點
      return text;
    } catch (err) {
      if (attempt >= 4) throw new Error(`下載失敗 ${url}: ${err.message}`);
      await sleep(1500 * attempt);
    }
  }
}
const parse = (text) => JSON.parse(text.replace(/^\uFEFF/, ''));

if (cacheDir) await mkdir(cacheDir, { recursive: true });
await mkdir(OUT, { recursive: true });

const listHtml = await download(LIST, 'list.html');
const files = [...listHtml.matchAll(/href="([^"]*exceptionDataResource\/[^"]+)"[^>]*>\s*(\d{8})\.json/g)]
  .map(([, href, date]) => ({ date, url: new URL(href, BASE).href }))
  .sort((a, b) => a.date.localeCompare(b.date))
  .slice(0, days);
if (!files.length) throw new Error('清單頁沒有找到任何時刻表檔案，ODS 的頁面格式可能改了');

const stationsRaw = parse(await download(STATIONS, 'stations.json'));
const byDate = [];
for (const f of files) {
  byDate.push({ date: f.date, trains: parse(await download(f.url, `${f.date}.json`)).TrainInfos });
  process.stdout.write(`\r${f.date}  ${byDate.length}/${files.length}`);
}
process.stdout.write('\n');

const stations = buildStations(stationsRaw);
const timetable = buildTimetable(byDate, stations);
await writeFile(path.join(OUT, 'stations.json'), JSON.stringify(stations, null, 1) + '\n');
// 一列一車次，git diff 才看得懂
const { trains, segments, ...head } = timetable;
await writeFile(
  path.join(OUT, 'timetable.json'),
  `{"meta":${JSON.stringify(head)},\n"segments":${JSON.stringify(segments)},\n"trains":[\n${trains.map((t) => JSON.stringify(t)).join(',\n')}\n]}\n`,
);
console.log(`${stations.length} 站、${head.dates.length} 天、${trains.length} 種車次班表、${segments.length} 個站間`);
