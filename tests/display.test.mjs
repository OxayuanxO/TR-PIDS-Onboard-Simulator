import test from 'node:test';
import assert from 'node:assert/strict';
import { carsOf, DISPLAYS, renderFrame, sampleOf, unitOf } from '../js/displays/registry.js';
import { fitSlot } from '../js/displays/emu900.js';
import { nameOf } from '../js/displays/common.js';
import { measure, mix } from '../js/led/font.js';
import { buildPhases, hhmm } from '../js/engine/trip.js';
import { ckTicker, commuterTicker, ppTicker, routeOf, transferText, transferTextEn } from '../js/displays/messages.js';
import { SEATS, seatOf } from '../js/displays/emu3000.js';
import { NOTICES, noticesFor } from '../js/displays/notices.js';
import { fontsFor, realTrip, stationList, surfacesOf, timetable } from './helpers.mjs';

const cfg = { car: 7, side: 'L', box: 'auto', delay: 0, message: '', mute: [], scroll: 1 };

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
    const ctx = { trip, phase, cfg: { ...cfg, ...over }, fonts, clock: hhmm(phase.start), kmh: phase.kind === 'run' ? 105 : null };
    return { ctx, pages: version.plan(ctx) };
  };
  const paint = (kind, zh, label, ms = 10) => {
    const phase = phases.find((p) => p.kind === kind && (!zh || nameOf(trip.stops[p.i]).zh === zh));
    const { ctx, pages } = plan(phase);
    const page = pages.find((p) => p.label === label);
    assert.ok(page, `${kind} 沒有「${label}」，只有 ${pages.map((p) => p.label)}`);
    const surfaces = surfacesOf(unit);
    renderFrame(surfaces, display, ctx, [page], ms, ms);
    return Object.assign(surfaces[0], { car: surfaces[1], ms: page.ms });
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

test('EMU3000：站名頁有時鐘，車速頁沒有；誤點才出現延誤頁', async () => {
  const s = await scene('EMU3000', '285');
  const dots = (m, x0, x1, y0, y1) => {
    const xs = [];
    for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) if (m.lit(x, y)) xs.push(x);
    return [Math.min(...xs), Math.max(...xs)];
  };
  assert.ok(colors(s.paint('run', '桃園', '下一站'), 248, 288, 0, 12).length);
  // 本站、下一站、車速直接換字；長句從右邊捲進來
  const text = (kind, zh, label, pt) => colors(s.paint(kind, zh, label, pt), 66, 246, 0, 32).length;
  assert.ok(text('run', '桃園', '下一站', 0) && text('run', '桃園', '下一站（英文）', 0));
  assert.ok(text('stop', '桃園', '本站', 0) && text('run', '桃園', '車速', 0) && text('run', '桃園', '車速（英文）', 0));
  assert.equal(text('run', '桃園', '列車資訊與停靠站', 0), 0);
  // 停好之後，車速在主文字區正中央
  for (const label of ['車速', '車速（英文）']) {
    const [a, b] = dots(s.paint('run', '桃園', label, 4000), 66, 288, 0, 32);
    assert.ok(Math.abs(a - 66 - (287 - b)) <= 6, `${label} ${a}–${b}`);
  }
  // 太長的站名改用捲動，時鐘還在，字不會蓋到時鐘
  const long = await scene('EMU3000', '108');
  const stop = long.phases.map((p) => long.plan(p).pages.find((x) => x.label === '下一站（英文）' && x.fixed)).find(Boolean);
  if (stop) assert.ok(stop.ms > 0);
  const labels = (x) => x.phases.flatMap((p) => x.plan(p).pages.map((q) => q.label));
  assert.ok(!labels(s).includes('延誤'));
  assert.ok(labels(await scene('EMU3000', '285', { delay: 5 })).includes('延誤'));
});

