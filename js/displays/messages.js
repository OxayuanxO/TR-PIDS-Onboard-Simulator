// 跑馬燈文案。實車影片只拍到片段，拍到的字照用，其餘依台鐵慣用語補齊。

import { LINE_NAMES, hhmm } from '../engine/trip.js';
import { nameOf, transfersOf } from './common.js';

const lastOf = (trip) => trip.stops[trip.stops.length - 1];

/** EMU800 */
export function commuterTicker(ctx) {
  const { trip, phase, cfg } = ctx;
  if (cfg.message.trim()) return cfg.message.trim();
  const dest = nameOf(lastOf(trip));
  const here = nameOf(trip.stops[phase.i]);
  if (phase.kind === 'origin') {
    return (
      `各位旅客您好，本列車是${trip.number}次${trip.service}開往${dest.zh}，即將在本站${here.zh}站發車。` +
      `  Train number ${trip.number} bound for ${dest.en} station is about to depart.`
    );
  }
  const names = trip.stops.slice(phase.i + 1).map(nameOf);
  const via = routeOf(trip) ?? (trip.stops.some((x) => isYilan(num(x))) ? ['宜蘭線'] : null);
  const zh = trip.allStops ? '沿途各站皆有停靠' : `沿途停靠${names.map((x) => x.zh).join('、')}`;
  const en = trip.allStops ? 'at every station' : `at ${names.map((x) => x.en).join(',')}`;
  return (
    `各位旅客您好：歡迎您的光臨，本列車是${trip.number}次，${via ? `經由${via[0]}` : ''}開往${dest.zh}站的${trip.service}，${zh}，祝您旅途愉快。` +
    `  Welcome on board, train ${trip.number}, bound for ${dest.en} station, type ${trip.serviceEn.replace(/ Train$/, '')}, we will stop ${en}. We wish you a pleasant journey.`
  );
}

export function terminalTicker(ctx) {
  const { en } = nameOf(lastOf(ctx.trip));
  return `We are arriving at the terminal ${en} station. Please take all your personal belongings with you. Thank you.`;
}

/** EMU3000：列車資訊與停靠站（括號內為表定到達時刻） */
export function expressInfo(ctx, lang) {
  const { trip, phase, cfg } = ctx;
  if (cfg.message.trim()) return cfg.message.trim();
  const dest = nameOf(lastOf(trip));
  const from = phase.kind === 'origin' || phase.kind === 'stop' ? phase.i + 1 : phase.i;
  const rest = trip.stops.slice(from);
  const line = routeOf(trip);
  if (lang === 'zh') {
    const via = line ? `經由${line[0]}，` : '';
    return (
      `各位旅客您好，本列車是${trip.number}次開往${dest.zh}的${trip.service}，` +
      `${via}沿途停靠：${rest.map((s) => `${nameOf(s).zh}(${hhmm(s.arr)})`).join('、')}。`
    );
  }
  const via = line ? ` along ${line[1]}` : '';
  return (
    `Welcome on board, train number ${trip.number} bound for ${dest.en},${trip.serviceEn}${via}, ` +
    `we will stop at ${rest.map((s) => `${nameOf(s).en}(${hhmm(s.arr)})`).join('、')}.`
  );
}

/** 轉乘提醒的整句。EMU3000 和 PP 自強都拍到「往…的旅客」這種寫法 */
export function transferText(stop) {
  const lines = transfersOf(stop).map(([zh, , full]) => (full ?? zh).replace(/^往/, ''));
  const { zh } = nameOf(stop);
  return lines.length ? `下一站${zh}，往${lines.join('或')}的旅客，請在${zh}站換車。` : '';
}

/** 英文的轉乘句。開頭的 Next 和「…, please transfer…」是實車畫面，中間幾個字是補的 */
export function transferTextEn(stop) {
  const lines = transfersOf(stop).map(([, en, , full]) => (full ?? en).replace(/^For /, ''));
  const { en } = nameOf(stop);
  return lines.length ? `Next station ${en}. For ${lines.join(' or ')}, please transfer at ${en} station.` : '';
}

export const delayText = (min) => `目前延遲:${min}分鐘。Delay:${min} minutes.`;

// ---- 太魯閣、普悠瑪、PP 自強、莒光 ----

const num = (stop) => Number(stop.code);
const isYilan = (n) => n >= 7120 && n <= 7390; // 蘇澳到暖暖
const isNorthLink = (n) => n >= 7000 && n <= 7110; // 花蓮到永樂
const isTaitung = (n) => n >= 6000 && n <= 6250; // 臺東到吉安
const isSouthLink = (n) => n >= 5130 && n <= 5240; // 加祿到康樂

/**
 * 這班車走哪條線：山線、海線、北迴線、南迴線。都沒有就是 null。
 * 同時走北迴線和山線的車，車內寫的是山線（太魯閣「往田中經山線」），所以山海線優先。
 */
