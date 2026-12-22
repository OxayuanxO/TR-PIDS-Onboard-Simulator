import { readFileSync } from 'node:fs';
import { loadFonts } from '../js/led/font.js';
import { tripFromRecord } from '../js/engine/trip.js';
import { buildGraph } from '../js/engine/route.js';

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
