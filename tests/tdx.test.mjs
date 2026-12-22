// TDX 連線。用照官方 OpenAPI 欄位做的假伺服器測，沒有用真的金鑰連過。
import test from 'node:test';
import assert from 'node:assert/strict';
import { clean } from '../js/store.js';
import { createSession } from '../js/session.js';
import { createSync, createTdx, EVERY, pick } from '../js/tdx.js';
import { statusOf } from '../js/control/status.js';
import { codeOf, fontsFor, stationList, timetable } from './helpers.mjs';

const KEYS = { id: 'me', secret: 'very-secret' };
const reply = (status, body = {}) => ({ status, ok: status < 300, json: async () => body });

/** @param board (no) → TrainLiveBoards 的內容 */
function server({ board = () => [], login = () => 200, data = () => 200, time }) {
  const log = [];
  let issued = 0;
  const fetch = async (url, { method = 'GET', headers = {}, body }) => {
    log.push({ url, method, auth: headers.authorization, body: String(body ?? '') });
    if (url.includes('/token')) return reply(login(), { access_token: `t${++issued}`, expires_in: 86400 });
    const no = url.match(/TrainNo\/(\w+)/)[1];
    return reply(data(log), { UpdateTime: new Date(time.now).toISOString(), UpdateInterval: 30, TrainLiveBoards: board(no), Count: 1 });
  };
  return { fetch, log, data: () => log.filter((r) => r.url.includes('TrainLiveBoard')) };
}

async function open(saved, time, srv, keys = () => KEYS) {
  const state = clean({ mode: 'tdx', ...saved });
  const clock = () => time.now;
  const s = createSession({ timetable, stationList, state, push() {}, loadFonts: fontsFor, clock });
  await s.start();
  return { s, state, sync: createSync(s, { keys, locate: createTdx({ fetch: srv.fetch, clock }), clock }) };
}
const place = (s) => {
  const p = s.phases[s.position().n];
  return `${p.kind} ${s.trip.stops[p.i].zh}`;
};
const row = (no, zh, status, delay, at) => ({
  TrainNo: no,
  TrainTypeID: '1107',
  StationID: codeOf(zh),
  StationName: { Zh_tw: zh, En: '' },
  TrainStationStatus: status,
  DelayTime: delay,
  UpdateTime: new Date(at).toISOString(),
});

test('同步：依誤點往後推，並以回報的車站為準；每分鐘最多查一次', async () => {
  const rec = timetable.trains.find((r) => r.n === '271');
  const i = 3; // 第 4 個停靠站
  const [code, , dep] = rec.s[i];
  const zh = stationList.find((x) => x.code === code).zh;
  const midnight = Date.parse('2026-12-22T00:00:00+08:00');
  // 表定剛過第 4 站，實際誤點 12 分，還停在第 4 站
  const time = { now: midnight + dep * 30_000 + 90_000 };
  let rows = [row('271', zh, 1, 12, time.now - 20_000)];
  const srv = server({ time, board: () => rows });
  const { s, state, sync } = await open({ type: 'TEMU2000', train: { n: '271', date: '20261222' } }, time, srv);
  assert.notEqual(place(s), `stop ${zh}`);
  await sync.poll();
  assert.equal(place(s), `stop ${zh}`);
  assert.equal(s.cfg().delay, 12);
  assert.match(statusOf(s, true).text, /停在.*誤點 12 分/);

  await sync.poll();
  assert.equal(srv.data().length, 1, '一分鐘內不再查');
  time.now += EVERY + 1000;
  rows = [row('271', zh, 2, 12, time.now)];
  await sync.poll();
  assert.equal(srv.data().length, 2);
  assert.match(place(s), /^(depart|run) /);
  assert.notEqual(place(s).split(' ')[1], zh);
  assert.equal(srv.log.filter((r) => r.url.includes('/token')).length, 1, '登入一次就好');
  assert.ok(srv.data().every((r) => /^Bearer t1$/.test(r.auth) && !r.url.includes('very-secret')));
  assert.ok(!JSON.stringify(state).includes('very-secret'), '金鑰不能混進共用設定');

  // 太久沒有新回報就退回時刻表
  time.now += 40 * 60_000;
  await s.change(null);
  assert.equal(s.live, null);
  assert.match(statusOf(s, true).text, /太久沒有更新/);
});