export function routeOf(trip) {
  if (trip.line === 1 || trip.line === 2) return LINE_NAMES[trip.line];
  const codes = trip.stops.map(num);
  if (codes.some(isSouthLink)) return ['南迴線', 'South Link Line'];
  for (let i = 1; i < codes.length; i++) {
    const [a, b] = [codes[i - 1], codes[i]];
    const east = (n) => isNorthLink(n) || isTaitung(n);
    if (isNorthLink(a) && isNorthLink(b)) return ['北迴線', 'North Link Line'];
    if (east(a) === east(b)) continue;
    const west = east(a) ? b : a;
    // 直達車中間不停，用西邊那一站的位置判斷繞哪一頭
    return west >= 3360 && west < 7000 ? ['南迴線', 'South Link Line'] : ['北迴線', 'North Link Line'];
  }
  return LINE_NAMES[trip.line] ?? null;
}

/** 跑馬燈裡的車種全名 */
const FULL = { 1101: ['太魯閣自強號', 'Taroko'], 1107: ['普悠瑪自強號', 'Puyuma'] };
export const serviceOf = (trip) => FULL[trip.carClass] ?? [trip.service, trip.serviceEn];

/** 還沒停的站。已經到終點就只剩終點 */
function ahead({ trip, phase }) {
  const from = phase.kind === 'origin' || phase.kind === 'stop' ? phase.i + 1 : phase.i;
  return trip.stops.slice(from).map(nameOf);
}
const enList = (names, comma = ', ') => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(comma)} and ${names.at(-1)}`);
const custom = (ctx) => ctx.cfg.message.trim();

/** PP 自強：全形標點 */
export function ppTicker(ctx, lang) {
  if (custom(ctx)) return custom(ctx);
  const { trip } = ctx;
  const dest = nameOf(lastOf(trip));
  const names = ahead(ctx);
  const via = routeOf(trip);
  if (lang === 'zh') {
    return (
      `各位旅客您好：歡迎您的光臨，本列車是${trip.number}次，${via ? `經由${via[0]}` : ''}開往${dest.zh}站的${trip.service}，` +
      `沿途停靠${names.map((n) => n.zh).join('、')}，祝您旅途愉快`
    );
  }
  return (
    `Welcome on board, train ${trip.number}, bound for ${dest.en} station, type ${trip.serviceEn}. ` +
    `We will stop at ${names.map((n) => n.en).join(',')} stations, have a pleasant journey.`
  );
}

/** 莒光號：半形標點 */
export function ckTicker(ctx) {
  if (custom(ctx)) return custom(ctx);
  const { trip } = ctx;
  const via = routeOf(trip);
  const names = trip.stops.slice(1).map((s) => (s.code === '7030' ? '新城(太魯閣)' : nameOf(s).zh)); // 車上寫全名
  return `本列車為第${trip.number}次,${trip.service},${via ? `${via[0]},` : ''}終點站:${names.at(-1)},沿途停靠:${names.join(',')}。　歡迎搭乘, 祝旅途愉快!`;
}

/** 太魯閣號。single 是單列大字的寫法，逗號後面有空格 */
export function tarokoTicker(ctx, lang, single) {
  if (custom(ctx)) return custom(ctx);
  const { trip } = ctx;
  const dest = nameOf(lastOf(trip));
  const names = ahead(ctx);
  const via = routeOf(trip);
  const [zh, en] = serviceOf(trip);
  if (single) {
    return lang === 'zh'
      ? `歡迎您的光臨! 本列車是${trip.number} 次, ${zh}, ${via ? `經由${via[0]}` : ''}開往${dest.zh}, 沿途停靠${names.map((n) => n.zh).join('、')}, 祝您旅途愉快。`
      : `Welcome on board. This train, number ${trip.number} is bound for ${dest.en}${via ? `, via ${via[1]}` : ''}. We will stop at ${enList(names.map((n) => n.en))}. We wish you a pleasant journey`;
  }
  return lang === 'zh'
    ? `歡迎您的光臨!本列車是${trip.number} 次,沿途停靠： ${names.map((n) => n.zh).join('、')}站,祝您旅途愉快。`
    : `Welcome on board. This ${en} train, number ${trip.number}, We will stop at ${enList(names.map((n) => n.en))}.`;
}

/** 普悠瑪號 */
export function puyumaTicker(ctx, lang) {
  if (custom(ctx)) return custom(ctx);
  const { trip } = ctx;
  const dest = nameOf(lastOf(trip));
  const names = ahead(ctx);
  const via = routeOf(trip);
  if (lang === 'zh') {
    const list = names.length < 2 ? names.map((n) => n.zh).join('') : `${names.slice(0, -1).map((n) => n.zh).join('、')}及${names.at(-1).zh}`;
    return `歡迎您的光臨!本列車是${trip.number}次,${serviceOf(trip)[0]},${via ? `經由${via[0]}` : ''}開往${dest.zh},沿途停靠${list}站。`;
  }
  return `Welcome on board. This train, number ${trip.number} is bound for ${dest.en}${via ? ` via ${via[1]}` : ''}. We will stop at ${enList(names.map((n) => n.en), ',')}.`;
}
