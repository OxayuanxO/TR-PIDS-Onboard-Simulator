import { readFileSync } from 'node:fs';
import { loadFonts } from '../js/led/font.js';
import { tripFromRecord } from '../js/engine/trip.js';
import { buildGraph } from '../js/engine/route.js';
import { Matrix } from '../js/led/matrix.js';
import { LcdSurface } from '../js/screen.js';

const json = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url)));
export const timetable = json('../data/timetable.json');
export const stationList = json('../data/stations.json');
export const stations = new Map(stationList.map((s) => [s.code, s]));
export const codeOf = (zh) => stationList.find((s) => s.zh === zh).code;
export const graph = buildGraph(timetable.segments);
export const fontsFor = (names) => loadFonts(names, async (url) => JSON.parse(readFileSync(url)));

export function realTrip(number) {
  const rec = timetable.trains.find((t) => t.n === number);
  const trip = tripFromRecord(rec, (code) => stations.get(code));
  trip.allStops = trip.stops.every((s, i) => !i || graph.get(trip.stops[i - 1].code).has(s.code));
  return trip;
}

/** 測試用的 LCD：記下畫了哪些字，不真的畫 */
export function fakeLcd() {
  const texts = [];
  const known = {
    texts,
    measureText: (t) => ({ width: [...t].length * 100 }),
    fillText: (t) => texts.push(t),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  return new Proxy(known, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
}
/** 每塊面板一個；LCD 則是假的繪圖環境 */
export const surfacesOf = (unit) => (unit.lcd ? [new LcdSurface(fakeLcd(), unit.w, unit.h)] : unit.panels.map((p) => new Matrix(p.w, p.h)));
