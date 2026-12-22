// ODS 原始資料 → 模擬器格式。純函式，方便測試。

const HALF_MIN = 30;
const DAY = 86400;

/** "HH:MM:SS" → 秒 */
export function toSec(hms) {
  const [h, m, s = 0] = hms.split(':').map(Number);
  return h * 3600 + m * 60 + s;
}

/** 官方英文站名裡的 `Zhongli_Taoyuan` 之類是資料庫用的區別，不是給旅客看的 */
const cleanEn = (en) => en.replace(/_.*$/, '').replace(/ Surround Island$/, '').replace(/\s+/g, ' ').trim();

/** 環島班次用另一個代碼「臺北-環島」表示第二次停靠的臺北，車內顯示的仍是臺北 */
const cleanZh = (zh) => zh.trim().replace(/-環島$/, '');

export function buildStations(raw) {
  return raw
    .map((s) => {
      const [lat, lon] = s.gps.trim().split(/\s+/).map(Number);
      return { code: s.stationCode, zh: cleanZh(s.stationName), en: cleanEn(s.stationEName), lat, lon };
    })
    .sort((a, b) => a.code.localeCompare(b.code));
}

/** 停靠時刻轉成半分鐘整數，跨日的班次時間一路遞增 */
export function normalizeStops(timeInfos) {
  const rows = [...timeInfos].sort((a, b) => Number(a.Order) - Number(b.Order));
  let prev = -1;
  let shift = 0;
  const next = (hms) => {
    let t = toSec(hms) + shift;
    if (t < prev) {
      t += DAY;
      shift += DAY;
    }
    prev = t;
    return Math.round(t / HALF_MIN);
  };
  return rows.map((r) => [r.Station, next(r.ARRTime), next(r.DEPTime)]);
}

/**
 * 由全部班次推出相鄰車站與行駛時間。
 * 任何一班車在 A、C 之間停過別站，A–C 就不是相鄰。
 */
export function buildSegments(trains) {
  const run = new Map();
  const notAdjacent = new Set();
  const key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  for (const { s } of trains) {
    for (let i = 0; i + 1 < s.length; i++) {
      const k = key(s[i][0], s[i + 1][0]);
      if (!run.has(k)) run.set(k, []);
      run.get(k).push(s[i + 1][1] - s[i][2]);
    }
    for (let i = 0; i < s.length; i++) {
      for (let j = i + 2; j < Math.min(s.length, i + 40); j++) notAdjacent.add(key(s[i][0], s[j][0]));
    }
  }
  const out = [];
  for (const [k, times] of [...run].sort()) {
    if (notAdjacent.has(k)) continue;
    times.sort((a, b) => a - b);
    out.push([...k.split('-'), Math.max(1, times[times.length >> 1])]);
  }
  return out;
}

/** 備註裡的自由座車廂，例如「第9-11節車廂為自由座車廂」→ [9, 11]。暫停自由座的日子不會有這句 */
export function freeCars(note = '') {
  const m = /(\d+)(?:\s*[-~～至]\s*(\d+))?\s*節(?:車廂)?為自由座/.exec(note);
  return m ? [Number(m[1]), Number(m[2] ?? m[1])] : null;
}

export function buildTimetable(byDate, stations) {
  const known = new Set(stations.map((s) => s.code));
  const dates = byDate.map((d) => d.date);
  const merged = new Map();
  byDate.forEach(({ trains }, day) => {
    for (const t of trains) {
      const s = normalizeStops(t.TimeInfos);
      const unknown = s.find(([code]) => !known.has(code));
      if (unknown) throw new Error(`${dates[day]} ${t.Train} 次停靠未知車站 ${unknown[0]}`);
      if (s.length < 2) continue;
      const free = freeCars(t.Note);
      const rec = { n: t.Train, c: t.CarClass, l: Number(t.Line) || 0, d: Number(t.LineDir) || 0, ...(free && { f: free }), s };
      const k = JSON.stringify(rec);
      if (!merged.has(k)) merged.set(k, { ...rec, days: new Array(dates.length).fill(0) });
      merged.get(k).days[day] = 1;
    }
  });
  const all = '1'.repeat(dates.length);
  const trains = [...merged.values()]
    .map(({ days, s, ...rest }) => {
      const run = days.join('');
      return { ...rest, ...(run === all ? {} : { run }), s };
    })
    .sort((a, b) => a.n.localeCompare(b.n, 'en', { numeric: true }) || (a.run ?? '').localeCompare(b.run ?? ''));
  return { dates, source: '交通部臺灣鐵路公司開放資料（ods.railway.gov.tw）', segments: buildSegments(trains), trains };
}
