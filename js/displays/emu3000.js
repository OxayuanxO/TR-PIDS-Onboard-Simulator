// EMU3000 客室門上方顯示器：288×32，只用白色。
// 左 64×32 座席框（反白），右 224×32 主文字 24 點，右上角 8×16 時鐘。

import { mix, measure } from '../led/font.js';
import { blink, nameOf, ticker, strip } from './common.js';
import { delayText, expressInfo, transferText } from './messages.js';

const WHITE = [250, 238, 255];
const X0 = 66;
const W = 288;

/**
 * 座席框文字。對號座中英文、自由座中文看過實車畫面；商務艙看過車外側牆，
 * 多功能只有文字紀錄。其餘英文是推測。
 */
export const SEATS = {
  reserved: { zh: '對號座', en: ['RESERVED'] },
  multi: { zh: '多功能', en: ['MULTI-', 'PURPOSE'] },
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
  m.rect(0, 0, 64, 32, WHITE);
  const { zh16, uni16 } = ctx.fonts;
  // 框內中英文輪播，和主文字的節奏無關
  if (at % 9000 < 4500) m.center(mix(null, zh16), seat.zh, 0, 64, 8, null);
  else seat.en.forEach((t, k) => m.center(mix(uni16), t, 0, 64, seat.en.length === 1 ? 8 : k * 15 + 1, null));
}

function clock(m, ctx, at) {
  const f = mix(ctx.fonts.uni16);
  const [h, min] = ctx.clock.split(':');
  m.text(f, h, 248, 0, WHITE);
  if (blink(at, 1000, 0.5)) m.text(f, ':', 264, 0, WHITE);
  m.text(f, min, 272, 0, WHITE);
}

/** 短句靜態顯示並保留時鐘；放不下就改用捲動，時鐘讓位 */
function still(ctx, text, meta) {
  const f = main(ctx);
  if (X0 + measure(f, text) > 246) return scroll(ctx, text, meta);
  return {
    ms: 5000,
    ...meta,
    draw(m, c, pt, at) {
      m.text(f, text, X0, 5, WHITE);
      clock(m, c, at);
    },
  };
}

function scroll(ctx, text, meta) {
  const tk = ticker(main(ctx), text, X0, W, 110 * ctx.cfg.scroll);
  return { ...meta, ms: tk.ms, fixed: true, draw: (m, c, pt) => tk.draw(m, 5, pt, WHITE) };
}

/** 車速：表定平均再乘上起停的比例，每隔幾秒小幅變動 */
function speed(ctx) {
  if (!ctx.kmh) return [];
  const note = '有紀錄寫中間會顯示目前車速，搭乘者拍到過 125 公里，沒有看到版面，字樣是推測。數字由表定時刻推估。';
  const page = (label, text) => ({
    ...still(ctx, text(ctx.kmh), { label, ev: 'B', note }),
    draw(m, c, pt, at) {
      m.text(main(c), text(c.kmh + [0, 1, 1, 2, 1, 0, -1, -1][Math.floor(at / 2500) % 8]), X0, 5, WHITE);
      clock(m, c, at);
    },
  });
  return [page('車速', (v) => `現在時速${v}公里`), page('車速（英文）', (v) => `Speed: ${v}km/h`)];
}

function plan(ctx) {
  const { trip, phase, cfg } = ctx;
  const stop = trip.stops[phase.i];
  const n = nameOf(stop);
  const here = [
    still(ctx, `本站：${n.zh}`, { label: '本站', ev: 'A' }),
    still(ctx, `This Stop: ${n.en}`, { label: '本站（英文）', ev: 'C', note: '中文頁看過，英文頁還沒有看到，用語是推測。' }),
  ];
  const next = [
    still(ctx, `下一站：${n.zh}`, { label: '下一站', ev: 'A' }),
    still(ctx, `Next: ${n.en}`, { label: '下一站（英文）', ev: 'A' }),
  ];
  const infoNote = '句子由不同班次拍到的片段接成；括號內是表定到達時刻，和官方資料核對過。';
  const info = [
    scroll(ctx, expressInfo(ctx, 'zh'), { label: '列車資訊與停靠站', ev: 'A', note: infoNote }),
    ...(cfg.message.trim() ? [] : [scroll(ctx, expressInfo(ctx, 'en'), { label: '列車資訊與停靠站（英文）', ev: 'A', note: infoNote })]),
  ];
  const late = cfg.delay > 0 ? [scroll(ctx, delayText(cfg.delay), { label: '延誤', ev: 'A', note: '「目前延遲:17分鐘。Delay…」拍到前半，英文後半是補的。' })] : [];
  const text = transferText(stop);
  const change = text
    ? [scroll(ctx, text, { label: '轉乘提醒', ev: 'A', note: '實車看過「…新店線的旅客，請在松…」和「下一站彰化，往海線…站換車。」；其他車站比照這個句型。' })]
    : [];
  const safety = scroll(ctx, '※列車上全面禁止吸菸。　※Smoking is prohibited on the train.', {
    label: '禁菸宣導',
    ev: 'A',
    note: '實車看過「※Smoking is proh…」，後半句和中文是補的。',
  });
  switch (phase.kind) {
    case 'origin':
      return [...here, ...info, ...late];
    case 'depart':
      return next;
    case 'run':
      return [...info, ...late, ...next, ...speed(ctx), safety];
    case 'approach':
      return [...next, ...change];
    case 'stop':
      return here;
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
      about: '沒有三站圖，也沒有看到開門方向，資訊幾乎都靠跑馬燈。左邊白框是座席種類，依車廂自動換：3、7 車多功能，6 車商務艙，自由座照官方備註。「多功能」只有文字紀錄，沒看到實車畫面；RESERVED 以外的英文是推測。車廂號印在面板旁的飾板上，不是顯示出來的，所以畫面裡看不到。',
      plan,
    },
  ],
};
