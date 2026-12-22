import { Matrix } from './led/matrix.js';
import { Painter } from './led/painter.js';
import { loadFonts } from './led/font.js';
import { DISPLAYS, displayOf, pageAt, renderFrame, versionOf } from './displays/registry.js';
import { doorLamp, EVIDENCE, movesLeft, nameOf, transfersOf } from './displays/common.js';
import { SEATS } from './displays/emu3000.js';
import { SCENES } from './scenes.js';
import { buildPhases, hhmm, phaseIndexAt, SERVICES, tripFromRecord } from './engine/trip.js';
import { buildCustomStops, buildGraph, findRoute, SPEED_FACTOR } from './engine/route.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

// ---- 設定 ---------------------------------------------------------------

const KEY = 'tr-pids-v1';
const DEFAULTS = {
  type: 'EMU900',
  version: {},
  car: { EMU900: 7, EMU3000: 5, EMU800: 8 },
  side: 'L',
  seat: 'reserved',
  delay: 0,
  message: '',
  scroll: 1,
  pace: 1,
  approach: 60,
  speed: 'digest',
  source: 'real',
  doorDefault: 'L',
  doors: {},
  custom: { from: '新竹', to: '花蓮', via: '', time: '08:00', no: '8888', cls: '1131', skips: [] },
};
const fresh = () => structuredClone(DEFAULTS);
function load() {
  const s = fresh();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) ?? {};
    for (const k of Object.keys(s)) if (typeof saved[k] === typeof s[k]) s[k] = Array.isArray(s[k]) || typeof s[k] !== 'object' ? saved[k] : { ...s[k], ...saved[k] };
  } catch {
    /* 沒有儲存空間就用預設 */
  }
  if (s.speed === 'live') s.speed = 'digest';
  return s;
}
const state = load();
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* 同上 */
    }
  }, 300);
}

// ---- 台灣時間 -----------------------------------------------------------

const taipei = () => new Date(Date.now() + 8 * 3600e3);
const taipeiSec = () => (Date.now() / 1000 + 8 * 3600) % 86400;
const taipeiDate = () => taipei().toISOString().slice(0, 10);

// ---- 執行狀態 -----------------------------------------------------------

let data; // { dates, trains, segments }
let stations; // Map code → { code, zh, en }
let graph;
let major; // 大站
let trip;
let fonts;
let display;
let version;
let matrix;
let painter;
let mini; // 捲動後固定在頂端的小顯示器
let scene;
let phases = [];
let phaseNo = -1;
let pages = [];
let t = 0; // 模擬時刻（秒）
let phaseMs = 0; // 進入本階段後的播放毫秒
let anim = 0; // 動畫時鐘
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let playing = !reduced;
let animate = !reduced;
let customPath = [];

const cfg = () => ({
  car: state.car[state.type],
  side: display.service === 'commuter' ? state.side : 'L',
  seat: state.seat,
  delay: state.delay,
  message: state.message,
  scroll: state.scroll,
});
const context = (phase, time = t) => ({ trip, phase, cfg: cfg(), fonts, clock: hhmm(time) });
const paced = (list) => list.map((p) => (p.fixed ? p : { ...p, ms: p.ms * state.pace }));

// ---- 行程 ---------------------------------------------------------------

const adjacent = (a, b) => graph.get(a)?.has(b) ?? false;
const doorOf = (code) => state.doors[code] ?? state.doorDefault;

function setTrip(next, { at } = {}) {
  next.stops.forEach((s) => (s.door = doorOf(s.code)));
  next.allStops = next.stops.every((s, i) => i === 0 || adjacent(next.stops[i - 1].code, s.code));
  trip = version.patch ? version.patch(next) : next;
  trip.base = next;
  rebuildPhases();
  goto(at ?? 0);
  renderStops();
  renderGallery();
}

function rebuildPhases() {
  phases = buildPhases(trip, { delay: state.delay * 60, lengths: { approach: state.approach } });
  $('seek').min = phases[0].start;
  $('seek').max = phases.at(-1).end - 1;
}

/** 重新套用設定，但留在原來的車站與階段 */
function refresh() {
  if (!trip) return;
  const old = phases[phaseNo] ?? phases[0];
  const k = (t - old.start) / (old.end - old.start);
  setTripDoors();
  rebuildPhases();
  let n = phases.findIndex((p) => p.kind === old.kind && p.i === old.i);
  if (n < 0) n = 0;
  t = phases[n].start + k * (phases[n].end - phases[n].start);
  phaseNo = -1;
  const keep = phaseMs;
  sync();
  phaseMs = keep;
  renderGallery();
}
const setTripDoors = () => trip.stops.forEach((s) => (s.door = doorOf(s.code)));

