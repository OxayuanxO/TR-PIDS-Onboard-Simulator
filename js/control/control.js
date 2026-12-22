// 後台：選車型、選車次、排路線、調設定、決定看板依什麼前進。
//
// 這裡不保留任何模擬狀態。所有改動都交給 session，畫面再依 session 重畫，
// 所以在另一個視窗改設定，這裡也會跟著變。

import { createScreen } from '../screen.js';
import { carsOf, DISPLAYS, renderFrame, sampleOf } from '../displays/registry.js';
import { EVIDENCE, nameOf, transfersOf } from '../displays/common.js';
import { SEATS, seatOf } from '../displays/emu3000.js';
import { noticesFor } from '../displays/notices.js';
import { hhmm, SERVICES } from '../engine/trip.js';
import { isoDate, stationNames, taipeiDate, taipeiSec } from '../session.js';
import { actionOf, statusOf } from './status.js';
import { findTrains } from './trains.js';
import { VIEW } from './view.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

const PHASE_TEXT = {
  origin: (n) => `${n}，待發`,
  depart: (n) => `起步，往${n}`,
  run: (n) => `行駛中，下一站${n}`,
  approach: (n) => `接近${n}`,
  stop: (n) => `停靠${n}`,
  terminal: (n) => `終點${n}`,
};
const CUSTOM_CLASSES = { 1131: '', 1132: '', '110G': '（3000 型）', 1107: '', 1101: '', 1108: '（推拉式）', 1110: '', 1150: '' };
const LIMIT = 80;

const loadStyle = () =>
  new Promise((done) => {
    const link = el('link', { rel: 'stylesheet', href: new URL('../../css/control.css', import.meta.url).href, onload: done, onerror: done });
    document.head.append(link);
  });

