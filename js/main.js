// 進入點：載入資料，依網址決定顯示前台（看板）或後台（#control）。

import { loadFonts } from './led/font.js';
import { createBoard } from './board.js';
import { createSession } from './session.js';
import { openKeys, openStore } from './store.js';
import { createSync } from './tdx.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const views = { board: document.getElementById('view-board'), control: document.getElementById('view-control') };

function fail(message) {
  const box = document.getElementById('loading');
  box.hidden = false;
  box.classList.add('bad');
  box.textContent = message;
}

async function get(name) {
  const res = await fetch(new URL(`../data/${name}.json`, import.meta.url));
  if (!res.ok) throw new Error(`${name}.json（${res.status}）`);
  return res.json();
}

async function start() {
  let data;
  try {
    data = await Promise.all([get('timetable'), get('stations')]);
  } catch (err) {
    fail(`時刻表載入失敗：${err.message}。請確認網路後重新整理頁面。`);
    return;
  }
  const store = openStore(() => session.adopt());
  const session = createSession({ timetable: data[0], stationList: data[1], state: store.state, push: store.push, loadFonts });
  if (reduced) session.freeze();
  await session.start();

  const keys = openKeys();
  const sync = createSync(session, { keys: keys.get });
  sync.start();
  setInterval(() => session.tick(), 5000);

  const board = createBoard(session, { enter: () => go('control'), fail });
  let control;
  let loading;
  let current;
  async function show(name) {
    if (name === current) return;
    current = name;
    if (name === 'control' && !control) {
      loading ??= import('./control/control.js').then((m) => m.createControl(session, views.control, { leave: () => go('board'), keys, sync }));
      control = await loading;
      if (name !== current) return; // 載入途中又切回去了
    }
    for (const [key, node] of Object.entries(views)) node.hidden = key !== name;
    board.toggle(name === 'board');
    control?.toggle(name === 'control');
    scrollTo(0, 0);
  }
  /** 直接切換，再把網址補上；有些環境不允許改網址，畫面還是要能切 */
  function go(name) {
    show(name);
    try {
      location.hash = name;
    } catch {
      /* 同上 */
    }
  }
  const route = () => show(location.hash === '#control' ? 'control' : 'board');
  addEventListener('hashchange', route);
  await route();
}

start();