function goto(n, ms = 0) {
  n = Math.max(0, Math.min(phases.length - 1, n));
  t = phases[n].start + 0.01;
  phaseNo = -1;
  sync();
  phaseMs = ms;
}

const PHASE_TEXT = {
  origin: (n) => `${n}，待發`,
  depart: (n) => `起步，往${n}`,
  run: (n) => `行駛中，下一站${n}`,
  approach: (n) => `接近${n}`,
  stop: (n) => `停靠${n}`,
  terminal: (n) => `終點${n}`,
};

/** 時刻變了：需要時切換階段 */
function sync() {
  const n = phaseIndexAt(phases, t);
  if (n === phaseNo) return;
  phaseNo = n;
  phaseMs = 0;
  const phase = phases[n];
  pages = paced(version.plan(context(phase)));
  $('phase').textContent = PHASE_TEXT[phase.kind](nameOf(trip.stops[phase.i]).zh);
  markStops();
}

function advance(dt) {
  const end = phases.at(-1).end;
  if (state.speed === 'live') {
    t = taipeiSec();
    if (t < phases[0].start && t + 86400 < end) t += 86400;
    t = Math.max(phases[0].start, Math.min(end - 0.01, t));
    return;
  }
  let rate = Number(state.speed);
  if (state.speed === 'digest') {
    const p = phases[phaseNo];
    const total = pages.reduce((s, x) => s + x.ms, 0) / 1000;
    rate = Math.max(1, (p.end - p.start) / total);
  }
  t += (dt / 1000) * rate;
  if (t >= end) {
    t = end - 0.01;
    setPlaying(false);
  }
}

// ---- 每一格 -------------------------------------------------------------

let last = 0;
let shownPage = null;
let shownLamp = null;
let shownClock = '';
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(now - last, 250);
  if (dt < 24) return; // 約 30–40 fps 就夠
  last = now;
  if (!trip || !fonts) return;
  if (playing) advance(dt);
  sync();
  if (animate) {
    anim += dt;
    phaseMs += dt;
  }
  draw();
}

function draw() {
  const ctx = context(phases[phaseNo]);
  const page = renderFrame(matrix, display, ctx, pages, phaseMs, anim);
  painter.paint();
  if (!$('mini').hidden) mini.paint();
  const lamp = display.service === 'commuter' && doorLamp(ctx, anim);
  if (lamp !== shownLamp) $('stage').dataset.lamp = (shownLamp = lamp) ? 'on' : 'off';
  if (page !== shownPage) showPage((shownPage = page));
  if (ctx.clock !== shownClock) $('clock').textContent = shownClock = ctx.clock;
  if (document.activeElement !== $('seek') || playing) $('seek').value = t;
}

function showPage(page) {
  $('page').textContent = `${page.label}畫面`;
  const [name, about] = EVIDENCE[page.ev];
  $('ev').textContent = `依據：${name}`;
  $('ev-note').textContent = page.note ? `${about}。${page.note}` : `${about}。`;
}

function setPlaying(on) {
  playing = on;
  if (on) animate = true;
  $('play').textContent = on ? '暫停' : '播放';
}

// ---- 車型與版面 ---------------------------------------------------------

async function setType(type, keepTrip = true) {
  state.type = type;
  display = displayOf(type);
  version = versionOf(display, state.version[type]);
  for (const b of $('types').children) b.setAttribute('aria-pressed', b.dataset.type === type);
  $('ver').replaceChildren(...display.versions.map((v) => el('option', { value: v.id, textContent: v.name, selected: v === version })));
  $('ver').disabled = display.versions.length < 2;
  $('car').replaceChildren(
    ...Array.from({ length: display.cars }, (_, i) => el('option', { value: i + 1, textContent: `${i + 1} 車`, selected: i + 1 === state.car[type] })),
  );
  $('side-wrap').hidden = display.service !== 'commuter';
  $('seat-wrap').hidden = type !== 'EMU3000';
  $('class-hint').textContent =
    display.service === 'commuter'
      ? `官方時刻表只寫「區間車」，沒有註明用哪一型車，所以每班區間車都能套用 ${type}。`
      : '列出官方資料中由 EMU3000 行駛的自強號。';
  save();

  fonts = null;
  const want = type;
  try {
    const loaded = await loadFonts(display.fonts);
    if (state.type !== want) return; // 載入途中又換了車型
    fonts = loaded;
  } catch (err) {
    fail(`字型載入失敗：${err.message}。請確認網路後重新整理頁面。`);
    return;
  }
  matrix = new Matrix(display.panel.w, display.panel.h);
  painter = new Painter($('led'), matrix, display.panel.look);
  mini = new Painter($('led-mini'), matrix, display.panel.look);
  layout();
  renderTrains();
  if (keepTrip && trip && fits(trip.carClass)) setTrip(trip.base, { at: phaseNo });
  else if (!trip || state.source === 'real') pickDefault();
  else setTrip(trip.base, { at: phaseNo });
}