test('EMU3000 座席框：3、7 車多功能，6 車商務艙，自由座照官方備註', async () => {
  const kinds = (trip) => Array.from({ length: 12 }, (_, i) => seatOf(trip, i + 1));
  const [R, M, B, F] = ['reserved', 'multi', 'business', 'free'];
  assert.deepEqual(kinds({ carClass: '110G', free: [9, 11] }), [R, R, M, R, R, B, M, R, F, F, F, R]);
  assert.deepEqual(kinds({ carClass: '110G', free: [9, 9] }), [R, R, M, R, R, B, M, R, F, R, R, R]);
  assert.deepEqual(kinds({ carClass: '110K', free: null }), [R, R, M, R, R, R, M, R, R, R, R, R]);
  // 四種框畫出來都不一樣；指定座席框時不看車廂
  const box = async (over) => {
    const m = (await scene('EMU3000', '285', over)).paint('stop', null, '本站');
    return m.dump().split('\n').map((r) => r.slice(0, 64)).join('\n');
  };
  const all = await Promise.all(Object.keys(SEATS).map((k) => box({ box: k })));
  assert.equal(new Set(all).size, 4);
  assert.equal(await box({ car: 3 }), all[Object.keys(SEATS).indexOf(M)]);
  assert.equal(await box({ car: 6 }), all[Object.keys(SEATS).indexOf(B)]);
  assert.equal(await box({ car: 3, box: R }), all[0]);
});

test('EMU3000 進站：中英文都只有站名閃爍，前面的字和時鐘不動；行駛中和停站不閃', async () => {
  const s = await scene('EMU3000', '285');
  // 主文字區亮著的最右邊一點，用來看站名在不在
  const right = (kind, label, ms) => {
    const m = s.paint(kind, '桃園', label, ms);
    let x = 246;
    while (--x >= 66 && !Array.from({ length: 32 }, (_, y) => m.lit(x, y)).some(Boolean));
    return x;
  };
  const [on, off] = [2100, 2800];
  const [zh, en] = ['本站，站名閃爍', '本站（英文），站名閃爍'];
  assert.ok(right('approach', zh, on) > 66 + 72); // 「本站：」3 個全形字 72 點
  const dark = right('approach', zh, off);
  assert.ok(dark >= 66 && dark < 66 + 72, `${dark}`);
  assert.ok(colors(s.paint('approach', '桃園', zh, off), 248, 288, 0, 16).length);
  assert.ok(right('approach', en, off) < right('approach', en, on));
  // 進站時是本站，不會再出現下一站；帶「下一站」的轉乘句在行駛中播
  const list = (kind) => s.phases.filter((p) => p.kind === kind).map((p) => s.plan(p).pages.map((x) => x.label));
  for (const labels of list('approach')) assert.deepEqual(labels, [zh, en]);
  assert.ok(list('run').some((labels) => labels.includes('轉乘提醒')));
  for (const [kind, label] of [['run', '下一站'], ['run', '下一站（英文）'], ['stop', '本站']]) assert.equal(right(kind, label, on), right(kind, label, off));
});

test('EMU3000 座席框：換語言時舊的往上捲出去，新的從下面跟上來', async () => {
  const s = await scene('EMU3000', '285');
  const at = (ms) => s.paint('stop', null, '本站', ms).dump().split('\n').map((r) => r.slice(0, 64));
  const [zh, half, en] = [at(0), at(4250), at(4500)];
  assert.notDeepEqual(zh, en);
  assert.deepEqual(half.slice(0, 16), zh.slice(16), '上半是中文的下半');
  assert.deepEqual(half.slice(16), en.slice(0, 16), '下半是英文的上半');
  assert.deepEqual(at(9000), zh);
});

test('EMU800 終點站頁：中英文站名對齊，右邊有車廂號框', async () => {
  const m = (await scene('EMU800', '1222')).paint('depart', null, '本列車終點站');
  assert.deepEqual([colors(m, 0, 112), colors(m, 112, 208), colors(m, 208, 240)], [['74,240,38'], ['255,46,64'], ['255,46,64']]);
});

