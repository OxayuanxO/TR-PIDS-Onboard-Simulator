// TEMU1000 太魯閣號：三色 LED。左邊的車廂號面板點距是主面板的兩倍。
//
// 雙列：上排紅字往向、綠字下一站，下排橘字跑馬燈，上下兩排的語言各自輪換。
// 單列：24 點紅色大字，只有跑馬燈和報時。

import { measure, mix } from '../led/font.js';
import { nameOf, ticker } from './common.js';
import { routeOf, tarokoTicker } from './messages.js';
import { doorNotices, noticeMeta, runNotices, wholeText } from './notices.js';

const RED = [255, 48, 66];
const GREEN = [96, 222, 40];
const ORANGE = [255, 146, 40];
const W = 216;
const LOOK = { panel: '#100c0b', off: '#1f1917', dot: 0.84 };

// 車廂號。4、5 沒有清楚的照片，依同樣的筆畫補；其餘照實車照片逐點描
const DIGITS = {
  1: ['...##...', '..###...', '.####...', '...##...', '...##...', '...##...', '...##...', '...##...', '...##...', '...##...', '...##...', '...##...', '...##...', '########'],
  2: ['..#######..', '.##.....##.', '##.......##', '##.......##', '##......###', '.......###.', '.....###...', '....##.....', '..###......', '.##........', '##........#', '##........#', '###########', '###########'],
  3: ['...#####...', '.##.....##.', '##.......##', '##.......##', '........##.', '......###..', '....####...', '......###..', '........##.', '.........##', '##.......##', '##.......##', '.##.....##.', '...#####...'],
  4: ['.......##..', '......###..', '.....####..', '....##.##..', '...##..##..', '...##..##..', '..##...##..', '.##....##..', '##.....##..', '###########', '.......##..', '.......##..', '.......##..', '.....######'],
  5: ['##########.', '##########.', '##.........', '##.........', '##.........', '##.######..', '###.....##.', '.........##', '.........##', '.........##', '##.......##', '##.......##', '.##.....##.', '..######...'],
  6: ['...######..', '.##.....##.', '##......##.', '##.........', '##.........', '##.........', '##.######..', '###.....##.', '##.......##', '##.......##', '##.......##', '##.......##', '.##.....##.', '..######...'],
  7: ['###########', '###########', '#........##', '#........##', '........##.', '.......##..', '......##...', '.....##....', '....##.....', '....##.....', '....##.....', '....##.....', '....##.....', '....##.....'],
  8: ['....####....', '..##....##..', '.##......##.', '.##......##.', '.##......##.', '..##....##..', '...######...', '..##....##..', '.##......##.', '##........##', '##........##', '##........##', '.##......##.', '...######...'],
};

function carBox(m, ctx, at, car) {
  const rows = DIGITS[ctx.cfg.car];
  if (rows) car.icon(rows, Math.ceil((24 - rows[0].length) / 2), 1, { '#': RED });
}

const fontOf = ({ zh16, vga16 }) => mix(vga16, zh16);
/** 上排中文的英數是細體 */
const thin = ({ zh16, uni16 }) => mix(uni16, zh16);

/** 左右兩段。左段太長時右段緊接著，右段再超出就貼齊右緣 */
function pair(m, f, left, right, y, middle) {
  const end = m.text(f, left, 0, y, RED);
  const x = Math.max(end, Math.min(Math.max(middle, end), W - measure(f, right)));
  m.text(f, right, x, y, GREEN);
}

/** 上排：中文一行，或英文拆成兩行小字 */
const HEAD = {
  run(m, ctx, zh) {
    const dest = nameOf(ctx.trip.stops.at(-1));
    const next = nameOf(ctx.trip.stops[ctx.phase.i]);
    if (zh) {
      const via = routeOf(ctx.trip);
      return pair(m, thin(ctx.fonts), `往${dest.zh}${via ? `經${via[0]}` : ''}`, `下一站:${next.zh}`, 0, 112);
    }
    const mini = mix(ctx.fonts.mini);
    pair(m, mini, 'To:', 'Next Stop:', 0, 114);
    pair(m, mini, dest.en, next.en, 8, 114);
  },
  stop(m, ctx, zh) {
    const { stops } = ctx.trip;
    const [here, next] = [stops[ctx.phase.i], stops[ctx.phase.i + 1]].map((s) => s && nameOf(s));
    if (zh) return pair(m, thin(ctx.fonts), `本站:${here.zh}`, next ? `下一站:${next.zh}` : '', 0, 112);
    const mini = mix(ctx.fonts.mini);
    pair(m, mini, 'This Stop:', next ? 'Next Stop:' : '', 0, 114);
    pair(m, mini, here.en, next?.en ?? '', 8, 114);
  },
};

const TURN = 6000; // 上排中英文多久換一次
/** 上排站名，下排跑馬燈 */
function twoRows(ctx, head, text, extra, chain = {}) {
  const tk = ticker(fontOf(ctx.fonts), text, 0, W, 60 * ctx.cfg.scroll, { ...chain, gap: 16 });
  return {
    ms: tk.ms,
    fixed: true,
    draw(m, c, pt) {
      HEAD[head](m, c, pt % (TURN * 2) < TURN);
      m.noClip();
      tk.draw(m, 16, pt, ORANGE);
    },
    ...extra,
  };
}