const fits = (cls) => state.source === 'custom' || $('any').checked || classesOf(display).includes(cls);
const classesOf = (d) => (d.service === 'commuter' ? ['1131', '1132'] : ['110G', '110H', '110K', '110M']);

function layout() {
  if (!painter) return;
  const box = $('stage');
  const width = box.clientWidth;
  const { w, h } = display.panel;
  mini.resize(Math.min(width - 48, 600));
  const css = painter.resize(width < 760 ? width - 16 : Math.min(width * 0.72, 1500));
  const k = css / (w * 4);
  scene = SCENES[state.type](w * 4, h * 4, { car: state.car[state.type], left: movesLeft(cfg()) });
  const cinema = document.body.classList.contains('cinema');
  const height = cinema ? box.clientHeight : Math.max(240, Math.min(600, scene.height * k, Math.max(300, innerHeight * 0.6)));
  if (!cinema) box.style.height = `${height}px`;
  const top = cinema ? Math.min(800, (height / k) * 0.36) : Math.max(scene.top, 70 / k);
  const vw = width / k;
  $('scene').innerHTML = `<svg viewBox="${w * 2 - vw / 2} ${-top} ${vw} ${height / k}" preserveAspectRatio="none" aria-hidden="true">${scene.svg}</svg>`;
  $('led').style.top = `${top * k}px`;
}

// ---- 真實時刻表 ---------------------------------------------------------

const norm = (s) => s.trim().replaceAll('台', '臺').replace(/站$/, '');
const dayIndex = () => data.dates.indexOf($('date').value.replaceAll('-', ''));
const runsOn = (rec, day) => day >= 0 && (!rec.run || rec.run[day] === '1');

function matches() {
  const day = dayIndex();
  const words = $('q').value.split(/[\s,，、→>-]+/).filter(Boolean).map(norm);
  const classes = $('any').checked ? null : classesOf(display);
  const now = $('running').checked ? taipeiSec() / 30 : null;
  const out = [];
  for (const rec of data.trains) {
    if (!runsOn(rec, day) || (classes && !classes.includes(rec.c))) continue;
    if (now !== null) {
      const [a, b] = [rec.s[0][2], rec.s.at(-1)[1]];
      if (!((now >= a && now < b) || (now + 2880 >= a && now + 2880 < b))) continue;
    }
    let from = 0;
    const ok = words.every((word) => {
      if (/^\d/.test(word)) return rec.n.startsWith(word);
      const i = rec.s.findIndex(([code], k) => k >= from && stations.get(code).zh === word);
      if (i < 0) return false;
      from = i;
      return true;
    });
    if (!ok) continue;
    const first = words.find((word) => !/^\d/.test(word));
    const board = first ? rec.s.find(([code]) => stations.get(code).zh === first) : rec.s[0];
    out.push({ rec, time: board[2], board: first && board !== rec.s[0] ? stations.get(board[0]) : null });
  }
  return out.sort((a, b) => (a.time % 2880) - (b.time % 2880));
}

