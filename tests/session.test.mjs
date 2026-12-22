import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, DEFAULTS } from '../js/store.js';
import { boundsOf, manualPosition, reportedPosition, scheduledPosition } from '../js/engine/playback.js';
import { buildPhases } from '../js/engine/trip.js';
import { createSession, taipeiSec } from '../js/session.js';
import { DISPLAYS } from '../js/displays/registry.js';
import { findTrains } from '../js/control/trains.js';
import { statusOf } from '../js/control/status.js';
import { codeOf, fontsFor, stationList, surfacesOf, timetable } from './helpers.mjs';

const NOON = Date.parse('2026-12-22T12:00:00+08:00');

/** 一個視窗。peers 裡的視窗共用設定，模擬前台與後台 */
async function open(saved = {}, time = { now: NOON }) {
  const state = clean(saved);
  const sent = [];
  const s = createSession({ timetable, stationList, state, push: () => sent.push(structuredClone(state)), loadFonts: fontsFor, clock: () => time.now });
  await s.start();
  return { s, state, sent, time };
}
const place = (s) => {
  const { n } = s.position();
  const p = s.phases[n];
  return [p.kind, s.trip.stops[p.i].zh];
};

test('舊版存下的設定可以讀，壞掉的欄位換成預設', () => {
  const old = { type: 'EMU800', car: { EMU900: 3, EMU3000: 5, EMU800: 2 }, speed: '10', delay: '5', doors: null, source: 'custom', custom: { from: '竹南', to: '彰化' }, 多的: 1 };
  const s = clean({ ...old, play: { n: 4, k: 0.2, ms: 10, wall: 5, on: true } });
  assert.equal(s.type, 'EMU800');
  assert.equal(s.car.EMU900, 3);
  assert.equal(s.car.PP, DEFAULTS.car.PP); // 新車型補上預設
  assert.equal(s.mode, 'timetable'); // 舊版的播放速度不再使用
  assert.equal(s.play.n, 4);
  assert.equal(s.delay, 0); // 型別不對
  assert.deepEqual(s.doors, {});
  assert.deepEqual([s.custom.from, s.custom.cls, s.custom.skips], ['竹南', '1131', []]);
  assert.ok(!('多的' in s) && !('speed' in s));
  assert.deepEqual(clean('壞掉'), DEFAULTS);
  assert.deepEqual(['reserved', 'free', 'business'].map((seat) => clean({ seat }).box), ['auto', 'free', 'business']); // 座席框的舊欄位
  assert.equal(clean({ seat: 'free', box: 'auto' }).box, 'auto');
  assert.equal(clean({ play: { n: 1 }, mode: '亂寫', live: 3 }).play, null);
  assert.equal(clean({ mode: '亂寫' }).mode, 'timetable');
  assert.deepEqual([clean({}).mute, clean({ mute: null }).mute, clean({ mute: ['smoke'] }).mute], [[], [], ['smoke']]);
});

test('時刻表模式：照現在時刻走，班次還沒開或已收班就停在頭尾，畫面照常輪播', async () => {
  const { s, time } = await open();
  const now = 12 * 3600;
  assert.ok(s.state.train.auto);
  assert.ok(s.trip.stops[0].dep <= now && s.trip.stops.at(-1).arr > now, '第一次打開要選正在跑的車');
  const at = () => s.phases[s.position().n].start + s.position().ms / 1000;
  assert.ok(Math.abs(at() - now) < 1);
  time.now += 300_000;
  assert.ok(Math.abs(at() - now - 300) < 1);

  const early = timetable.trains.find((r) => r.s[0][2] > (18 * 3600) / 30 && !r.run);
  await s.chooseTrain(early, '20261222');
  assert.deepEqual([place(s)[0], s.service()], ['origin', 'before']);
  assert.match(statusOf(s).text, /才從.*開車/);
  const { ms } = s.position();
  time.now += 1000;
  assert.ok(Math.abs(s.position().ms - ms - 1000) < 1);
  const done = timetable.trains.find((r) => r.s.at(-1)[1] < (9 * 3600) / 30 && !r.run);
  await s.chooseTrain(done, '20261222');
  assert.deepEqual([place(s)[0], s.service()], ['terminal', 'after']);
});

test('時刻表模式：跨日班次在半夜仍接得上', () => {
  const stop = (arr, dep) => ({ code: String(arr), arr: arr * 3600, dep: dep * 3600 });
  const phases = buildPhases({ stops: [stop(23, 23), stop(24.5, 24.6), stop(25, 25)] });
  const kind = (h) => phases[scheduledPosition(phases, h * 3600).n].kind;
  assert.equal(kind(0.55), 'stop');
  assert.equal(kind(23.5), 'run');
  assert.equal(kind(12), 'origin');
});

