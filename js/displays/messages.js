// 跑馬燈文案。實車影片只拍到片段，拍到的字照用，其餘依台鐵慣用語補齊。

import { LINE_NAMES, hhmm } from '../engine/trip.js';
import { nameOf } from './common.js';

const lastOf = (trip) => trip.stops[trip.stops.length - 1];

/** 通勤電聯車（EMU800、EMU900） */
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
  const ahead = trip.stops.slice(phase.i + 1).map(nameOf);
  const zh = trip.allStops ? '沿途各站皆有停靠' : `停靠${ahead.map((s) => s.zh).join('、')}`;
  const en = trip.allStops ? 'We will stop at every station.' : `We will stop at ${ahead.map((s) => s.en).join(', ')}.`;
  return (
    `各位旅客您好，歡迎搭乘${trip.number}次開往${dest.zh}的${trip.service}，${zh}，祝您旅途愉快。` +
    `  Welcome aboard. This is ${trip.serviceEn} number ${trip.number} bound for ${dest.en} station. ${en}`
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
  const line = LINE_NAMES[trip.line];
  if (lang === 'zh') {
    const via = line ? `經由${line[0]}，` : '';
    return (
      `各位旅客您好，本列車是${trip.number}次開往${dest.zh}的${trip.service}，` +
      `${via}沿途停靠：${rest.map((s) => `${nameOf(s).zh}(${hhmm(s.arr)})`).join('、')}。`
    );
  }
  const via = line ? ` along ${line[1]}` : '';
  return (
    `This is train ${trip.number}${via} bound for ${dest.en},${trip.serviceEn}, ` +
    `we will stop at ${rest.map((s) => `${nameOf(s).en}(${hhmm(s.arr)})`).join('、')}.`
  );
}

export const delayText = (min) => `目前延遲:${min}分鐘。Delay:${min} minutes.`;