const LIMIT = 80;
function renderTrains() {
  if (!data) return;
  const list = matches();
  const name = (code) => nameOf(stations.get(code)).zh;
  $('trains').replaceChildren(
    ...list.slice(0, LIMIT).map(({ rec, time, board }) => {
      const b = el(
        'button',
        { type: 'button', onclick: () => chooseTrain(rec) },
        el('b', { textContent: rec.n }),
        el(
          'span',
          {},
          `${name(rec.s[0][0])}往${name(rec.s.at(-1)[0])}`,
          el('small', { textContent: `${SERVICES[rec.c]?.[0] ?? '列車'}，停 ${rec.s.length} 站${board ? `，${name(board.code)}開車時間` : ''}` }),
        ),
        el('time', { textContent: hhmm(time * 30) }),
      );
      b.setAttribute('aria-current', trip?.record === rec || trip?.base?.record === rec);
      return el('li', {}, b);
    }),
  );
  $('count').textContent = !list.length
    ? dayIndex() < 0
      ? `這一天沒有資料，可選 ${iso(data.dates[0])} 到 ${iso(data.dates.at(-1))}。`
      : '沒有符合的班次。換個車次、站名，或勾選「不限車種」。'
    : list.length > LIMIT
      ? `共 ${list.length} 班，先列出 ${LIMIT} 班。輸入車次或站名可縮小範圍。`
      : `共 ${list.length} 班。`;
}
const iso = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;

function chooseTrain(rec, at = 0) {
  state.source = 'real';
  customPath = [];
  const next = tripFromRecord(rec, (code) => stations.get(code));
  next.record = rec;
  setTrip(next, { at });
  renderTrains();
  save();
}

/** 開頁時挑一班現在正在跑的車，直接從行駛中開始 */
function pickDefault() {
  const day = dayIndex();
  const now = taipeiSec() / 30;
  const pool = data.trains.filter((r) => runsOn(r, day) && classesOf(display).includes(r.c));
  const running = pool.filter((r) => now >= r.s[0][2] && now < r.s.at(-1)[1] - 40);
  const best = (running.length ? running : pool).sort((a, b) => b.s.length - a.s.length)[0];
  if (!best) return;
  chooseTrain(best);
  const n = running.length ? phaseIndexAt(phases, taipeiSec()) : 0;
  const run = phases.findIndex((p, k) => k >= n && p.kind === 'run');
  goto(run < 0 ? 0 : run);
}

// ---- 自訂路線 -----------------------------------------------------------

const stationByName = (text) => {
  const name = norm(text);
  for (const s of stations.values()) if (s.zh === name && graph.has(s.code)) return s;
  return null;
};

function submitCustom(event) {
  event?.preventDefault();
  const c = state.custom;
  Object.assign(c, {
    from: $('c-from').value,
    to: $('c-to').value,
    via: $('c-via').value,
    time: $('c-time').value || '08:00',
    no: $('c-no').value.trim() || '8888',
    cls: $('c-class').value,
  });
  const error = (msg, id) => {
    $('c-error').textContent = msg;
    $('c-error').hidden = !msg;
    if (id) $(id).focus();
  };
  const points = [];
  for (const [key, id] of [['from', 'c-from'], ['via', 'c-via'], ['to', 'c-to']]) {
    if (key === 'via' && !c.via.trim()) continue;
    const s = stationByName(c[key]);
    if (!s) return error(c[key].trim() ? `找不到「${c[key].trim()}」站，請從清單選擇站名。` : '請填起站和終點站。', id);
    points.push(s.code);
  }
  const path = findRoute(graph, points);
  if (!path) return error(points[0] === points.at(-1) && points.length < 3 ? '起站和終點站相同時，請填一個經由站，例如環島經由台東。' : '這個走法會折返，換一個經由站試試。', 'c-via');
  error('');
  customPath = path;
  c.skips = c.skips.filter((code) => path.slice(1, -1).includes(code));
  applyCustom(0);
}

function applyCustom(at) {
  const c = state.custom;
  state.source = 'custom';
  const [h, m] = c.time.split(':').map(Number);
  const stopCodes = customPath.filter((code) => !c.skips.includes(code));
  const [service, serviceEn] = SERVICES[c.cls];
  const stops = buildCustomStops(graph, customPath, stopCodes, { depart: h * 3600 + m * 60, factor: SPEED_FACTOR[c.cls] });
  setTrip(
    { number: c.no, carClass: c.cls, service, serviceEn, line: 0, stops: stops.map((s) => ({ ...stations.get(s.code), ...s })) },
    { at },
  );
  renderTrains();
  save();
}

/** 改停靠站時留在同一站附近 */
function editStops(change) {
  const code = trip.stops[phases[phaseNo].i].code;
  const kind = phases[phaseNo].kind;
  change();
  applyCustom(0);
  const i = trip.stops.findIndex((s) => s.code === code);
  const n = phases.findIndex((p) => p.i === i && p.kind === kind);
  if (n > 0) goto(n);
}

