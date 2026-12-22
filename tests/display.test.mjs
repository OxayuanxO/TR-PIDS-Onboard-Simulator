import test from 'node:test';
import assert from 'node:assert/strict';
import { carsOf, DISPLAYS, renderFrame, sampleOf, unitOf } from '../js/displays/registry.js';
import { fitSlot } from '../js/displays/emu900.js';
import { nameOf } from '../js/displays/common.js';
import { measure, mix } from '../js/led/font.js';
import { buildPhases, hhmm } from '../js/engine/trip.js';
import { routeOf } from '../js/displays/messages.js';
import { fontsFor, realTrip, stationList, surfacesOf, timetable } from './helpers.mjs';

const cfg = { car: 7, side: 'L', seat: 'reserved', delay: 0, message: '', scroll: 1 };

async function scene(type, number, over = {}, versionId) {
  const display = DISPLAYS.find((d) => d.type === type);
  const version = display.versions.find((v) => v.id === versionId) ?? display.versions[0];
  const unit = unitOf(display, version);
  let trip = realTrip(number);
  trip.stops.forEach((s) => (s.door = 'L'));
  if (version.patch) trip = version.patch(trip);
  const fonts = await fontsFor(display.fonts);
  const phases = buildPhases(trip, { delay: (over.delay ?? 0) * 60 });
  const plan = (phase) => {
    const ctx = { trip, phase, cfg: { ...cfg, ...over }, fonts, clock: hhmm(phase.start) };
    return { ctx, pages: version.plan(ctx) };
  };
  const paint = (kind, zh, label, ms = 10) => {
    const phase = phases.find((p) => p.kind === kind && (!zh || nameOf(trip.stops[p.i]).zh === zh));
    const { ctx, pages } = plan(phase);
    const page = pages.find((p) => p.label === label);
    assert.ok(page, `${kind} 沒有「${label}」，只有 ${pages.map((p) => p.label)}`);
    const surfaces = surfacesOf(unit);
    renderFrame(surfaces, display, ctx, [page], ms, ms);
    return Object.assign(surfaces[0], { car: surfaces[1] });
  };
  return { display, version, unit, trip, phases, plan, paint };
}

/** 某個 x 範圍內亮點的顏色集合 */
function colors(m, x0, x1, y0 = 0, y1 = 32) {
  const out = new Set();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (m.lit(x, y)) out.add([...m.data.slice((y * m.w + x) * 4, (y * m.w + x) * 4 + 3)].join());
  return [...out];
}
const YELLOW = '255,222,0';

for (const [type, trains] of [
  ['EMU900', ['1222', '3151']],
  ['EMU800', ['1222', '3151']],
  ['EMU3000', ['285', '108']],
  ['PP', ['101', '281']],
  ['CK', ['554', '708']],
  ['TEMU1000', ['217', '5208']],
  ['TEMU2000', ['124', '271']],
]) {
  test(`${type}：每個版本、每個階段、兩側車門都畫得出來`, async () => {
    const display = DISPLAYS.find((d) => d.type === type);
    for (const v of display.versions) {
      for (const n of trains) {
        for (const over of [{}, { side: 'R', delay: 17, car: carsOf(display).at(-1), message: '測試𠮷 Test' }]) {
          const s = await scene(type, n, over, v.id);
          for (const phase of s.phases) {
            const { ctx, pages } = s.plan(phase);
            assert.ok(pages.length);
            for (const p of [...pages, ...(v.alert ? [v.alert.page] : [])]) {
              assert.ok(p.ms > 0 && 'ABC'.includes(p.ev) && p.label);
              if (p.ev !== 'A') assert.ok(p.note, `${p.label} 不是實車畫面，要說明依據`);
              const surfaces = surfacesOf(s.unit);
              renderFrame(surfaces, display, ctx, [p], sampleOf(p), 400);
              for (const f of surfaces) assert.ok(f.g ? f.g.texts.length : f.dump().includes('#'), `${phase.kind} ${p.label} 是空白的`);
            }
          }
        }
      }
    }
  });
}

test('EMU900 三站：下一站黃字在中間，左右側車門互為鏡像，車廂號永遠在左', async () => {
  const L = (await scene('EMU900', '1222', { side: 'L' })).paint('run', '板橋', '三站');
  const R = (await scene('EMU900', '1222', { side: 'R' })).paint('run', '板橋', '三站');
  for (const m of [L, R]) {
    assert.deepEqual(colors(m, 128, 192), [YELLOW]);
    assert.ok(!colors(m, 32, 128).includes(YELLOW) && !colors(m, 192, 288).includes(YELLOW));
    assert.ok(colors(m, 0, 32).includes('16,58,240'));
  }
  const slot = (m, x) => m.dump().split('\n').map((r) => r.slice(x, x + 64)).join('\n');
  assert.equal(slot(L, 32), slot(R, 224)); // 前一站
  assert.equal(slot(L, 224), slot(R, 32)); // 再下一站
});

test('EMU900 停站：不顯示前一站；另一側車門不顯示本側開門', async () => {
  const s = await scene('EMU900', '1222');
  assert.deepEqual(colors(s.paint('stop', '板橋', '本站與下一站'), 33, 128), []);
  const other = await scene('EMU900', '1222', { side: 'R' });
  for (const p of other.phases) assert.ok(!other.plan(p).pages.some((x) => x.label === '本側開門'));
});

