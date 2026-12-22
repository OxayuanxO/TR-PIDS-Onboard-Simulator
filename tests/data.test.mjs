import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSegments, buildStations, buildTimetable, freeCars, normalizeStops, toSec } from '../tools/normalize.mjs';
import { SERVICES } from '../js/engine/trip.js';
import { codeOf, graph, stations, timetable } from './helpers.mjs';

const T = (Station, Order, ARRTime, DEPTime) => ({ Station, Order: String(Order), ARRTime, DEPTime });

test('跨日班次的時刻一路遞增', () => {
  const s = normalizeStops([T('B', 2, '23:59:30', '00:01:00'), T('A', 1, '23:50:00', '23:50:00'), T('C', 3, '00:10:00', '00:10:00')]);
  assert.deepEqual(s, [
    ['A', 2860, 2860],
    ['B', 2879, 2882],
    ['C', 2900, 2900],
  ]);
  assert.equal(toSec('22:54:00'), 82440);
});

test('有車停過中間站的兩站不算相鄰', () => {
  const seg = buildSegments([
    { s: [['A', 0, 0], ['B', 4, 5], ['C', 9, 9]] },
    { s: [['A', 0, 0], ['C', 7, 7]] },
  ]);
  assert.deepEqual(seg, [['A', 'B', 4], ['B', 'C', 4]]);
});

test('只有部分日期行駛的班次會標出日期', () => {
  const st = [{ code: 'A' }, { code: 'B' }];
  const tr = (n) => ({ Train: n, CarClass: '1131', Line: '0', LineDir: '1', TimeInfos: [T('A', 1, '08:00:00', '08:00:00'), T('B', 2, '08:05:00', '08:05:00')] });
  const { trains } = buildTimetable([{ date: '1', trains: [tr('1'), tr('2')] }, { date: '2', trains: [tr('1')] }], st);
  assert.equal(trains[0].run, undefined);
  assert.equal(trains[1].run, '10');
  assert.throws(() => buildTimetable([{ date: '1', trains: [{ ...tr('3'), TimeInfos: [T('Z', 1, '08:00:00', '08:00:00')] }] }], st), /未知車站 Z/);
});

test('自由座車廂從官方備註讀出來', () => {
  assert.deepEqual(freeCars('每日行駛。本班次第6節為騰雲座艙、9-11節車廂為自由座車廂，非持本班次車票旅客，請勿搭乘。'), [9, 11]);
  assert.deepEqual(freeCars('本班次第6節為騰雲座艙、第9節為自由座車廂'), [9, 9]);
  assert.deepEqual(freeCars('本班次第9~11節車廂為自由座車廂'), [9, 11]);
  assert.equal(freeCars('※12/24-12/28暫停自由座服務，改於乘車當日限量發售無座票。 第6節騰雲座艙，為本公司公告指定'), null);
  assert.equal(freeCars(), null);
  const free = timetable.trains.filter((t) => t.f);
  assert.ok(free.length > 20);
  for (const t of free) assert.ok(t.c.startsWith('110') && t.f[0] >= 8 && t.f[1] <= 12, t.n);
});

test('產出的時刻表完整：站碼都認得、時刻不倒退', () => {
  assert.ok(timetable.trains.length > 900);
  for (const t of timetable.trains) {
    assert.ok(SERVICES[t.c], `車種代碼 ${t.c} 沒有名稱`);
    let prev = -1;
    for (const [code, a, d] of t.s) {
      assert.ok(stations.has(code), `${t.n} ${code}`);
      assert.ok(a >= prev && d >= a, `${t.n} 在 ${code} 時刻倒退`);
      prev = d;
    }
    if (t.run) assert.equal(t.run.length, timetable.meta.dates.length);
  }
});

test('實車核對：285 次表定 22:54 到大甲，和車內顯示相同', () => {
  const t = timetable.trains.find((x) => x.n === '285');
  assert.equal(t.s.find(([c]) => c === codeOf('大甲'))[1] * 30, toSec('22:54:00'));
});

test('路網：全部連通，分歧站正確', () => {
  const seen = new Set([codeOf('基隆')]);
  for (const c of seen) for (const n of graph.get(c).keys()) seen.add(n);
  assert.equal(seen.size, graph.size);
  const next = (zh) => [...graph.get(codeOf(zh)).keys()].map((c) => stations.get(c).zh).sort();
  assert.deepEqual(next('竹南'), ['崎頂', '談文', '造橋'].sort());
  assert.deepEqual(next('彰化'), ['成功', '花壇', '追分'].sort());
  assert.deepEqual(next('八堵'), ['七堵', '三坑', '暖暖'].sort());
});

test('站名去掉資料庫用的註記', () => {
  const raw = (stationCode, stationName, stationEName) => ({ stationCode, stationName, stationEName, gps: '25.0 121.5' });
  const [a, b] = buildStations([raw('1100', '中壢', 'Zhongli_Taoyuan'), raw('1001', '臺北-環島', 'Taipei Surround Island')]);
  assert.deepEqual([a.zh, a.en, b.zh, b.en], ['臺北', 'Taipei', '中壢', 'Zhongli']);
});