// ---- 停靠站清單 ---------------------------------------------------------

function renderStops() {
  const custom = state.source === 'custom';
  const [a, b] = [trip.stops[0], trip.stops.at(-1)].map((s) => nameOf(s).zh);
  $('trip-title').textContent = `${trip.number} 次${trip.service}，${a}往${b}，停 ${trip.stops.length} 站`;
  $('custom-tools').hidden = !custom;
  const doors = display.service === 'commuter'; // 對號車的顯示器沒有開門側
  for (const id of ['doors', 'door-hint']) $(id).hidden = !doors;
  $('stops').classList.toggle('nodoor', !doors);
  const codes = custom ? customPath : trip.stops.map((s) => s.code);
  let cursor = 0; // 環島時起訖同站，不能用站碼反查，要依序對應
  $('stops').replaceChildren(
    ...codes.map((code, k) => {
      const i = trip.stops[cursor]?.code === code ? cursor++ : -1;
      const stop = trip.stops[i];
      const n = nameOf(stop ?? stations.get(code));
      const li = el('li', { className: stop ? '' : 'skip' });
      if (stop) li.dataset.i = i;
      const name = el('span', { className: 'name' });
      if (custom && k > 0 && k < codes.length - 1) {
        const box = el('input', { type: 'checkbox', checked: !!stop, ariaLabel: `${n.zh}停車` });
        box.onchange = () =>
          editStops(() => {
            state.custom.skips = box.checked ? state.custom.skips.filter((c) => c !== code) : [...state.custom.skips, code];
          });
        name.append(box);
      }
      name.append(
        el('button', { type: 'button', className: 'st', disabled: !stop, onclick: () => goto(phases.findIndex((p) => p.i === i && p.kind !== 'depart' && (p.kind === 'approach' || i === 0))) }, n.zh, el('small', { textContent: n.en })),
      );
      li.append(name);
      if (stop) {
        const door = el('button', { type: 'button', className: 'door', textContent: stop.door === 'L' ? '左' : '右' });
        door.setAttribute('aria-label', `${n.zh}開門側：${stop.door === 'L' ? '左' : '右'}`);
        door.onclick = () => {
          state.doors[code] = doorOf(code) === 'L' ? 'R' : 'L';
          refresh();
          renderStops();
          save();
        };
        li.append(el('time', { textContent: hhmm(i === 0 ? stop.dep : stop.arr) }));
        if (doors) li.append(door);
      }
      return li;
    }),
  );
  markStops();
}

function markStops() {
  const p = phases[phaseNo];
  if (!p) return;
  for (const li of $('stops').children) {
    if (li.dataset.i === undefined) continue;
    const i = Number(li.dataset.i);
    const here = i === p.i;
    li.classList.toggle('past', i < p.i);
    li.classList.toggle('here', here);
    if (here) {
      const box = $('stops');
      const y = li.offsetTop - box.offsetTop;
      if (y < box.scrollTop + 40 || y > box.scrollTop + box.clientHeight - 90) box.scrollTop = y - box.clientHeight / 3;
    }
  }
}

// ---- 所有畫面 -----------------------------------------------------------

let galleryTimer;
function renderGallery() {
  clearTimeout(galleryTimer);
  galleryTimer = setTimeout(() => {
    if (!fonts || !trip) return;
    $('about').textContent = `${display.type}，${display.size}。${version.about}`;
    // 挑一個有轉乘的中間站，才列得出最多種畫面
    const mid = trip.stops.findIndex((s, i) => i > 0 && i < trip.stops.length - 1 && transfersOf(s).length);
    const i = mid > 0 ? mid : 1;
    const seen = new Map();
    phases.forEach((phase, n) => {
      if (phase.i !== i && phase.kind !== 'origin' && phase.kind !== 'terminal') return;
      let from = 0;
      for (const page of paced(version.plan(context(phase, phase.start)))) {
        if (!seen.has(page.label)) seen.set(page.label, { page, phase, n, from });
        from += page.ms;
      }
    });
    const jobs = [];
    $('pages').replaceChildren(
      ...[...seen.values()].map(({ page, phase, n, from }) => {
        const canvas = el('canvas');
        jobs.push([canvas, page, phase]);
        const grade = el('i', { textContent: EVIDENCE[page.ev][0] });
        grade.dataset.ev = page.ev;
        return el(
          'li',
          {},
          el(
            'button',
            {
              type: 'button',
              onclick: () => {
                goto(n, from + 1);
                setPlaying(false);
                animate = true;
                $('stage').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
              },
            },
            el('span', { className: 'lcd' }, canvas),
            el('b', {}, page.label, grade),
            page.note ? el('small', { textContent: page.note }) : '',
          ),
        );
      }),
    );
    for (const [canvas, page, phase] of jobs) {
      const m = new Matrix(display.panel.w, display.panel.h);
      const p = new Painter(canvas, m, display.panel.look);
      p.resize(canvas.parentElement.clientWidth - 16);
      const ctx = context(phase, phase.start);
      page.draw(m, ctx, Math.min(page.ms * 0.5, page.fixed ? 4600 : 2500), 200);
      m.noClip();
      display.frame?.(m, ctx, 200);
      p.paint();
    }
  }, 60);
}

