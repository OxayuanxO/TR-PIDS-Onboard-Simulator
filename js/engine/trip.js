// 行程與階段。全部是純函式：給定行程與時刻，就能算出列車處在哪個階段。
//
// Trip = {
//   number, carClass, service, serviceEn, line, free, stops: [{ code, zh, en, arr, dep, door }]
// }
// arr / dep 是表定時刻，單位為當日 0 時起算的秒數，跨日會超過 86400。
// free 是自由座車廂的範圍 [起, 迄]，出自官方備註，沒有就是 null。
// door 是停靠時開門的那一側：'L' 或 'R'，以行進方向為準。

/** 車種代碼 → 車種名稱。英文只收在車內畫面上看過或官方通用的寫法。 */
export const SERVICES = {
  1101: ['太魯閣號', 'Taroko'],
  1104: ['自強號', 'Tze-Chiang'], // 專開列車
  1106: ['自強號', 'Tze-Chiang'], // 商務專開，環島 1、2 次用這個代碼
  1107: ['普悠瑪號', 'Puyuma'],
  1108: ['自強號', 'Tze-Chiang'],
  1109: ['自強號', 'Tze-Chiang'],
  '110A': ['自強號', 'Tze-Chiang'],
  '110F': ['自強號', 'Tze-Chiang'],
  '110G': ['自強號', 'Tze-Chiang'],
  '110H': ['自強號', 'Tze-Chiang'],
  '110K': ['自強號', 'Tze-Chiang'],
  '110M': ['自強號', 'Tze-Chiang'],
  1110: ['莒光號', 'Chu-Kuang'],
  1112: ['莒光號', 'Chu-Kuang'], // 專開列車
  1130: ['專開列車', 'Charter Train'],
  1131: ['區間車', 'Local Train'],
  1132: ['區間快車', 'Fast Local Train'],
  1150: ['普通車', 'Ordinary Train'],
};

/** 階段長度（秒）。實車沒有公開數值，這些是可調整的預設值。 */
export const PHASE_DEFAULTS = { origin: 120, depart: 25, approach: 60, terminal: 180 };

/**
 * 把整趟車切成連續的階段。`i` 是該階段的主角車站：
 * 停站中是本站，行駛中是下一站。
 */
export function buildPhases(trip, { delay = 0, lengths = {} } = {}) {
  const len = { ...PHASE_DEFAULTS, ...lengths };
  const { stops } = trip;
  const last = stops.length - 1;
  const arr = (i) => stops[i].arr + delay;
  const dep = (i) => stops[i].dep + delay;
  const out = [{ kind: 'origin', i: 0, start: dep(0) - len.origin, end: dep(0) }];
  for (let i = 1; i <= last; i++) {
    const from = dep(i - 1);
    const to = arr(i);
    const run = to - from;
    // 站距很短時，起步與接近兩段等比例縮短，至少留四成給行駛
    const k = Math.min(1, (run * 0.6) / (len.depart + len.approach));
    const a = from + len.depart * k;
    const b = to - len.approach * k;
    out.push({ kind: 'depart', i, start: from, end: a });
    out.push({ kind: 'run', i, start: a, end: b });
    out.push({ kind: 'approach', i, start: b, end: to });
    out.push(
      i === last
        ? { kind: 'terminal', i, start: to, end: to + len.terminal }
        : { kind: 'stop', i, start: to, end: dep(i) },
    );
  }
  return out; // 沒有停留時間的站也保留，手動模式才會每站都停
}

/** 二分搜尋：時刻 t 落在哪個階段；超出範圍取頭尾 */
export function phaseIndexAt(phases, t) {
  let lo = 0;
  let hi = phases.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (phases[mid].start <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** 時刻表檔案裡的一筆班次 → Trip */
export function tripFromRecord(rec, stationOf) {
  const [service, serviceEn] = SERVICES[rec.c] ?? ['列車', 'Train'];
  return {
    number: rec.n,
    carClass: rec.c,
    service,
    serviceEn,
    line: rec.l,
    free: rec.f ?? null,
    stops: rec.s.map(([code, a, d]) => ({ ...stationOf(code), arr: a * 30, dep: d * 30, door: 'L' })),
  };
}

export const LINE_NAMES = {
  1: ['山線', 'Mountain Line'],
  2: ['海線', 'Coastal Line'],
  3: ['成追線', 'Chengzhui Line'],
  4: ['山海線', 'Mountain and Coastal Line'],
};

/** 秒 → "HH:MM"，跨日取回 24 小時內 */
export function hhmm(sec) {
  const m = (((Math.floor(sec / 60) % 1440) + 1440) % 1440);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
