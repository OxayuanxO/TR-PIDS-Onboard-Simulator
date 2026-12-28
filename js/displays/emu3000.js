// EMU3000 客室門上方顯示器：288×32，只用白色。
// 左 64×32 座席框（反白），右 224×32 主文字 24 點，右上角 8×16 時鐘。

import { mix, measure } from '../led/font.js';
import { blink, nameOf, ticker, strip } from './common.js';
import { delayText, expressInfo, transferText, transferTextEn } from './messages.js';
import { doorNotices, noticeMeta, runNotices, wholeText } from './notices.js';

const WHITE = [250, 238, 255];
const X0 = 66;
const W = 288;
const CLOCK = 246; // 時鐘在這條線的右邊
const SPEED = 110;
const BOX = { every: 4500, roll: 500 }; // 座席框多久換一次語言、往上捲要多久

/** 座席框文字。除了自由座的英文是推測，其餘都看過實車畫面。英文兩行時靠左 */
export const SEATS = {
  reserved: { zh: '對號座', en: ['RESERVED'] },
  multi: { zh: '多功能', en: ['MULTI', 'FUNCTION'] },
  business: { zh: '商務艙', en: ['BUSINESS'] },
  free: { zh: '自由座', en: ['NON-', 'RESERVED'] },
};

const NO_BUSINESS = ['110K', '110M']; // 這兩種代碼的官方備註沒有騰雲座艙，6 車是一般座位

/** 這節車廂的座席框。3、7 車多功能，6 車商務艙，自由座依官方備註 */
export function seatOf(trip, car) {
  if (car === 3 || car === 7) return 'multi';
  if (car === 6 && !NO_BUSINESS.includes(trip.carClass)) return 'business';
  const [from, to] = trip.free ?? [];
  return car >= from && car <= to ? 'free' : 'reserved';
}

const main = (ctx) => mix(ctx.fonts.en24, ctx.fonts.zh24);

function seatBox(m, ctx, at) {
  const seat = SEATS[ctx.cfg.box] ?? SEATS[seatOf(ctx.trip, ctx.cfg.car)];
  const { zh16, uni16 } = ctx.fonts;
  const words = [
    (y) => m.center(mix(null, zh16), seat.zh, 0, 64, y + 8, null),
    (y) => seat.en.forEach((t, k) => m.text(mix(uni16), t, 0, y + (seat.en.length === 1 ? 8 : k * 15 + 1), null)),
  ];
  // 框內中英文輪播，和主文字的節奏無關。舊的往上捲出去，新的從下面跟上來
  const turn = Math.floor(at / BOX.every);
  const up = Math.floor(Math.max(0, (at % BOX.every) - BOX.every + BOX.roll) / (BOX.roll / 32));
  m.clip(0, 0, 64, 32);
  m.rect(0, 0, 64, 32, WHITE);
  words[turn % 2](-up);
  if (up) words[(turn + 1) % 2](32 - up);
  m.noClip();
}

function clock(m, ctx, at) {
  const f = mix(ctx.fonts.uni16);
  const [h, min] = ctx.clock.split(':');
  m.text(f, h, 248, 0, WHITE);
  if (blink(at, 1000, 0.5)) m.text(f, ':', 264, 0, WHITE);
  m.text(f, min, 272, 0, WHITE);
}

/**
 * 短句直接換字，右上角留時鐘；太長的站名改用捲動，時鐘還在。
 * lead 是站名前面的字：給了就只有站名閃爍，前面的字一直亮著。
 */
function still(ctx, text, meta, lead) {
  const f = main(ctx);
  if (X0 + measure(f, text) > CLOCK) return scroll(ctx, text, meta, CLOCK, lead);
  return {
    ms: 6000,
    ...meta,
    draw(m, c, pt, at) {
      m.clip(X0, 0, CLOCK, 32);
      m.text(f, lead && !blink(pt) ? lead : text, X0, 5, WHITE);
      m.noClip();
      clock(m, c, at);
    },
  };
}

function scroll(ctx, text, meta, right = W, lead = '') {
  const [tk, dark] = [text, lead].map((t) => ticker(main(ctx), t, X0, right, SPEED * ctx.cfg.scroll));
  return {
    ...meta,
    ms: tk.ms,
    fixed: true,
    draw(m, c, pt, at) {
      (lead && !blink(pt) ? dark : tk).draw(m, 5, pt, WHITE);
      if (right < W) clock(m, c, at);
    },
  };
}

