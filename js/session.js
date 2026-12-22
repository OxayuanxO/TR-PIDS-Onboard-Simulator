// 模擬的核心：由設定推出車型、行程、階段與目前位置。不碰畫面。
//
// 前台和後台都只問這裡「現在該顯示什麼」；要改設定一律走 change()。

import { displayOf, renderFrame, versionOf } from './displays/registry.js';
import { buildPhases, hhmm, SERVICES, tripFromRecord } from './engine/trip.js';
import { buildCustomStops, buildGraph, findRoute, SPEED_FACTOR } from './engine/route.js';
import { livePosition, phaseLength, positionAt, positionOf, samePlace, timeOf } from './engine/playback.js';
import { nameOf } from './displays/common.js';
import { clean } from './store.js';

export const taipeiSec = (now = Date.now()) => (now / 1000 + 8 * 3600) % 86400;
export const taipeiDate = (now = Date.now()) => new Date(now + 8 * 3600e3).toISOString().slice(0, 10).replaceAll('-', '');
export const isoDate = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
export const norm = (s) => s.trim().replaceAll('台', '臺').replace(/站$/, '');
export const classesOf = (d) => (d.service === 'commuter' ? ['1131', '1132'] : ['110G', '110H', '110K', '110M']);

const COMMON = ['car', 'side', 'seat', 'delay', 'message', 'scroll', 'pace', 'approach', 'doorDefault', 'doors'];

/**
 * @param timetable data/timetable.json 的內容
 * @param stationList data/stations.json 的內容
 * @param state 可寫的設定物件
 * @param push 設定改變後呼叫（存檔、通知其他視窗）
 * @param loadFonts 字型名稱陣列 → Promise<{ 名稱: 字型 }>
 */