test('手動模式：停站與行駛都會停住，過場自己接下去', () => {
  const kinds = ['origin', 'depart', 'run', 'approach', 'stop', 'depart', 'run', 'approach', 'terminal'];
  const phases = kinds.map((kind) => ({ kind }));
  const at = (now, n) => manualPosition({ n, ms: 0, wall: 0 }, phases, () => 4000, now);
  assert.deepEqual(at(9e6, 0), { n: 0, ms: 9e6 });
  assert.deepEqual(at(3999, 1), { n: 1, ms: 3999 });
  assert.deepEqual(at(5000, 1), { n: 2, ms: 1000 });
  assert.deepEqual(at(9e6, 4).n, 4);
  assert.deepEqual(at(9000, 7), { n: 8, ms: 5000 });
  assert.equal(at(-500, 1).ms, 0); // 時鐘被往回調
});

test('手動模式：一直按下一步會走完每一站，再回到起站', async () => {
  const { s, state, time } = await open({ type: 'PP', mode: 'manual', train: { n: '101', date: '20261222' } });
  const seen = [];
  const names = s.trip.stops.map((x) => x.zh);
  for (let i = 0; i < names.length * 2 - 1; i++) {
    const [kind, zh] = place(s);
    seen.push(kind === 'run' ? `→${zh}` : zh);
    s.advance();
    time.now += 60_000; // 過場播完
  }
  assert.deepEqual(seen, names.flatMap((n, i) => (i ? [`→${n}`, n] : [n])));
  assert.deepEqual(place(s), ['origin', names[0]]);

  s.advance();
  time.now += 60_000;
  s.advance();
  time.now += 60_000;
  assert.deepEqual(place(s), ['stop', names[1]]);
  s.back();
  assert.deepEqual(place(s), ['run', names[1]]);
  s.back();
  assert.deepEqual(place(s), ['origin', names[0]]);
  s.back();
  assert.deepEqual(place(s), ['origin', names[0]]);
  // 其他模式按了沒有作用
  await s.setMode('timetable');
  const before = JSON.stringify(state);
  s.advance();
  s.back();
  assert.equal(JSON.stringify(state), before);
});

test('手動模式：起步過場中就按，直接進站；切換模式會留在同一站', async () => {
  const { s } = await open({ type: 'PP', mode: 'manual', train: { n: '101', date: '20261222' } });
  s.advance();
  assert.equal(place(s)[0], 'depart');
  s.advance();
  assert.equal(place(s)[0], 'approach');
  await s.setMode('timetable');
  const live = place(s);
  await s.setMode('manual');
  assert.deepEqual(place(s), live);
});

test('兩個視窗各自計算，位置完全相同；後台的改動傳得到前台', async () => {
  const time = { now: NOON };
  const back = await open({}, time);
  time.now += 95_000;
  const front = await open(back.sent.at(-1), time);
  assert.equal(front.sent.length, 0, '後開的視窗不該改動設定');
  const sync = async () => {
    Object.assign(front.state, clean(back.sent.at(-1)));
    await front.s.adopt();
  };
  const same = () => assert.deepEqual(front.s.position(), back.s.position());
  same();
  await back.s.setType('EMU3000');
  await sync();
  assert.equal(front.s.trip.number, back.s.trip.number);
  assert.ok(front.s.fonts);
  same();
  await back.s.setMode('manual');
  back.s.advance();
  await sync();
  for (const step of [0, 1234, 60_000, 3_600_000]) {
    time.now += step;
    same();
  }
  assert.equal(front.sent.length, 0, '前台收到改動不該再往外傳');
});

test('改設定時留在原來的站與階段', async () => {
  const { s, time } = await open({ type: 'EMU800', mode: 'manual' });
  const n = s.phases.findIndex((p) => p.kind === 'stop' && p.i === 3);
  await s.goto(n, 500);
  const before = place(s);
  await s.change((st) => (st.delay = 20));
  assert.deepEqual(place(s), before);
  await s.setType('EMU900');
  assert.deepEqual(place(s), before);
  time.now += 1000;
  assert.equal(s.position().ms, 1500);
});

test('自訂路線：取消停靠後仍在同一站；找不到站名會說明是哪一欄', async () => {
  const { s, state } = await open({ mode: 'manual', source: 'custom', custom: { from: '新竹', to: '彰化', via: '大甲', time: '08:00', no: '1', cls: '1131', skips: [] } });
  assert.equal(s.trip.stops[0].zh, '新竹');
  assert.ok(s.path.includes(codeOf('大甲')));
  const i = s.trip.stops.findIndex((x) => x.zh === '大甲');
  await s.goto(s.phases.findIndex((p) => p.i === i && p.kind === 'approach'));
  await s.change((st) => (st.custom.skips = [codeOf('苑裡'), codeOf('通霄')]));
  assert.deepEqual(place(s), ['approach', '大甲']);
  assert.equal(s.planCustom({ ...state.custom, to: '不存在' }).field, 'to');
  assert.match(s.planCustom({ from: '台北', to: '臺北', via: '' }).error, /經由站/);
  await s.setType('CK');
  assert.equal(s.trip.service, '莒光號'); // 車種跟著車型換
});