/** 車速：直接換上，在正中央，沒有時鐘。數字用表定平均再乘上起停的比例，每隔幾秒小幅變動 */
function speed(ctx) {
  if (!ctx.kmh) return [];
  const note = '版面和字樣都是實車畫面。數字由表定時刻推估。';
  const f = main(ctx);
  const page = (label, words, gap) => ({
    label,
    ev: 'A',
    note,
    ms: 5000,
    draw(m, c, pt, at) {
      const list = [...words, `${c.kmh + [0, 1, 1, 2, 1, 0, -1, -1][Math.floor(at / 2500) % 8]}km/h`];
      const width = list.reduce((n, t) => n + measure(f, t) + gap, -gap);
      let x = X0 + Math.floor((W - X0 - width) / 2);
      m.clip(X0, 0, W, 32);
      for (const t of list) x = m.text(f, t, x, 5, WHITE) + gap;
      m.noClip();
    },
  });
  return [page('車速', ['目前車速'], 12), page('車速（英文）', ['Train', 'Speed'], 6)]; // 英文放不下，實車的空格也比較窄
}

const notices = (ctx, list) => list.map((n) => scroll(ctx, wholeText(n), noticeMeta(n, 'EMU3000')));

function plan(ctx) {
  const { trip, phase, cfg } = ctx;
  const stop = trip.stops[phase.i];
  const n = nameOf(stop);
  const here = [
    still(ctx, `本站：${n.zh}`, { label: '本站', ev: 'A' }),
    still(ctx, `This Stop: ${n.en}`, { label: '本站（英文）', ev: 'A' }),
  ];
  const next = [
    still(ctx, `下一站：${n.zh}`, { label: '下一站', ev: 'A' }),
    still(ctx, `Next: ${n.en}`, { label: '下一站（英文）', ev: 'A' }),
  ];
  // 進站時只有站名閃爍，中英文都是
  const flash = '畫面是實車的，站名閃爍出自搭乘者的紀錄，閃多快是估的。';
  const arriving = [
    still(ctx, `下一站：${n.zh}`, { label: '下一站，站名閃爍', ev: 'A', note: flash }, '下一站：'),
    still(ctx, `Next: ${n.en}`, { label: '下一站（英文），站名閃爍', ev: 'A', note: flash }, 'Next: '),
    scroll(
      ctx,
      `Arrival: ${n.en}`,
      { label: '即將到站（英文）', ev: 'A', sample: 1400, note: '實車拍到「…rival: Chiayi」和時鐘，前面有沒有其他字、中文怎麼寫都還沒看到。' },
      CLOCK,
      'Arrival: ',
    ),
  ];
  const infoNote = '句子由不同班次拍到的片段接成；括號內是表定到達時刻，和官方資料核對過。';
  const info = [
    scroll(ctx, expressInfo(ctx, 'zh'), { label: '列車資訊與停靠站', ev: 'A', note: infoNote }),
    ...(cfg.message.trim() ? [] : [scroll(ctx, expressInfo(ctx, 'en'), { label: '列車資訊與停靠站（英文）', ev: 'A', note: infoNote })]),
  ];
  const late = cfg.delay > 0 ? [scroll(ctx, delayText(cfg.delay), { label: '延誤', ev: 'A', note: '「目前延遲:17分鐘。Delay…」拍到前半，英文後半是補的。' })] : [];
  const text = transferText(stop);
  const change = text
    ? [
        scroll(ctx, text, { label: '轉乘提醒', ev: 'A', note: '實車看過「…新店線的旅客，請在松…」和「下一站彰化，往海線…站換車。」；其他車站比照這個句型。' }),
        scroll(ctx, transferTextEn(stop), { label: '轉乘提醒（英文）', ev: 'A', note: '實車在板橋拍到「…line MRT or Circula…」，其餘是補的。' }),
      ]
    : [];
  const [n1 = [], n2 = []] = notices(ctx, runNotices(ctx, 'EMU3000', 2)).map((p) => [p]);
  const doors = notices(ctx, doorNotices(ctx, 'EMU3000'));
  switch (phase.kind) {
    case 'origin':
      return [...here, ...doors, ...info, ...late];
    case 'depart':
      return next;
    case 'run':
      return [...info, ...late, ...next, ...n1, ...speed(ctx), ...next, ...n2];
    case 'approach':
      return [...arriving, ...change];
    case 'stop':
      return [...here, ...doors];
    default:
      return here;
  }
}

const NAME = { multi: '多功能', business: '商務艙', free: '自由座' };

export const EMU3000 = {
  type: 'EMU3000',
  name: 'EMU3000',
  classes: ['110G', '110H', '110K', '110M'],
  cars: 12,
  carNote: (trip, car) => NAME[seatOf(trip, car)],
  unit: strip(W, 32, { panel: '#0b0b0e', off: '#1d1c22', dot: 0.9 }),
  fonts: ['zh24', 'en24', 'zh16', 'uni16'],
  size: '288×32 白色 LED',
  frame: seatBox,
  versions: [
    {
      id: 'current',
      name: '現行版',
      about: '沒有三站圖，也沒有看到開門方向，資訊幾乎都靠跑馬燈。進站時站名會閃爍。左邊白框是座席種類，依車廂自動換：3、7 車多功能，6 車商務艙，自由座照官方備註，它的英文是推測。車廂號印在面板旁的飾板上，不是顯示出來的，所以畫面裡看不到。',
      plan,
    },
  ],
};
