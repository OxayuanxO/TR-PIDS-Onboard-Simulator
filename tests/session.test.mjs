import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, DEFAULTS } from '../js/store.js';
import { positionAt } from '../js/engine/playback.js';
import { createSession } from '../js/session.js';
import { findTrains } from '../js/control/trains.js';
import { codeOf, fontsFor, stationList, timetable } from './helpers.mjs';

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
  const s = clean(old);
  assert.equal(s.type, 'EMU800');
  assert.equal(s.car.EMU900, 3);
  assert.equal(s.speed, '10');
  assert.equal(s.delay, 0); // 型別不對
  assert.deepEqual(s.doors, {});
  assert.deepEqual([s.custom.from, s.custom.cls, s.custom.skips], ['竹南', '1131', []]);
  assert.equal(s.play, null);
  assert.ok(!('多的' in s));
  assert.deepEqual(clean('壞掉'), DEFAULTS);
  assert.equal(clean({ play: { n: 1 } }).play, null);
});

test('播放位置：往前走、跨階段、跑完從頭、暫停時停住', () => {
  const len = [1000, 2000, 3000];
  const at = (now, play) => positionAt({ n: 0, k: 0, ms: 0, wall: 0, on: true, ...play }, 3, (n) => len[n], now);
  assert.deepEqual(at(500), { n: 0, k: 0.5, ms: 500 });
  assert.deepEqual(at(1500), { n: 1, k: 0.25, ms: 500 });
  assert.deepEqual(at(6000), { n: 0, k: 0, ms: 0 });
  assert.deepEqual(at(6000 * 1000 + 3300), { n: 2, k: 0.1, ms: 300 });
  assert.deepEqual(at(1500, { n: 2, k: 0.5, ms: 9000 }), { n: 0, k: 0, ms: 0 });
  assert.deepEqual(at(700, { n: 2, k: 0.5, ms: 9000 }).ms, 9700);
  assert.deepEqual(at(9999, { n: 1, k: 0.5, on: false }), { n: 1, k: 0.5, ms: 9999 });
  assert.equal(at(-500).k, 0); // 時鐘被往回調
});

test('第一次打開：選一班現在正在跑的車，從行駛中開始，並寫進共用設定', async () => {
  const { s, state, sent } = await open();
  assert.ok(state.train.auto);
  assert.equal(place(s)[0], 'run');
  const now = 12 * 3600;
  assert.ok(s.trip.stops[0].dep <= now && s.trip.stops.at(-1).arr > now);
  assert.equal(sent.length, 1);
});

test('兩個視窗各自計算，播放位置完全相同', async () => {
  const time = { now: NOON };
  const a = await open({}, time);
  time.now += 95_000;
  const b = await open(a.sent.at(-1), time);
  assert.equal(b.sent.length, 0, '後開的視窗不該改動設定');
  for (const step of [0, 1234, 60_000, 3_600_000, 9 * 3_600_000]) {
    time.now += step;
    assert.deepEqual(b.s.position(), a.s.position());
  }
});

test('後台的改動傳到前台：換車型、選車次、暫停', async () => {
  const time = { now: NOON };
  const back = await open({}, time);
  const front = await open(back.sent.at(-1), time);
  const sync = async () => {
    Object.assign(front.state, clean(back.sent.at(-1)));
    await front.s.adopt();
  };
  await back.s.setType('EMU3000');
  await sync();
  assert.equal(front.s.display.type, 'EMU3000');
  assert.equal(front.s.trip.number, back.s.trip.number);
  assert.ok(front.s.fonts);

  await back.s.chooseTrain(timetable.trains.find((r) => r.n === '285'), '20261222');
  await sync();
  assert.deepEqual(place(front.s), place(back.s));
  assert.equal(place(front.s)[0], 'origin');

  await back.s.play(false);
  await sync();
  const held = front.s.position();
  time.now += 600_000;
  assert.deepEqual([front.s.position().n, front.s.position().k], [held.n, held.k]);
  assert.equal(front.sent.length, 0, '前台收到改動不該再往外傳');
});

test('改設定時留在原來的站與階段', async () => {
  const { s, time } = await open({ type: 'EMU800' });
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
  const { s, state } = await open({ source: 'custom', custom: { from: '新竹', to: '彰化', via: '大甲', time: '08:00', no: '1', cls: '1131', skips: [] } });
  assert.equal(s.trip.stops[0].zh, '新竹');
  assert.ok(s.path.includes(codeOf('大甲')));
  const i = s.trip.stops.findIndex((x) => x.zh === '大甲');
  await s.goto(s.phases.findIndex((p) => p.i === i && p.kind === 'approach'));
  await s.change((st) => (st.custom.skips = [codeOf('苑裡'), codeOf('通霄')]));
  assert.deepEqual(place(s), ['approach', '大甲']);
  assert.equal(s.planCustom({ ...state.custom, to: '不存在' }).field, 'to');
  assert.match(s.planCustom({ from: '台北', to: '臺北', via: '' }).error, /經由站/);
});

test('跟著現在時刻：依表定位置，拖動進度就離開這個模式', async () => {
  const { s, state, time } = await open({ speed: 'live' });
  const sec = 12 * 3600;
  const at = () => {
    const { n, k } = s.position();
    return s.phases[n].start + k * (s.phases[n].end - s.phases[n].start);
  };
  assert.ok(Math.abs(at() - sec) < 1);
  time.now += 300_000;
  assert.ok(Math.abs(at() - sec - 300) < 1);
  await s.goto(0);
  assert.equal(state.speed, 'digest');
  assert.equal(place(s)[0], 'origin');
});

test('減少動態：畫面凍結，按播放才從原處開始', async () => {
  const { s, time } = await open();
  s.freeze();
  const held = s.position();
  time.now += 50_000;
  assert.deepEqual(s.position(), held);
  assert.equal(s.playing(), false);
  await s.play(true);
  assert.deepEqual(s.position(), held);
  time.now += 100;
  assert.equal(s.position().ms, held.ms + 100);
});

test('代選的車收班後，下次打開會換一班；自己選的不會', async () => {
  const time = { now: NOON };
  const { sent } = await open({}, time);
  time.now += 24 * 3600e3;
  const next = await open(sent.at(-1), time);
  assert.equal(next.state.train.date, '20261223');
  const mine = { type: 'EMU3000', train: { n: '285', date: '20261222' } };
  const kept = await open(mine, time);
  assert.equal(kept.s.trip.number, '285');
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
});