// ---- 事件 ---------------------------------------------------------------

function fail(msg) {
  $('loading').hidden = false;
  $('loading').classList.add('bad');
  $('loading').textContent = msg;
}

function fillForm() {
  $('seat').replaceChildren(...Object.entries(SEATS).map(([id, s]) => el('option', { value: id, textContent: s.ev === 'A' ? s.name : `${s.name}（英文是推測）`, selected: id === state.seat })));
  $('c-class').replaceChildren(...['1131', '1132', '110G', '1107', '1101', '1108', '1110', '1150'].map((c) => el('option', { value: c, textContent: SERVICES[c][0] + (c === '110G' ? '（3000 型）' : c === '1108' ? '（推拉式）' : ''), selected: c === state.custom.cls })));
  $(`side-${state.side.toLowerCase()}`).checked = true;
  for (const id of ['delay', 'message', 'scroll', 'pace', 'approach', 'speed']) $(id).value = state[id];
  const c = state.custom;
  for (const [id, v] of [['c-from', c.from], ['c-to', c.to], ['c-via', c.via], ['c-time', c.time], ['c-no', c.no]]) $(id).value = v;
}

function showTab(name) {
  for (const id of ['real', 'custom']) {
    $(id).hidden = id !== name;
    $(`tab-${id}`).setAttribute('aria-selected', id === name);
    $(`tab-${id}`).tabIndex = id === name ? 0 : -1;
  }
}