test('EMU900 試運轉版把板橋拼成 Banquai，現行版不會', async () => {
  const en = async (v) => {
    const s = await scene('EMU900', '1222', {}, v);
    return nameOf(s.trip.stops.find((x) => x.zh === '板橋')).en;
  };
  assert.equal(await en('trial'), 'Banquai');
  assert.equal(await en('current'), 'Banqiao');
});

test('EMU800：下一站是終點時，遠端顯示（終點站）而沒有雙箭頭', async () => {
  const s = await scene('EMU800', '3151');
  const m = s.paint('run', '潮州', '三站');
  const mid = s.paint('run', '竹田', '三站');
  assert.ok(colors(mid, 144, 160, 0, 16).length);
  assert.deepEqual(colors(m, 144, 160), []);
  assert.ok(colors(m, 176, 240).length);
});

test('EMU3000：捲動時沒有時鐘，靜態頁有；誤點才出現延誤頁', async () => {
  const s = await scene('EMU3000', '285');
  assert.ok(colors(s.paint('run', '桃園', '下一站'), 248, 288, 0, 12).length);
  const labels = (x) => x.phases.flatMap((p) => x.plan(p).pages.map((q) => q.label));
  assert.ok(!labels(s).includes('延誤'));
  assert.ok(labels(await scene('EMU3000', '285', { delay: 5 })).includes('延誤'));
});

test('所有站名的字都在字庫裡，而且塞得進站名格', async () => {
  const f = await fontsFor(['zh16', 'zh24', 'ming24', 'vga16', 'slot', 'slotn']);
  const used = new Set(timetable.trains.flatMap((t) => t.s.map(([code]) => code)));
  assert.ok(used.size > 230);
  for (const s of stationList.filter((x) => used.has(x.code))) {
    const { zh, en } = nameOf(s);
    for (const ch of zh) assert.ok(f.zh16.glyphs.has(ch) && f.zh24.glyphs.has(ch) && f.ming24.glyphs.has(ch), `${zh} 缺字 ${ch}`);
    for (const ch of en) assert.ok(f.vga16.glyphs.has(ch), `${en} 缺字 ${ch}`);
    if (!en.includes(' ')) assert.ok(measure(fitSlot(f, en), en) <= 64, `${en} 太寬`);
    assert.ok(measure(mix(null, f.zh16), zh) <= 64, `${zh} 太寬`);
  }
});

test('走哪條線：直達車也判斷得出來', () => {
  const via = (...codes) => routeOf({ line: 0, stops: codes.map((code) => ({ code })) })?.[0];
  assert.equal(via('1000', '7000'), '北迴線'); // 臺北直達花蓮
  assert.equal(via('7000', '7190', '1000'), '北迴線');
  assert.equal(via('4340', '6000'), '南迴線'); // 新左營直達臺東
  assert.equal(via('5050', '5230', '6000'), '南迴線');
  assert.equal(via('6000', '7000'), undefined);
  assert.equal(via('0900', '7190', '7130'), undefined); // 只到蘇澳新
  assert.equal(routeOf({ line: 1, stops: [{ code: '1000' }, { code: '3300' }] })[0], '山線');
  assert.equal(routeOf(realTrip('217'))[0], '北迴線');
});

test('PP 自強：車廂號在另一塊面板，本站頁往上捲成英文', async () => {
  const s = await scene('PP', '101', { car: 12 });
  const zhThenEn = [100, 5000].map((ms) => s.paint('stop', null, '本站', ms).dump());
  assert.notEqual(zhThenEn[0], zhThenEn[1]);
  const { car } = s.paint('stop', null, '本站');
  assert.deepEqual([car.w, car.h], [24, 16]);
  assert.ok(colors(car, 0, 12, 0, 16).length && colors(car, 12, 24, 0, 16).length); // 1 和 2 各佔一半
});

test('莒光號：兩種外觀面板不同，輪播和車站無關', async () => {
  const [box, flush] = await Promise.all(['box', 'flush'].map((v) => scene('CK', '554', {}, v)));
  assert.deepEqual([box.unit.panels[0].w, flush.unit.panels[0].w], [160, 144]);
  for (const s of [box, flush]) {
    const all = s.phases.map((p) => JSON.stringify(s.plan(p).pages.map((x) => [x.label, x.ms])));
    assert.equal(new Set(all).size, 1);
  }
});

test('太魯閣號雙列：上排左紅右綠，下排橘字，不互相蓋到', async () => {
  const s = await scene('TEMU1000', '217');
  const m = s.paint('run', null, '往向、下一站', 5600);
  const top = colors(m, 0, 216, 0, 16);
  assert.deepEqual(top.sort(), ['255,48,66', '96,222,40']);
  assert.deepEqual(colors(m, 0, 216, 16, 32), ['255,146,40']);
  const en = s.paint('run', null, '往向、下一站（英文）', 8800);
  assert.deepEqual(colors(en, 114, 216, 0, 16), ['96,222,40']);
});

test('普悠瑪號：停站顯示本側開門，行駛中顯示下一站與終點', async () => {
  const s = await scene('TEMU2000', '124');
  const { stops } = s.trip;
  const run = s.paint('run', nameOf(stops[1]).zh, '下一站').g.texts;
  assert.ok(run.includes('下一站:') && run.includes(`往${nameOf(stops.at(-1)).zh}`));
  const stop = s.paint('stop', null, '本站、本側開門').g.texts;
  assert.ok(stop.includes('本站:') && stop.includes('本側開門'));
});
