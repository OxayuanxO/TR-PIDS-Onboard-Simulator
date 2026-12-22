// 模擬的核心：由設定推出車型、行程、階段與目前位置。不碰畫面。
//
// 前台和後台都只問這裡「現在該顯示什麼」；要改設定一律走 change()。

import { displayOf, renderFrame, unitOf, versionOf } from './displays/registry.js';
import { buildPhases, hhmm, SERVICES, tripFromRecord } from './engine/trip.js';
import { buildCustomStops, buildGraph, findRoute, legKm, SPEED_FACTOR } from './engine/route.js';
import * as playback from './engine/playback.js';
import { nameOf } from './displays/common.js';
import { clean } from './store.js';

export const taipeiSec = (now = Date.now()) => (now / 1000 + 8 * 3600) % 86400;
export const taipeiDate = (now = Date.now()) => new Date(now + 8 * 3600e3).toISOString().slice(0, 10).replaceAll('-', '');
export const isoDate = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
export const norm = (s) => s.trim().replaceAll('台', '臺').replace(/站$/, '');

const COMMON = ['car', 'side', 'box', 'delay', 'message', 'mute', 'scroll', 'pace', 'approach', 'doorDefault', 'doors'];
const STALE = 30 * 60_000; // TDX 回報超過這麼久就不採用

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

  s.now = () => s.frozenAt ?? clock();
  /** 台灣現在時刻，當天 0 時起的秒數 */
  const sec = () => taipeiSec(s.now());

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

  /** 挑一班現在正在跑的車，停最多站的優先；都沒有就挑最快要開的 */
  function autoTrain() {
    const date = s.today();
    const now = taipeiSec(clock()) / 30;
    const pool = timetable.trains.filter((r) => s.runsOn(r, date) && displayOf(state.type).classes.includes(r.c));
    const running = pool.filter((r) => now >= r.s[0][2] && now < r.s.at(-1)[1] - 40);
    const wait = (r) => (r.s[0][2] - now + 2880) % 2880;
    const best = running.sort((a, b) => b.s.length - a.s.length)[0] ?? pool.sort((a, b) => wait(a) - wait(b))[0];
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

  // ---- TDX 即時位置 ----

  /** 目前可用的回報；沒有、過期、不是這班車都算沒有 */
  function report() {
    const { mode, live } = state;
    if (mode !== 'tdx' || state.source !== 'real' || !live?.report || live.no !== s.trip.number) return null;
    return clock() - live.report.updated < STALE ? live.report : null;
  }

  /** 兩個停靠站之間經過哪些站。環島班次第二次到臺北用的是另一個站碼，所以比對站名 */
  function locate(r) {
    const { stops } = s.trip;
    return playback.boundsOf(r, s.phases, stops, {
      same: (code, stop) => (stations.get(code)?.zh ?? r.name) === stop.zh || code === stop.code,
      passes: (i) => findRoute(graph, [stops[i - 1].code, stops[i].code])?.slice(1, -1) ?? [],
      guess: playback.scheduledPosition(s.phases, sec()).n,
    });
  }

  // ---- 設定 → 行程與階段 ----

  s.doorOf = (code) => state.doors[code] ?? state.doorDefault;
  let memo = new Map();
  let bounds;
  function resolve() {
    s.display = displayOf(state.type);
    s.version = versionOf(s.display, state.version[state.type]);
    s.unit = unitOf(s.display, s.version);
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
    s.live = report();
    s.phases = buildPhases(s.trip, { delay: delay() * 60, lengths: { approach: state.approach } });
    bounds = s.live && locate(s.live);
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

  const delay = () => (state.mode === 'tdx' ? s.live?.delay ?? 0 : state.delay);
  s.cfg = () => ({
    car: state.car[s.display.type],
    side: s.display.facing ? state.side : 'L',
    box: state.box,
    delay: delay(),
    message: state.message,
    mute: state.mute,
    scroll: state.scroll,
  });
  /** 行駛中的時速，由沿線里程和表定時刻推估。途中較快、起停較慢，所以比平均高一些 */
  const speeds = new Map();
  function kmh({ kind, i }) {
    if (kind !== 'run') return null;
    const [a, b] = [s.trip.stops[i - 1], s.trip.stops[i]];
    const key = `${a.code}-${b.code}-${b.arr - a.dep}`;
    if (!speeds.has(key)) speeds.set(key, Math.round(Math.min(125, (legKm(graph, stations, a.code, b.code) / (b.arr - a.dep)) * 3600 * 1.15)));
    return speeds.get(key);
  }
  s.context = (phase) => ({ trip: s.trip, phase, cfg: s.cfg(), fonts: s.fonts, clock: hhmm(sec()), kmh: kmh(phase) });
  s.pagesOf = (n) => {
    if (!memo.has(n)) {
      const list = s.version.plan(s.context(s.phases[n]));
      memo.set(n, list.map((p) => (p.fixed ? p : { ...p, ms: p.ms * state.pace })));
    }
    return memo.get(n);
  };
  const lengthOf = (n) => s.pagesOf(n).reduce((sum, p) => sum + p.ms, 0);

  /** @returns {{ n, ms }} */
  s.position = () => {
    if (state.mode === 'manual') return s.fonts ? playback.manualPosition(state.play, s.phases, lengthOf, s.now()) : state.play;
    if (s.live) return playback.reportedPosition(s.phases, bounds, sec(), s.now() - state.live.got);
    return playback.scheduledPosition(s.phases, sec());
  };
  /** before 還沒開、running 行駛中、after 已收班 */
  s.service = () => playback.serviceState(s.phases, sec());

  /** 把現在這一格畫出來 */
  s.render = (surfaces) => {
    const pos = s.position();
    const phase = s.phases[pos.n];
    const ctx = s.context(phase);
    const anim = s.now() % 3600e3;
    const alert = s.version.alert;
    const into = alert ? (sec() % alert.every) * 1000 : Infinity;
    const [pages, ms] = alert && into < alert.page.ms ? [[alert.page], into] : [s.pagesOf(pos.n), s.version.free ? s.now() : pos.ms];
    const page = renderFrame(surfaces, s.display, ctx, pages, ms, anim);
    return { pos, phase, ctx, page };
  };

  // ---- 修改 ----

  const anchor = ({ n, ms = 0 }) => (state.play = { n, ms, wall: clock() });

  /**
   * 改設定。手動模式改完預設留在原來的車站與階段，也可以用 at 指定去哪裡。
   * @param at { n, ms? }
   */
  s.change = (fn, { at } = {}) => {
    const pos = s.position();
    const [phase, stops] = [s.phases[pos.n], s.trip.stops];
    fn?.(state);
    resolve();
    if (state.mode === 'manual') {
      const found = playback.samePlace(phase, stops, s.phases, s.trip.stops);
      anchor(at ?? { n: found.n, ms: found.same ? pos.ms : 0 });
    }
    push();
    emit();
    return useFonts();
  };
  s.setMode = (mode) => s.change(() => (state.mode = mode));
  s.chooseTrain = (rec, date) =>
    s.change(() => {
      state.source = 'real';
      state.train = { n: rec.n, date };
    }, { at: { n: 0 } });
  /** 換車型。這班車不是這個車型跑的，就換成現在正在跑的一班。 */
  s.setType = (type, keep) => {
    const { classes } = displayOf(type);
    const fits = keep || state.source === 'custom' || classes.includes(s.record.c);
    return s.change(() => {
      state.type = type;
      if (!fits) state.train = null;
      if (state.source === 'custom' && !classes.includes(state.custom.cls)) state.custom.cls = classes[0];
    }, fits ? {} : { at: { n: 0 } });
  };

  // ---- 手動模式 ----

  /** 跳到某個階段，並改用手動模式 */
  s.goto = (n, ms = 0) => s.change(() => (state.mode = 'manual'), { at: { n, ms } });
  /** 按下去會發生什麼事：{ n, kind, stop } */
  s.upcoming = () => {
    const n = playback.nextStep(s.phases, s.position().n);
    return { n, kind: s.phases[n].kind, stop: s.trip.stops[s.phases[n].i] };
  };
  s.advance = () => {
    if (state.mode !== 'manual') return;
    let { n } = s.upcoming();
    if (s.frozenAt !== null) {
      // 減少動態時不播過場，直接到定點
      if (s.phases[n].kind === 'depart' || s.phases[n].kind === 'approach') n++;
      s.frozenAt = clock();
    }
    s.goto(n, s.frozenAt !== null ? 2500 : 0); // 有些頁的字從右邊捲進來，凍結時直接看停好的樣子
  };
  s.back = () => {
    if (state.mode === 'manual') s.goto(playback.previousStep(s.phases, s.position().n));
  };

  // ---- 其他 ----

  /** 系統設定減少動態時，畫面一開始是凍結的，按了才動 */
  s.freeze = () => (s.frozenAt = clock());
  s.unfreeze = () => {
    s.frozenAt = null;
    emit();
  };
  s.reset = () => {
    const fresh = clean(null);
    return s.change(() => COMMON.forEach((key) => (state[key] = fresh[key])));
  };
  /** 系統代選的車收班了，就換下一班。畫面每隔一陣子呼叫一次 */
  s.tick = () => {
    if (state.mode === 'manual' || state.source !== 'real' || !state.train.auto || s.frozenAt !== null || s.service() === 'running') return;
    const next = autoTrain();
    if (next.n !== state.train.n || next.date !== state.train.date) s.change(() => (state.train = next));
  };

  // ---- 啟動 ----

  /** 其他視窗改了設定：照單全收，不再往外傳 */
  s.adopt = () => {
    resolve();
    if (state.mode === 'manual' && !(state.play?.n < s.phases.length)) anchor({ n: 0 });
    emit();
    return useFonts();
  };
  s.start = async () => {
    const before = JSON.stringify([state.train, state.play]);
    await s.adopt();
    s.tick();
    if (JSON.stringify([state.train, state.play]) !== before) push();
  };

  return s;
}

/** 站名清單，給輸入欄提示用 */
export const stationNames = (session) => session.stationList.filter((x) => session.graph.has(x.code)).map((x) => nameOf(x).zh);