function bind() {
  $('types').onclick = (e) => {
    const b = e.target.closest('button');
    if (b && b.dataset.type !== state.type) setType(b.dataset.type);
  };
  $('ver').onchange = (e) => {
    state.version[state.type] = e.target.value;
    version = versionOf(display, e.target.value);
    setTrip(trip.base, { at: phaseNo });
    save();
  };
  $('play').onclick = () => {
    if (!playing && t >= phases.at(-1).end - 1) goto(0);
    setPlaying(!playing);
  };
  const step = (d) => {
    if (state.speed === 'live') $('speed').value = state.speed = 'digest';
    goto(phaseNo + d);
  };
  $('prev').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('seek').oninput = (e) => {
    if (state.speed === 'live') $('speed').value = state.speed = 'digest';
    t = Number(e.target.value);
    sync();
    if (!animate) draw();
  };
  $('speed').onchange = (e) => {
    state.speed = e.target.value;
    if (state.speed === 'live') setPlaying(true);
    save();
  };
  $('ev').onclick = () => {
    const note = $('ev-note');
    note.hidden = !note.hidden;
    $('ev').setAttribute('aria-expanded', !note.hidden);
  };
  $('full').onclick = async () => {
    const on = document.body.classList.toggle('cinema');
    $('full').textContent = on ? '離開放大' : '放大';
    try {
      if (on) await document.documentElement.requestFullscreen?.();
      else if (document.fullscreenElement) await document.exitFullscreen();
    } catch {
      /* 不支援全螢幕時，頁內放大仍然有效 */
    }
    layout();
  };
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && document.body.classList.contains('cinema')) $('full').click();
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input, select, textarea, button')) return;
    if (e.key === ' ') $('play').click();
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'Escape' && document.body.classList.contains('cinema')) $('full').click();
    else return;
    e.preventDefault();
  });

  for (const id of ['date', 'running', 'any']) $(id).onchange = renderTrains;
  $('q').oninput = renderTrains;
  $('tab-real').onclick = () => showTab('real');
  $('tab-custom').onclick = () => showTab('custom');
  document.querySelector('.tabs').onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const other = $('real').hidden ? 'real' : 'custom';
    showTab(other);
    $(`tab-${other}`).focus();
  };
  $('custom').onsubmit = submitCustom;
  $('c-swap').onclick = () => {
    [$('c-from').value, $('c-to').value] = [$('c-to').value, $('c-from').value];
  };
  $('s-all').onclick = () => editStops(() => (state.custom.skips = []));
  $('s-major').onclick = () => editStops(() => (state.custom.skips = customPath.slice(1, -1).filter((c) => !major.has(c))));
  $('doors').onclick = () => {
    const flip = (v) => (v === 'L' ? 'R' : 'L');
    state.doorDefault = flip(state.doorDefault);
    for (const k of Object.keys(state.doors)) state.doors[k] = flip(state.doors[k]);
    refresh();
    renderStops();
    save();
  };

  $('car').onchange = (e) => {
    state.car[state.type] = Number(e.target.value);
    layout();
    refresh();
    save();
  };
  for (const r of document.getElementsByName('side')) {
    r.onchange = () => {
      state.side = r.value;
      layout();
      refresh();
      save();
    };
  }
  const setting = (id, read) => {
    $(id).oninput = (e) => {
      const v = read(e.target);
      if (v === null) return;
      state[id] = v;
      refresh();
      save();
    };
  };
  const num = (input) => {
    const v = Number(input.value);
    return input.value === '' || !Number.isFinite(v) ? null : Math.min(Number(input.max), Math.max(Number(input.min), v));
  };
  for (const id of ['delay', 'scroll', 'pace', 'approach']) setting(id, num);
  setting('message', (i) => i.value);
  setting('seat', (i) => i.value);
  $('reset').onclick = () => {
    const d = fresh();
    for (const k of ['car', 'side', 'seat', 'delay', 'message', 'scroll', 'pace', 'approach', 'doorDefault', 'doors']) state[k] = d[k];
    fillForm();
    $('car').value = state.car[state.type];
    layout();
    refresh();
    renderStops();
    save();
  };

  $('mini').onclick = () => $('stage').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
  const seen = new IntersectionObserver(([e]) => ($('mini').hidden = e.isIntersecting), { rootMargin: '-90px 0px 0px' });
  seen.observe($('led'));

  let resizeTimer;
  const watch = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      layout();
      renderGallery();
    }, 80);
  });
  watch.observe(document.body);
}

async function start() {
  $('types').replaceChildren(
    ...DISPLAYS.map((d) => {
      const b = el('button', { type: 'button', textContent: d.type });
      b.dataset.type = d.type;
      return b;
    }),
  );
  fillForm();
  const get = async (name) => {
    const res = await fetch(new URL(`../data/${name}.json`, import.meta.url));
    if (!res.ok) throw new Error(`${name}.json（${res.status}）`);
    return res.json();
  };
  let list;
  try {
    const [tt, st] = await Promise.all([get('timetable'), get('stations')]);
    data = { ...tt.meta, segments: tt.segments, trains: tt.trains };
    list = st;
  } catch (err) {
    fail(`時刻表載入失敗：${err.message}。請確認網路後重新整理頁面。`);
    return;
  }
  stations = new Map(list.map((s) => [s.code, s]));
  graph = buildGraph(data.segments);
  const served = new Map();
  for (const rec of data.trains) {
    if (rec.c.startsWith('11') && !['1131', '1132', '1150'].includes(rec.c)) for (const [code] of rec.s) served.set(code, (served.get(code) ?? 0) + 1);
  }
  major = new Set([...served].filter(([, n]) => n >= 20).map(([code]) => code));
  $('stations').replaceChildren(...list.filter((s) => graph.has(s.code)).map((s) => el('option', { value: nameOf(s).zh })));

  const today = taipeiDate();
  const [first, final] = [iso(data.dates[0]), iso(data.dates.at(-1))];
  Object.assign($('date'), { min: first, max: final, value: today < first ? first : today > final ? final : today });
  $('source').textContent = `車站與時刻表：${data.source}，涵蓋 ${first} 到 ${final}。${today > final ? '資料已過期，顯示的是最後一天的班表。' : ''}`;

  bind();
  setPlaying(playing);
  showTab(state.source);
  const wasCustom = state.source === 'custom';
  await setType(state.type, false);
  if (!fonts) return;
  if (wasCustom) submitCustom();
  if (!trip) pickDefault();
  $('loading').hidden = true;
  requestAnimationFrame(frame);
}

start();