test('通過站的回報也用得上', async () => {
  const rec = timetable.trains.find((r) => r.n === '217');
  const midnight = Date.parse('2026-12-22T00:00:00+08:00');
  const time = { now: midnight + rec.s[0][2] * 30_000 };
  const srv = server({ time, board: () => [row('217', '宜蘭', 2, 3, time.now)] });
  const { s, sync } = await open({ type: 'TEMU1000', train: { n: '217', date: '20261222' } }, time, srv);
  const stopsAt = rec.s.some(([c]) => c === codeOf('宜蘭'));
  await sync.poll();
  const phase = s.phases[s.position().n];
  const before = Number(codeOf('宜蘭'));
  assert.ok(phase.i > 0 && Number(s.trip.stops[phase.i].code) !== before, `${place(s)}（宜蘭${stopsAt ? '有停' : '通過'}）`);
});

test('金鑰不對就停下來等使用者改；其他錯誤隔一陣子再試', async () => {
  const time = { now: Date.parse('2026-12-22T12:00:00+08:00') };
  let status = 400;
  const srv = server({ time, login: () => status });
  const { s, state, sync } = await open({}, time, srv);
  await sync.poll();
  assert.equal(state.live.error, 'key');
  assert.match(statusOf(s, true).text, /更改金鑰/);
  time.now += 3600_000;
  await sync.poll();
  assert.equal(srv.log.length, 1);
  status = 200;
  await sync.retry();
  assert.equal(state.live.error, null);
  assert.match(statusOf(s, true).text, /沒有這班車的位置/);
});

test('憑證過期會重新登入一次；查太快、沒權限、斷線各有說明', async () => {
  const time = { now: Date.parse('2026-12-22T12:00:00+08:00') };
  let answers = [401, 200];
  const srv = server({ time, data: () => answers.shift() });
  const { s, state, sync } = await open({}, time, srv);
  await sync.poll();
  assert.equal(state.live.error, null);
  assert.equal(srv.log.filter((r) => r.url.includes('/token')).length, 2);
  for (const [code, name, wait] of [[429, 'busy', 300_000], [403, 'quota', 1800_000], [500, 'server', EVERY]]) {
    answers = [code];
    time.now += 3600_000;
    await sync.poll();
    assert.equal(state.live.error, name);
    assert.ok(statusOf(s, true).bad);
    const n = srv.log.length;
    time.now += wait - 1000;
    await sync.poll();
    assert.equal(srv.log.length, n, `${name} 還不該重試`);
  }
  const off = await open({}, time, { fetch: () => Promise.reject(new TypeError('Failed to fetch')) });
  await off.sync.poll();
  assert.equal(off.state.live.error, 'network');
});

test('沒有金鑰、自訂路線、其他模式都不會連線', async () => {
  const time = { now: Date.parse('2026-12-22T12:00:00+08:00') };
  const srv = server({ time });
  const none = await open({}, time, srv, () => null);
  await none.sync.poll();
  assert.match(statusOf(none.s, false).text, /填入 TDX 金鑰/);
  const own = await open({ source: 'custom' }, time, srv);
  await own.sync.poll();
  assert.match(statusOf(own.s, true).text, /自訂路線沒有即時資料/);
  const plain = await open({ mode: 'timetable' }, time, srv);
  await plain.sync.poll();
  assert.equal(srv.log.length, 0);
});

test('兩個視窗同時開著時只有一個會查', async () => {
  const time = { now: Date.parse('2026-12-22T12:00:00+08:00') };
  const srv = server({ time });
  const a = await open({ train: { n: '1222', date: '20261222' } }, time, srv);
  await a.sync.poll();
  const b = await open(a.state, time, srv);
  await b.sync.poll();
  assert.equal(srv.data().length, 1);
});

test('取最新一筆，別班車和缺欄位的不採用', () => {
  const t = Date.parse('2026-12-22T12:00:00+08:00');
  const body = { TrainLiveBoards: [row('1', '板橋', 2, 0, t), row('1', '臺北', 2, 4, t + 60_000), row('12', '松山', 2, 0, t + 90_000), { TrainNo: '1' }] };
  assert.equal(pick(body, '1').name, '臺北');
  assert.equal(pick({}, '1'), null);
});