export function createSession({ timetable, stationList, state, push, loadFonts, clock = Date.now }) {
  const { dates } = timetable.meta;
  const stations = new Map(stationList.map((s) => [s.code, s]));
  const graph = buildGraph(timetable.segments);
  const listeners = new Set();
  const s = { state, timetable, stations, stationList, graph, frozenAt: null, fonts: null, error: null };

  // ---- 班次 ----

  s.today = () => {
    const d = taipeiDate(clock());
    return d < dates[0] ? dates[0] : d > dates.at(-1) ? dates.at(-1) : d;
  };
  s.runsOn = (rec, date) => {
    const day = dates.indexOf(date);
    return day >= 0 && (!rec.run || rec.run[day] === '1');
  };
  const recordOf = (train) =>
    train && (timetable.trains.find((r) => r.n === train.n && s.runsOn(r, train.date)) ?? timetable.trains.find((r) => r.n === train.n));

  const runningNow = (rec) => {
    const now = taipeiSec(clock()) / 30;
    return now >= rec.s[0][2] && now < rec.s.at(-1)[1] - 40;
  };
  /** 挑一班現在正在跑的車，停最多站的優先 */
  function autoTrain() {
    const date = s.today();
    const pool = timetable.trains.filter((r) => s.runsOn(r, date) && classesOf(displayOf(state.type)).includes(r.c));
    const running = pool.filter(runningNow);
    const best = (running.length ? running : pool).sort((a, b) => b.s.length - a.s.length)[0];
    return { n: best.n, date, auto: true };
  }

  // ---- 自訂路線 ----

  const stationByName = (text) => {
    const name = norm(text);
    return stationList.find((x) => x.zh === name && graph.has(x.code));
  };
  /** @returns {{ path } | { error, field }} */
  s.planCustom = (c) => {
    const points = [];
    for (const field of ['from', 'via', 'to']) {
      const text = String(c[field] ?? '').trim();
      if (field === 'via' && !text) continue;
      const found = stationByName(text);
      if (!found) return { field, error: text ? `找不到「${text}」站，請從清單選擇站名。` : '請填起站和終點站。' };
      points.push(found.code);
    }
    const path = findRoute(graph, points);
    if (path) return { path };
    const loop = points[0] === points.at(-1) && points.length < 3;
    return { field: 'via', error: loop ? '起站和終點站相同時，請填一個經由站，例如環島經由台東。' : '這個走法會折返，換一個經由站試試。' };
  };
  function customTrip() {
    const c = state.custom;
    const { path } = s.planCustom(c);
    if (!path || !SERVICES[c.cls]) return null;
    const [h, m] = /^\d\d:\d\d$/.test(c.time) ? c.time.split(':').map(Number) : [8, 0];
    const codes = path.filter((code, i) => i === 0 || i === path.length - 1 || !c.skips.includes(code));
    const stops = buildCustomStops(graph, path, codes, { depart: h * 3600 + m * 60, factor: SPEED_FACTOR[c.cls] });
    const [service, serviceEn] = SERVICES[c.cls];
    s.path = path;
    return { number: c.no, carClass: c.cls, service, serviceEn, line: 0, stops: stops.map((x) => ({ ...stations.get(x.code), ...x })) };
  }

  // ---- 設定 → 行程與階段 ----

  s.doorOf = (code) => state.doors[code] ?? state.doorDefault;
  let memo = new Map();
  function resolve() {
    s.display = displayOf(state.type);
    s.version = versionOf(s.display, state.version[state.type]);
    s.path = null;
    s.record = null;
    let trip = state.source === 'custom' ? customTrip() : null;
    if (!trip) {
      state.source = 'real';
      s.record = recordOf(state.train);
      if (!s.record) s.record = recordOf((state.train = autoTrain()));
      trip = tripFromRecord(s.record, (code) => stations.get(code));
    }
    trip.stops.forEach((x) => (x.door = s.doorOf(x.code)));
    trip.allStops = trip.stops.every((x, i) => i === 0 || (graph.get(trip.stops[i - 1].code)?.has(x.code) ?? false));
    s.trip = s.version.patch ? s.version.patch(trip) : trip;
    s.phases = buildPhases(s.trip, { delay: state.delay * 60, lengths: { approach: state.approach } });
    memo = new Map();
    s.rev = (s.rev ?? 0) + 1;
  }

  let loaded = null;
  async function useFonts() {
    const { type } = s.display;
    if (loaded === type) return;
    loaded = s.fonts = null;
    try {
      const fonts = await loadFonts(s.display.fonts);
      if (s.display.type !== type) return; // 載入途中又換了車型
      s.fonts = fonts;
      loaded = type;
      s.error = null;
      memo = new Map();
    } catch (err) {
      s.error = `字型載入失敗：${err.message}。請確認網路後重新整理頁面。`;
    }
    emit();
  }

  const emit = () => listeners.forEach((fn) => fn());
  s.onChange = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  };

  // ---- 目前位置 ----

  s.cfg = () => ({
    car: state.car[s.display.type],
    side: s.display.service === 'commuter' ? state.side : 'L',
    seat: state.seat,
    delay: state.delay,
    message: state.message,
    scroll: state.scroll,
  });
  s.context = (phase, sec = phase.start) => ({ trip: s.trip, phase, cfg: s.cfg(), fonts: s.fonts, clock: hhmm(sec) });
  s.pagesOf = (n) => {
    if (!memo.has(n)) {
      const list = s.version.plan(s.context(s.phases[n]));
      memo.set(n, list.map((p) => (p.fixed ? p : { ...p, ms: p.ms * state.pace })));
    }
    return memo.get(n);
  };
  const lengthOf = (n) => phaseLength(s.phases[n], state.speed, state.speed === 'digest' ? s.pagesOf(n).reduce((sum, p) => sum + p.ms, 0) : 0);

  s.now = () => s.frozenAt ?? clock();
  /** @returns {{ n, k, ms }} */
  s.position = () => {
    if (state.speed === 'live') return livePosition(s.phases, taipeiSec(s.now()));
    if (!s.fonts) return state.play; // 還算不出每頁多長
    return positionAt(state.play, s.phases.length, lengthOf, s.now());
  };
  s.playing = () => s.frozenAt === null && (state.speed === 'live' || state.play.on);

  /** 把現在這一格畫到點陣上 */
  s.render = (matrix) => {
    const pos = s.position();
    const phase = s.phases[pos.n];
    const time = timeOf(s.phases, pos);
    const ctx = s.context(phase, time);
    const anim = s.now() % 3600e3;
    const page = renderFrame(matrix, s.display, ctx, s.pagesOf(pos.n), pos.ms, anim);
    return { pos, phase, time, ctx, page, anim };
  };

  // ---- 修改 ----

  const anchor = (pos, on) => (state.play = { n: pos.n, k: pos.k ?? 0, ms: pos.ms ?? 0, wall: clock(), on });

  /**
   * 改設定。改完預設留在原來的車站與階段，也可以用 at 指定去哪裡。
   * @param at { n, k?, ms? }，或 'running' 表示這班車現在開到的地方
   */
  s.change = (fn, { at, on } = {}) => {
    const pos = s.position();
    const [phase, stops] = [s.phases[pos.n], s.trip.stops];
    const playing = on ?? (state.speed === 'live' || state.play.on);
    fn?.(state);
    resolve();
    if (at === 'running') at = runningPosition();
    if (!at) {
      const { n, same } = samePlace(phase, stops, s.phases, s.trip.stops);
      at = same ? { ...pos, n } : { n };
    }
    anchor(at, playing);
    push();
    emit();
    return useFonts();
  };
  s.chooseTrain = (rec, date) =>
    s.change(() => {
      state.source = 'real';
      state.train = { n: rec.n, date };
    }, { at: { n: 0 } });
  /** 換車型。這班車不是這個車型跑的，就換成現在正在跑的一班。 */
  s.setType = (type, keep) => {
    const fits = keep || state.source === 'custom' || classesOf(displayOf(type)).includes(s.record.c);
    return s.change(() => {
      state.type = type;
      if (!fits) state.train = null;
    }, fits ? {} : { at: 'running' });
  };
  const leaveLive = () => {
    if (state.speed === 'live') state.speed = 'digest';
  };
  s.goto = (n, ms = 0, on) => {
    n = Math.max(0, Math.min(s.phases.length - 1, n));
    return s.change(leaveLive, { at: { n, k: Math.min(0.999, ms / lengthOf(n)), ms }, on });
  };
  s.seek = (sec) => {
    const { n, k } = positionOf(s.phases, sec);
    return s.change(leaveLive, { at: { n, k, ms: k * lengthOf(n) } });
  };
  /** 播放或暫停。系統設定減少動態時，畫面一開始是凍結的，按了才動。 */
  s.play = (on) => {
    const pos = s.position();
    s.frozenAt = null;
    return s.change(on ? null : leaveLive, { at: pos, on });
  };
  s.freeze = () => (s.frozenAt = clock());
  s.reset = () => {
    const fresh = clean(null);
    return s.change(() => COMMON.forEach((key) => (state[key] = fresh[key])));
  };

  /** 正在行駛的位置；整班都還沒開就回起站 */
  function runningPosition() {
    const from = s.record && runningNow(s.record) ? livePosition(s.phases, taipeiSec(clock())).n : 0;
    const n = s.phases.findIndex((p, i) => i >= from && p.kind === 'run');
    return { n: Math.max(0, n) };
  }

  // ---- 啟動 ----

  /** 其他視窗改了設定：照單全收，不再往外傳 */
  s.adopt = () => {
    resolve();
    if (!state.play || state.play.n >= s.phases.length) anchor(runningPosition(), true);
    emit();
    return useFonts();
  };
  s.start = async () => {
    // 上次由系統代選的車已經收班，就再選一班
    if (state.source === 'real' && state.train?.auto) {
      const rec = state.train.date === s.today() && recordOf(state.train);
      if (!rec || !runningNow(rec)) state.train = null;
    }
    if (state.source === 'real' && !state.train) state.play = null;
    const settled = state.play;
    await s.adopt();
    if (state.play !== settled) push();
  };

  return s;
}

/** 站名清單，給輸入欄提示用 */
export const stationNames = (session) => session.stationList.filter((x) => session.graph.has(x.code)).map((x) => nameOf(x).zh);