export async function createControl(session, root, { leave, keys, sync }) {
  await loadStyle();
  root.innerHTML = VIEW;
  const { state, stations } = session;
  let visible = false;

  // ---- 只在相關資料變動時重畫 ----

  const seen = new Map();
  function when(name, key, draw) {
    const now = JSON.stringify(key);
    if (seen.get(name) === now) return;
    seen.set(name, now);
    draw();
  }
  /** 使用者正在輸入的欄位不要覆蓋 */
  const put = (id, value) => {
    const box = $(id);
    if (box !== document.activeElement && box.value !== String(value)) box.value = value;
  };

  function update() {
    if (!visible) return;
    const { display, version, trip } = session;
    const type = display.type;

    for (const b of $('types').children) b.setAttribute('aria-pressed', b.dataset.type === type);
    when('type', type, () => {
      $('ver').replaceChildren(...display.versions.map((v) => el('option', { value: v.id, textContent: v.name })));
      $('ver').disabled = display.versions.length < 2;
      $('side-wrap').hidden = !display.facing;
      $('box-wrap').hidden = type !== 'EMU3000';
      $('class-hint').textContent = display.facing
        ? `官方時刻表只寫「區間車」，沒有註明用哪一型車，所以每班區間車都能套用 ${display.name}。`
        : `只列官方資料中的這個車種（${display.name}）。`;
    });
    when('notices', [type, state.mute], () =>
      $('notices').replaceChildren(
        el('legend', { textContent: '宣導' }),
        ...noticesFor(type).map((n) => {
          const box = el('input', { type: 'checkbox', checked: !state.mute.includes(n.id), value: n.id });
          return el('label', { title: n.zh }, box, n.name, n.doors ? el('small', { textContent: '停站開門時' }) : '');
        }),
      ),
    );
    // 多功能、自由座是哪幾節，要看車型和班次
    const notes = carsOf(display).map((n) => display.carNote?.(trip, n));
    when('car', [type, notes], () =>
      $('car').replaceChildren(...carsOf(display).map((n, i) => el('option', { value: n, textContent: `${n} 車${notes[i] ? `（${notes[i]}）` : ''}` }))),
    );
    when('box', [type, seatOf(trip, state.car[type])], () => ($('box').options[0].textContent = `依車廂（${SEATS[seatOf(trip, state.car[type])].zh}）`));

    put('ver', version.id);
    put('car', state.car[type]);
    for (const id of ['box', 'delay', 'message', 'scroll', 'pace', 'approach']) put(id, state[id]);
    $('delay').disabled = state.mode === 'tdx'; // 誤點改用 TDX 回報的
    $(`side-${state.side}`).checked = true;
    when('custom', state.custom, () => {
      for (const id of ['from', 'to', 'via', 'time', 'no', 'cls']) put(`c-${id}`, state.custom[id]);
    });
    when('source', state.source, () => showTab(state.source));

    renderMode();
    renderTrains();
    when('stops', [session.trip.number, trip.stops.map((s) => [s.code, s.arr, s.dep, s.door]), session.path, display.doors], renderStops);
    shown = {};
    if (session.fonts) {
      layout();
      renderGallery();
    }
  }
  session.onChange(update);

  // ---- 看板依什麼前進 ----

  let editing = false; // 正在改金鑰
  function renderMode() {
    const { mode } = state;
    for (const b of $('modes').children) b.setAttribute('aria-pressed', b.dataset.mode === mode);
    $('manual').hidden = mode !== 'manual';
    $('thaw').hidden = session.frozenAt === null || mode === 'manual';
    const saved = !!keys.get();
    $('tdx').hidden = mode !== 'tdx' || (saved && !editing);
    $('tdx-edit').hidden = mode !== 'tdx' || !saved || editing;
    $('tdx-clear').hidden = !saved;
    renderStatus();
  }
  function renderStatus() {
    const { text, bad } = statusOf(session, !!keys.get());
    if ($('status').textContent !== text) $('status').textContent = text;
    $('status').classList.toggle('bad', !!bad);
  }

  // ---- 看板預覽 ----

  let screen;
  let last = 0;
  let shown = {};

  function layout() {
    if (screen?.unit !== session.unit) screen = createScreen($('led-live'), session.unit);
    screen.resize(Math.min($('led-live').parentElement.clientWidth - 24, 1080), Math.max(120, Math.min(300, innerHeight * 0.34)));
  }

  function frame(now) {
    if (!visible) return;
    requestAnimationFrame(frame);
    if (now - last < 24) return;
    last = now;
    if (!session.fonts || screen?.unit !== session.unit) return;
    const { pos, phase, ctx, page } = session.render(screen.surfaces);
    screen.paint(ctx);
    if (pos.n !== shown.n) {
      $('phase').textContent = PHASE_TEXT[phase.kind](nameOf(session.trip.stops[phase.i]).zh);
      $('next').textContent = actionOf(session.upcoming());
      markStops(phase.i);
    }
    if (page !== shown.page) {
      const [name, about] = EVIDENCE[page.ev];
      $('page').textContent = `${page.label}畫面`;
      $('ev').textContent = `依據：${name}`;
      $('ev-note').textContent = page.note ? `${about}。${page.note}` : `${about}。`;
    }
    if (ctx.clock !== shown.clock) {
      $('clock').textContent = ctx.clock;
      renderStatus();
    }
    shown = { n: pos.n, page, clock: ctx.clock };
  }

  // ---- 真實時刻表 ----

  function renderTrains() {
    const filter = { date: $('date').value.replaceAll('-', ''), query: $('q').value, any: $('any').checked, running: $('running').checked };
    when('trains', [filter, session.display.type, session.record?.n, state.source], () => {
      const list = findTrains(session, filter);
      const name = (code) => nameOf(stations.get(code)).zh;
      $('trains').replaceChildren(
        ...list.slice(0, LIMIT).map(({ rec, time, board }) => {
          const b = el(
            'button',
            { type: 'button', onclick: () => session.chooseTrain(rec, filter.date) },
            el('b', { textContent: rec.n }),
            el(
              'span',
              {},
              `${name(rec.s[0][0])}往${name(rec.s.at(-1)[0])}`,
              el('small', { textContent: `${SERVICES[rec.c]?.[0] ?? '列車'}，停 ${rec.s.length} 站${board ? `，${name(board.code)}開車時間` : ''}` }),
            ),
            el('time', { textContent: hhmm(time * 30) }),
          );
          b.setAttribute('aria-current', session.record === rec);
          return el('li', {}, b);
        }),
      );
      const { dates } = session.timetable.meta;
      $('count').textContent = !dates.includes(filter.date)
        ? `這一天沒有資料，可選 ${isoDate(dates[0])} 到 ${isoDate(dates.at(-1))}。`
        : !list.length
          ? '沒有符合的班次。換個車次、站名，或勾選「不限車種」。'
          : list.length > LIMIT
            ? `共 ${list.length} 班，先列出 ${LIMIT} 班。輸入車次或站名可縮小範圍。`
            : `共 ${list.length} 班。`;
    });
  }

  // ---- 自訂路線 ----

  function submitCustom(event) {
    event.preventDefault();
    const next = { ...state.custom };
    for (const id of ['from', 'to', 'via', 'time', 'no', 'cls']) next[id] = $(`c-${id}`).value.trim();
    next.time ||= hhmm(taipeiSec() + 60); // 留空就是馬上出發
    next.no ||= '8888';
    const { path, error, field } = session.planCustom(next);
    $('c-error').hidden = !error;
    $('c-error').textContent = error ?? '';
    if (error) return $(`c-${field}`).focus();
    next.skips = next.skips.filter((code) => path.includes(code));
    session.change(() => {
      state.source = 'custom';
      state.custom = next;
    }, { at: { n: 0 } });
  }

  const setSkips = (skips) => session.change(() => (state.custom.skips = skips));

  /** 對號列車常停的站，當作「大站」 */
  let major;
  function majorStations() {
    if (major) return major;
    const served = new Map();
    for (const rec of session.timetable.trains) {
      if (!rec.c.startsWith('11') || ['1131', '1132', '1150'].includes(rec.c)) continue;
      for (const [code] of rec.s) served.set(code, (served.get(code) ?? 0) + 1);
    }
    major = new Set([...served].filter(([, n]) => n >= 20).map(([code]) => code));
    return major;
  }

  // ---- 停靠站清單 ----

  function renderStops() {
    const { trip, path } = session;
    const [a, b] = [trip.stops[0], trip.stops.at(-1)].map((s) => nameOf(s).zh);
    $('trip-title').textContent = `${trip.number} 次${trip.service}，${a}往${b}，停 ${trip.stops.length} 站`;
    $('custom-tools').hidden = !path;
    const doors = !!session.display.doors;
    for (const id of ['doors', 'door-hint']) $(id).hidden = !doors;
    $('stops').classList.toggle('nodoor', !doors);
    const codes = path ?? trip.stops.map((s) => s.code);
    let cursor = 0; // 環島時起訖同站，不能用站碼反查，要依序對應
    $('stops').replaceChildren(
      ...codes.map((code, k) => {
        const i = trip.stops[cursor]?.code === code ? cursor++ : -1;
        const stop = trip.stops[i];
        const n = nameOf(stop ?? stations.get(code));
        const li = el('li', { className: stop ? '' : 'skip' });
        if (stop) li.dataset.i = i;
        const name = el('span', { className: 'name' });
        if (path && k > 0 && k < codes.length - 1) {
          const box = el('input', { type: 'checkbox', checked: !!stop, ariaLabel: `${n.zh}停車` });
          box.onchange = () => setSkips(box.checked ? state.custom.skips.filter((c) => c !== code) : [...state.custom.skips, code]);
          name.append(box);
        }
        const jump = () => session.goto(session.phases.findIndex((p) => p.i === i && (p.kind === 'run' || p.kind === 'origin')));
        name.append(el('button', { type: 'button', className: 'st', disabled: !stop, onclick: jump }, n.zh, el('small', { textContent: n.en })));
        li.append(name);
        if (stop) {
          li.append(el('time', { textContent: hhmm(i === 0 ? stop.dep : stop.arr) }));
          if (doors) {
            const side = stop.door === 'L' ? '左' : '右';
            const door = el('button', { type: 'button', className: 'door', textContent: side, ariaLabel: `${n.zh}開門側：${side}` });
            door.onclick = () => session.change(() => (state.doors[code] = session.doorOf(code) === 'L' ? 'R' : 'L'));
            li.append(door);
          }
        }
        return li;
      }),
    );
  }

  function markStops(at) {
    const box = $('stops');
    for (const li of box.children) {
      if (li.dataset.i === undefined) continue;
      const i = Number(li.dataset.i);
      li.classList.toggle('past', i < at);
      li.classList.toggle('here', i === at);
      if (i !== at) continue;
      const y = li.offsetTop - box.offsetTop;
      if (y < box.scrollTop + 40 || y > box.scrollTop + box.clientHeight - 90) box.scrollTop = y - box.clientHeight / 3;
    }
  }

  // ---- 所有畫面 ----

  let galleryTimer;
  function renderGallery() {
    clearTimeout(galleryTimer);
    galleryTimer = setTimeout(() => {
      if (visible && session.fonts) when('gallery', [session.rev, $('pages').clientWidth], drawGallery);
    }, 80);
  }
  function drawGallery() {
    const { display, version, trip, phases } = session;
    $('about').textContent = `${display.name}，${display.size}。${version.about}`;
    // 挑一個有轉乘的中間站，才列得出最多種畫面
    const mid = trip.stops.findIndex((s, i) => i > 0 && i < trip.stops.length - 1 && transfersOf(s).length);
    const at = mid > 0 ? mid : 1;
    const found = new Map();
    phases.forEach((phase, n) => {
      if (phase.i !== at && phase.kind !== 'origin' && phase.kind !== 'terminal') return;
      let from = 0;
      for (const page of session.pagesOf(n)) {
        if (!found.has(page.label)) found.set(page.label, { page, phase, n, from });
        from += page.ms;
      }
    });
    // 宣導每一段路輪到不同的幾則，其他站的也收進來
    phases.forEach((phase, n) => {
      let from = 0;
      for (const page of session.pagesOf(n)) {
        if (page.notice && !found.has(page.label)) found.set(page.label, { page, phase, n, from });
        from += page.ms;
      }
    });
    if (version.alert) found.set('alert', { page: version.alert.page, phase: phases[0], n: -1 });
    const jobs = [];
    $('pages').replaceChildren(
      ...[...found.values()].map(({ page, phase, n, from }) => {
        const canvas = el('canvas');
        jobs.push([canvas, page, phase]);
        const grade = el('i', { textContent: EVIDENCE[page.ev][0] });
        grade.dataset.ev = page.ev;
        const show = () => n >= 0 && session.goto(n, from + 1);
        return el('li', {}, el('button', { type: 'button', onclick: show }, el('span', { className: 'lcd' }, canvas), el('b', {}, page.label, grade), page.note ? el('small', { textContent: page.note }) : ''));
      }),
    );
    for (const [canvas, page, phase] of jobs) {
      const small = createScreen(canvas, session.unit);
      small.resize(canvas.parentElement.clientWidth - 16);
      const ctx = session.context(phase);
      renderFrame(small.surfaces, display, ctx, [page], sampleOf(page), 200);
      small.paint(ctx);
    }
  }

  // ---- 事件 ----

  function showTab(name) {
    for (const id of ['real', 'custom']) {
      $(id).hidden = id !== name;
      $(`tab-${id}`).setAttribute('aria-selected', id === name);
      $(`tab-${id}`).tabIndex = id === name ? 0 : -1;
    }
  }

  function bind() {
    $('leave').onclick = leave;
    $('full').onclick = () => {
      // 全螢幕只能在點擊當下要求；不支援時看板本來就佔滿視窗
      document.documentElement.requestFullscreen?.().catch(() => {});
      leave();
    };

    $('types').onclick = (e) => {
      const b = e.target.closest('button');
      if (b && b.dataset.type !== state.type) session.setType(b.dataset.type, $('any').checked);
    };
    $('ver').onchange = (e) => session.change(() => (state.version[state.type] = e.target.value));

    $('modes').onclick = (e) => {
      const { mode } = e.target.closest('button')?.dataset ?? {};
      if (!mode || mode === state.mode) return;
      editing = false;
      session.setMode(mode);
      sync.poll();
    };
    $('next').onclick = session.advance;
    $('prev').onclick = session.back;
    $('thaw').onclick = session.unfreeze;
    const edit = (on) => {
      editing = on;
      $('tdx-id').value = on ? keys.get()?.id ?? '' : '';
      $('tdx-secret').value = '';
      renderMode();
      if (on) $('tdx-id').focus();
    };
    $('tdx-edit').onclick = () => edit(true);
    $('tdx-clear').onclick = () => {
      keys.set(null);
      session.change(() => (state.live = null));
      edit(false);
    };
    $('tdx').onsubmit = (e) => {
      e.preventDefault();
      keys.set({ id: $('tdx-id').value.trim(), secret: $('tdx-secret').value.trim() });
      edit(false);
      sync.retry();
    };
    $('ev').onclick = () => {
      const note = $('ev-note');
      note.hidden = !note.hidden;
      $('ev').setAttribute('aria-expanded', !note.hidden);
    };
    document.addEventListener('keydown', (e) => {
      if (!visible || state.mode !== 'manual' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, select, textarea, button')) return;
      if (e.key === 'ArrowRight' || e.key === ' ') session.advance();
      else if (e.key === 'ArrowLeft') session.back();
      else return;
      e.preventDefault();
    });

    for (const id of ['date', 'running', 'any']) $(id).onchange = renderTrains;
    $('q').oninput = renderTrains;
    $('tab-real').onclick = () => showTab('real');
    $('tab-custom').onclick = () => showTab('custom');
    root.querySelector('.tabs').onkeydown = (e) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const other = $('real').hidden ? 'real' : 'custom';
      showTab(other);
      $(`tab-${other}`).focus();
    };
    $('custom').onsubmit = submitCustom;
    $('c-swap').onclick = () => {
      [$('c-from').value, $('c-to').value] = [$('c-to').value, $('c-from').value];
    };
    $('s-all').onclick = () => setSkips([]);
    $('s-major').onclick = () => setSkips(session.path.slice(1, -1).filter((c) => !majorStations().has(c)));
    $('doors').onclick = () => {
      const flip = (v) => (v === 'L' ? 'R' : 'L');
      session.change(() => {
        state.doorDefault = flip(state.doorDefault);
        for (const code of Object.keys(state.doors)) state.doors[code] = flip(state.doors[code]);
      });
    };

    $('car').onchange = (e) => session.change(() => (state.car[state.type] = carsOf(session.display)[e.target.selectedIndex]));
    for (const r of document.getElementsByName('side')) r.onchange = () => session.change(() => (state.side = r.value));
    for (const id of ['delay', 'scroll', 'pace', 'approach']) {
      $(id).oninput = ({ target }) => {
        const v = Number(target.value);
        if (target.value === '' || !Number.isFinite(v)) return;
        session.change(() => (state[id] = Math.min(Number(target.max), Math.max(Number(target.min), v))));
      };
      $(id).onblur = () => ($(id).value = state[id]);
    }
    for (const id of ['message', 'box']) $(id).oninput = (e) => session.change(() => (state[id] = e.target.value));
    $('notices').onchange = ({ target }) =>
      session.change(() => (state.mute = target.checked ? state.mute.filter((id) => id !== target.value) : [...state.mute, target.value]));
    $('reset').onclick = () => session.reset();

    let resizeTimer;
    new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!visible || !session.fonts) return;
        layout();
        renderGallery();
      }, 80);
    }).observe(root);
  }

  function fill() {
    $('types').replaceChildren(
      ...DISPLAYS.map((d) => {
        const b = el('button', { type: 'button', textContent: d.name });
        b.dataset.type = d.type;
        return b;
      }),
    );
    $('box').replaceChildren(el('option', { value: 'auto' }), ...Object.entries(SEATS).map(([value, s]) => el('option', { value, textContent: `固定${s.zh}` })));
    $('c-cls').replaceChildren(...Object.entries(CUSTOM_CLASSES).map(([c, tail]) => el('option', { value: c, textContent: SERVICES[c][0] + tail })));
    $('stations').replaceChildren(...stationNames(session).map((value) => el('option', { value })));
    const { dates, source } = session.timetable.meta;
    const [first, final] = [isoDate(dates[0]), isoDate(dates.at(-1))];
    Object.assign($('date'), { min: first, max: final, value: isoDate(session.today()) });
    const old = taipeiDate() > dates.at(-1);
    $('source').textContent = `車站與時刻表：${source}，涵蓋 ${first} 到 ${final}。${old ? '資料已過期，顯示的是最後一天的班表。' : ''}`;
  }

  fill();
  bind();
  return {
    toggle(on) {
      if (on === visible) return;
      visible = on;
      if (!on) return;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      update();
      $('c-title').focus({ preventScroll: true });
      requestAnimationFrame(frame);
    },
  };
}