test('EMU900 轉乘頁：中英文兩排一起捲，不會蓋到車廂號和時鐘', async () => {
  const s = await scene('EMU900', '1222');
  const m = s.paint('approach', '板橋', '轉乘', 3000);
  for (const y of [0, 16]) assert.deepEqual(colors(m, 33, 210, y, y + 16), ['255,84,40']);
  assert.equal(colors(m, 210, 228).length, 0);
  assert.deepEqual(colors(m, 228, 288), ['255,244,255']);
});

// ---- 宣導 ----

const noticesIn = (s, kinds) => [...new Set(s.phases.filter((p) => kinds.includes(p.kind)).flatMap((p) => s.plan(p).pages.filter((x) => x.notice).map((x) => x.label.slice(3))))];
const names = (list) => list.map((n) => n.name).sort();

for (const [type, train] of [['EMU900', '1222'], ['EMU800', '1222'], ['EMU3000', '285'], ['PP', '101'], ['TEMU1000', '217'], ['TEMU2000', '124']]) {
  test(`${type} 宣導：走完全程每一則都輪到；停站開門的只在停站出現`, async () => {
    for (const { id } of DISPLAYS.find((d) => d.type === type).versions) {
      if (id === 'trial') continue; // 試運轉版只重現當時拍到的畫面
      const s = await scene(type, train, {}, id);
      const [door, run] = [true, false].map((v) => names(noticesFor(type).filter((n) => !!n.doors === v)));
      assert.ok(run.length >= 6);
      const legs = s.phases.filter((p) => p.kind === 'run').length;
      const seen = noticesIn(s, ['run']).sort();
      if (legs >= run.length) assert.deepEqual(seen, run);
      else assert.ok(seen.length >= legs && seen.every((n) => run.includes(n)));
      assert.deepEqual(noticesIn(s, ['origin', 'stop']).sort(), type === 'PP' ? [] : door);
      // 太魯閣的跑馬燈不分起步、行駛、進站，一直捲同一串
      const passing = noticesIn(s, ['depart', 'approach', 'terminal']);
      assert.ok(type === 'TEMU1000' ? passing.every((n) => run.includes(n)) : !passing.length);
    }
  });
}

test('請勿上車：只有不能用電子票證的車種會播，有自由座的班次不播', async () => {
  const has = async (type, train) => noticesIn(await scene(type, train), ['origin', 'stop', 'run', 'approach']).includes('請勿上車');
  assert.deepEqual(await Promise.all([['TEMU1000', '217'], ['TEMU2000', '124'], ['EMU3000', '285']].map((x) => has(...x))), [true, true, true]);
  assert.deepEqual(await Promise.all([['EMU900', '1222'], ['EMU800', '1222'], ['PP', '101'], ['CK', '554']].map((x) => has(...x))), [false, false, false, false]);
  const free = timetable.trains.find((t) => realTrip(t.n).free);
  assert.equal(await has('EMU3000', free.n), false);
});

test('宣導可以逐則關掉，全部關掉就沒有', async () => {
  const mute = NOTICES.map((n) => n.id);
  for (const [type, train] of [['EMU900', '1222'], ['CK', '554'], ['TEMU1000', '217']]) {
    const all = ['origin', 'stop', 'run'];
    assert.deepEqual(noticesIn(await scene(type, train, { mute }), all), []);
    assert.ok(!noticesIn(await scene(type, train, { mute: ['smoke'] }), all).includes('禁菸'));
  }
});

test('宣導的字都在字庫裡，也沒有寫死日期', async () => {
  const f = await fontsFor(['zh16', 'zh24', 'ming24', 'vga16', 'en24', 'mingen24']);
  for (const { zh, en } of NOTICES) {
    for (const ch of zh + en) {
      const ok = (latin, han) => f[latin].glyphs.has(ch) || f[han].glyphs.has(ch);
      assert.ok(ok('vga16', 'zh16') && ok('en24', 'zh24') && ok('mingen24', 'ming24'), `缺字 ${ch}`);
    }
    assert.doesNotMatch(zh, /\d+月|\d+日|\d{3,4}年/);
  }
});

