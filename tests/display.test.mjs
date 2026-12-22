import test from 'node:test';
import assert from 'node:assert/strict';
import { DISPLAYS, renderFrame } from '../js/displays/registry.js';
import { fitSlot } from '../js/displays/emu900.js';
import { nameOf } from '../js/displays/common.js';
import { Matrix } from '../js/led/matrix.js';
import { measure, mix } from '../js/led/font.js';
import { buildPhases, hhmm } from '../js/engine/trip.js';
import { fontsFor, realTrip, stationList, timetable } from './helpers.mjs';

const cfg = { car: 7, side: 'L', seat: 'reserved', delay: 0, message: '', scroll: 1 };

async function scene(type, number, over = {}, versionId = 'current') {
  const display = DISPLAYS.find((d) => d.type === type);
  const version = display.versions.find((v) => v.id === versionId);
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
    const m = new Matrix(display.panel.w, display.panel.h);
    renderFrame(m, display, ctx, [page], ms, ms);
    return m;
  };
  return { display, trip, phases, plan, paint };
}

/** 某個 x 範圍內亮點的顏色集合 */
function colors(m, x0, x1, y0 = 0, y1 = 32) {
  const out = new Set();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (m.lit(x, y)) out.add([...m.data.slice((y * m.w + x) * 4, (y * m.w + x) * 4 + 3)].join());
  return [...out];
}
const YELLOW = '255,222,0';

for (const [type, trains] of [['EMU900', ['1222', '3151']], ['EMU800', ['1222', '3151']], ['EMU3000', ['285', '108']]]) {
  test(`${type}：每個版本、每個階段、兩側車門都畫得出來`, async () => {
    const display = DISPLAYS.find((d) => d.type === type);
    for (const v of display.versions) {
      for (const n of trains) {
        for (const over of [{}, { side: 'R', delay: 17, car: display.cars, message: '測試𠮷 Test' }]) {
          const s = await scene(type, n, over, v.id);
          for (const phase of s.phases) {
            const { ctx, pages } = s.plan(phase);
            assert.ok(pages.length);
            for (const p of pages) {
              assert.ok(p.ms > 0 && 'ABC'.includes(p.ev) && p.label);
              if (p.ev !== 'A') assert.ok(p.note, `${p.label} 不是實車畫面，要說明依據`);
              const m = new Matrix(display.panel.w, display.panel.h);
              renderFrame(m, display, ctx, [p], p.ms * 0.4, 400);
              assert.ok(m.dump().includes('#'), `${phase.kind} ${p.label} 是空白的`);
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
  const f = await fontsFor(['zh16', 'zh24', 'vga16', 'slot', 'slotn']);
  const used = new Set(timetable.trains.flatMap((t) => t.s.map(([code]) => code)));
  assert.ok(used.size > 230);
  for (const s of stationList.filter((x) => used.has(x.code))) {
    const { zh, en } = nameOf(s);
    for (const ch of zh) assert.ok(f.zh16.glyphs.has(ch) && f.zh24.glyphs.has(ch), `${zh} 缺字 ${ch}`);
    for (const ch of en) assert.ok(f.vga16.glyphs.has(ch), `${en} 缺字 ${ch}`);
    if (!en.includes(' ')) assert.ok(measure(fitSlot(f, en), en) <= 64, `${en} 太寬`);
    assert.ok(measure(mix(null, f.zh16), zh) <= 64, `${zh} 太寬`);
  }
});