test('減少動態：畫面凍結，按下一步直接到定點，不播過場', async () => {
  const { s, time } = await open({ mode: 'manual' });
  s.freeze();
  const held = s.position();
  time.now += 50_000;
  assert.deepEqual(s.position(), held);
  s.advance();
  assert.equal(place(s)[0], 'run');
  time.now += 50_000;
  assert.equal(place(s)[0], 'run');
  s.advance();
  assert.equal(place(s)[0], 'stop');
  s.unfreeze();
  time.now += 100;
  assert.ok(s.position().ms >= 100);
});

test('代選的車收班後會換一班；自己選的不會', async () => {
  const time = { now: NOON };
  const { s, state, sent } = await open({}, time);
  const first = s.trip.number;
  s.tick();
  assert.equal(s.trip.number, first);
  time.now += 10 * 3600e3;
  s.tick();
  assert.notEqual(s.trip.number, first);
  const count = sent.length;
  s.tick();
  assert.equal(sent.length, count, '沒有更好的選擇就不要一直換');
  time.now = NOON + 24 * 3600e3;
  assert.equal((await open(state, time)).state.train.date, '20261223');
  const kept = await open({ type: 'EMU3000', train: { n: '285', date: '20261222' } }, time);
  kept.s.tick();
  assert.equal(kept.s.trip.number, '285');
});

test('每個車型都能自動選到這個車型的班次，並且畫得出來', async () => {
  for (const d of DISPLAYS) {
    const { s } = await open({ type: d.type });
    assert.ok(d.classes.includes(s.record.c), d.type);
    const { page } = s.render(surfacesOf(s.unit));
    assert.ok(page.label);
  }
});

test('半點報時：插播完回到原來的輪播', async () => {
  const time = { now: NOON - 2000 };
  const { s } = await open({ type: 'TEMU1000' }, time);
  const label = () => s.render(surfacesOf(s.unit)).page.label;
  assert.notEqual(label(), '報時');
  time.now += 3000;
  assert.equal(label(), '報時');
  time.now += 10_000;
  assert.notEqual(label(), '報時');
});

test('班次搜尋：車次、依序的停靠站、只看行駛中、車種', async () => {
  const { s } = await open({ type: 'EMU3000' });
  const find = (o) => findTrains(s, { date: '20261222', query: '', any: false, running: false, now: NOON, ...o });
  assert.ok(find().every(({ rec }) => /^110[GHKM]$/.test(rec.c)));
  assert.ok(find({ query: '285' }).some(({ rec }) => rec.n === '285'));
  const down = find({ query: '台北 高雄', any: true });
  assert.ok(down.length);
  for (const { rec, time } of down) {
    const at = (zh) => rec.s.findIndex(([code]) => code === codeOf(zh));
    assert.ok(at('臺北') < at('高雄'));
    assert.equal(time, rec.s[at('臺北')][2]);
  }
  const running = find({ running: true });
  assert.ok(running.length > 0 && running.length < find().length);
  assert.equal(find({ date: '19990101' }).length, 0);
  await s.setType('CK');
  assert.equal(find().length, 7); // 莒光號每天剩 7 班
});

test('TDX 回報 → 階段範圍：停靠站、通過站、環島重複站', () => {
  const stops = ['A', 'C', 'E', 'A'].map((code, i) => ({ code, arr: i * 1000, dep: i * 1000 + (i < 3 ? 60 : 0) }));
  const phases = buildPhases({ stops });
  const between = { 1: ['B'], 2: ['D'], 3: ['F'] };
  const opt = { same: (code, stop) => code === stop.code, passes: (i) => between[i], guess: 0 };
  const kinds = (code, status, guess = 0) => {
    const b = boundsOf({ code, status }, phases, stops, { ...opt, guess });
    return b && [b.lo, b.hi].map((n) => `${phases[n].kind}${phases[n].i}`);
  };
  assert.deepEqual(kinds('C', 2), ['depart2', 'stop2']);
  assert.deepEqual(kinds('C', 1), ['stop1', 'stop1']);
  assert.deepEqual(kinds('C', 0), ['approach1', 'stop1']);
  assert.deepEqual(kinds('D', 2), ['run2', 'stop2']);
  assert.deepEqual(kinds('A', 2), ['depart1', 'stop1']);
  assert.deepEqual(kinds('A', 0, phases.length - 1), ['approach3', 'terminal3']);
  assert.equal(kinds('Z', 2), null);
  // 時刻推估跑太前面或太後面，都拉回回報的範圍
  const b = boundsOf({ code: 'C', status: 2 }, phases, stops, opt);
  assert.deepEqual(reportedPosition(phases, b, 500, 70), { n: b.lo, ms: 70 });
  assert.equal(reportedPosition(phases, b, 2900, 0).n, b.hi);
  assert.equal(phases[reportedPosition(phases, b, 1500, 0).n].kind, 'run');
});