test('轉乘句：路線名寫全名，兩條線用「或」連接', () => {
  const at = (code) => transferText(stationList.find((s) => s.code === code));
  assert.equal(at('0990'), '下一站松山，往捷運松山新店線的旅客，請在松山站換車。');
  assert.match(at('1210'), /^下一站新竹，往內灣線或六家線的旅客/); // PP 自強實車畫面
  assert.match(at('3360'), /^下一站彰化，往海線的旅客，請在彰化站換車。$/); // EMU3000 實車畫面
  assert.equal(at('1100'), '');
  const en = (code) => transferTextEn(stationList.find((s) => s.code === code));
  assert.match(en('1020'), /line MRT or Circular line, please transfer at Banqiao station\.$/); // EMU3000 實車畫面
  assert.match(en('1000'), /MRT, Tamsui-Xinyi line/); // 以下三句是 EMU900 實車畫面
  assert.match(en('1210'), /Line to Taiwan High Speed Rail/);
  assert.match(en('3360'), /^Next station Changhua\. For Coast Line, please transfer/);
  assert.equal(en('1100'), '');
});

test('實車核對：PP 和莒光號的句子', () => {
  const ctx = (n) => ({ trip: realTrip(n), phase: { kind: 'origin', i: 0 }, cfg });
  assert.match(ppTicker(ctx('277'), 'zh'), /斗六、斗南，祝您旅途愉快$/);
  assert.match(ckTicker(ctx('554')), /^本列車為第554次,莒光號,海線,/);
  assert.match(ckTicker(ctx('554')), /,新城\(太魯閣\),/);
  // EMU800 的 4017、1317 次：有走的線才寫「經由」
  const local = (n, i) => commuterTicker({ trip: realTrip(n), phase: { kind: 'stop', i }, cfg });
  assert.match(local('4193', 0), /歡迎您的光臨，本列車是4193次，經由宜蘭線開往/);
  assert.match(local('1222', 0), /本列車是1222次，開往.*站的區間車，.*type Local, we will stop/);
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
  // 同時走北迴線和山海線的車，實車寫的是山線或海線
  assert.equal(routeOf(realTrip('273'))[0], '山線');
  assert.equal(routeOf(realTrip('285'))[0], '海線');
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

test('太魯閣號：中文念完，英文緊接著進來，畫面不會跳', async () => {
  for (const [version, zh, en] of [['current', '往向、下一站', '往向、下一站（英文）'], ['single', '中文大字', '英文大字']]) {
    const s = await scene('TEMU1000', '217', {}, version);
    // 上排的語言各自輪換，只比下排。中文頁的最後一格比英文頁的第一格早一點，差一個點
    const text = (m, from, to) => m.dump().split('\n').slice(16).map((r) => r.slice(from, to)).join('\n');
    const { ms } = s.paint('run', null, zh, 0);
    assert.equal(text(s.paint('run', null, zh, ms - 0.01), 1), text(s.paint('run', null, en, 0), 0, -1), version);
    assert.ok(colors(s.paint('run', null, en, 0), 0, 150, 16, 32).length, '前一句的尾巴還在');
  }
});

test('普悠瑪號：停站顯示本側開門，行駛中顯示下一站與終點', async () => {
  const s = await scene('TEMU2000', '124');
  const { stops } = s.trip;
  const run = s.paint('run', nameOf(stops[1]).zh, '下一站').g.texts;
  assert.ok(run.includes('下一站:') && run.includes(`往${nameOf(stops.at(-1)).zh}`));
  const stop = s.paint('stop', null, '本站、本側開門').g.texts;
  assert.ok(stop.includes('本站:') && stop.includes('本側開門'));
});