/** 列車資訊：中文念完，英文隔一個字就跟著進來；英文念完才整行捲空 */
function infoRows(ctx, head, label, meta) {
  const [zh, en] = ['zh', 'en'].map((lang) => tarokoTicker(ctx, lang));
  return [
    twoRows(ctx, head, zh, { ...meta, label, sample: 5600 }, { joined: true }),
    twoRows(ctx, head, en, { ...meta, label: `${label}（英文）`, sample: 8800 }, { before: zh }),
  ];
}
const notices = (ctx, head, list) => list.map((n) => twoRows(ctx, head, wholeText(n), noticeMeta(n, 'TEMU1000')));

const ending = {
  label: '終點站',
  ev: 'B',
  note: '有紀錄寫接近終點時雙排顯示「本列車終點站：花蓮」和「Destination: Hualien」，沒有看到畫面，顏色是推測。',
  ms: 6000,
  draw(m, ctx) {
    const { zh, en } = nameOf(ctx.trip.stops.at(-1));
    m.center(thin(ctx.fonts), `本列車終點站:${zh}`, 0, W, 0, RED);
    m.center(fontOf(ctx.fonts), `Destination: ${en}`, 0, W, 16, ORANGE);
  },
};

function plan(ctx) {
  const { kind, i } = ctx.phase;
  const last = i === ctx.trip.stops.length - 1;
  const run = [...infoRows(ctx, 'run', '往向、下一站', { ev: 'A' }), ...notices(ctx, 'run', runNotices(ctx, 'TEMU1000', 2))];
  const note = '有紀錄寫停站時顯示本站和下一站，沒有看到畫面，位置和顏色比照行駛中。';
  const stop = [...notices(ctx, 'stop', doorNotices(ctx, 'TEMU1000')), ...infoRows(ctx, 'stop', '本站、下一站', { ev: 'B', note })];
  if (kind === 'terminal' || (kind === 'approach' && last)) return [ending];
  return kind === 'origin' || kind === 'stop' ? stop : run;
}

// ---- 單列大字 ----

/** 每一句頭尾相接，一直捲下去，中間只隔三個半形字 */
function planBig(ctx) {
  const { kind } = ctx.phase;
  const list = kind === 'origin' || kind === 'stop' ? doorNotices(ctx, 'TEMU1000') : runNotices(ctx, 'TEMU1000', 2);
  const note = '用不同班次拍到的片段拼成。';
  const lines = [
    [tarokoTicker(ctx, 'zh', true), { label: '中文大字', ev: 'A', note }],
    [tarokoTicker(ctx, 'en', true), { label: '英文大字', ev: 'A', note }],
    ...list.map((n) => [wholeText(n), noticeMeta(n, 'TEMU1000')]),
  ];
  const f = mix(ctx.fonts.mingen24, ctx.fonts.ming24);
  return lines.map(([text, meta], k) => {
    const tk = ticker(f, text, 0, W, 84 * ctx.cfg.scroll, { before: lines.at(k - 1)[0], joined: true, gap: 36 });
    return { ...meta, ms: tk.ms, fixed: true, draw: (m, c, pt) => tk.draw(m, 4, pt, RED) };
  });
}

const time = (ev, note) => ({
  every: 1800,
  page: {
    label: '報時',
    ev,
    note,
    ms: 8000,
    draw: (m, ctx) => m.center(mix(ctx.fonts.mingen24, ctx.fonts.ming24), `現在時刻 ${ctx.clock}`, 0, W, 4, RED),
  },
});

export const TEMU1000 = {
  type: 'TEMU1000',
  name: '太魯閣號',
  classes: ['1101'],
  cars: 8,
  unit: {
    w: 264,
    h: 32,
    panels: [
      { x: 48, y: 0, pitch: 1, w: W, h: 32, look: LOOK },
      { x: 0, y: 0, pitch: 2, w: 24, h: 16, look: { ...LOOK, dot: 0.66 } },
    ],
  },
  fonts: ['zh16', 'uni16', 'vga16', 'mini', 'ming24', 'mingen24'],
  size: '主面板 216×32 點三色 LED，車廂號 24×16 點，點距兩倍',
  frame: carBox,
  versions: [
    {
      id: 'current',
      name: '雙列三色',
      about: '2026 年 12 月拍到的樣子。紅字是往向，綠字是下一站，橘字是跑馬燈。',
      plan,
      alert: time('A', '實車拍到「現在時刻 17:30」。隔多久出現一次是推測。'),
    },
    {
      id: 'single',
      name: '單列大字',
      about: '2015 到 2022 年的影片裡很常見，全部是紅色大字跑馬燈，不會單獨顯示下一站。同一節車廂兩種都拍到過。',
      plan: planBig,
      alert: time('A', '實車拍到「現在時刻 17:30」。隔多久出現一次是推測。'),
    },
  ],
};
