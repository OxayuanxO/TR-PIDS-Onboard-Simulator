import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCustomStops, findRoute, legKm, SPEED_FACTOR } from '../js/engine/route.js';
import { codeOf, graph, stations, timetable } from './helpers.mjs';

const route = (...names) => findRoute(graph, names.map(codeOf))?.map((c) => stations.get(c).zh);

test('經由站決定山線或海線', () => {
  assert.ok(route('臺北', '苗栗', '高雄').includes('臺中'));
  const sea = route('臺北', '大甲', '高雄');
  assert.ok(sea.includes('清水') && !sea.includes('臺中'));
});

test('會折返的走法回報無解，環島可以', () => {
  assert.equal(route('板橋', '基隆', '樹林'), undefined);
  const loop = route('樹林', '臺東', '樹林');
  assert.equal(loop[0], loop.at(-1));
  assert.ok(loop.includes('花蓮') && loop.includes('枋寮') && loop.length > 100);
  assert.equal(new Set(loop).size, loop.length - 1);
});

test('取消停靠的站不出現，時刻遞增', () => {
  const path = findRoute(graph, [codeOf('新竹'), codeOf('竹南')]);
  const all = buildCustomStops(graph, path, path, { depart: 28800 });
  const fast = buildCustomStops(graph, path, [], { depart: 28800 });
  assert.equal(all.length, path.length);
  assert.equal(fast.length, 2);
  assert.ok(fast[1].arr < all.at(-1).arr);
  for (let i = 1; i < all.length; i++) assert.ok(all[i].arr > all[i - 1].dep);
});

test('沿線里程：臺北到臺中官方里程約 165 公里，估算只會略短', () => {
  const km = legKm(graph, stations, codeOf('臺北'), codeOf('臺中'));
  assert.ok(km > 165 * 0.92 && km < 165, km);
});

test('估計時間貼近官方班次', () => {
  const median = (classes, factor) => {
    const r = [];
    for (const t of timetable.trains) {
      const real = t.s.at(-1)[1] - t.s[0][2];
      if (!classes.includes(t.c) || real < 60) continue;
      const codes = t.s.map((s) => s[0]);
      const est = buildCustomStops(graph, findRoute(graph, codes), codes, { depart: 0, factor });
      r.push(est.at(-1).arr / 30 / real);
    }
    return r.sort((a, b) => a - b)[r.length >> 1];
  };
  for (const [classes, factor] of [[['1131', '1132'], 1], [['110G', '110H', '110K'], SPEED_FACTOR['110G']], [['1101', '1107'], SPEED_FACTOR[1107]]]) {
    const m = median(classes, factor);
    assert.ok(m > 0.93 && m < 1.07, `${classes}: ${m}`);
  }
});
