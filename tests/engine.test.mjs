import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPhases, hhmm, phaseIndexAt } from '../js/engine/trip.js';
import { realTrip } from './helpers.mjs';

test('階段首尾相接，順序正確', () => {
  const phases = buildPhases(realTrip('285'));
  assert.equal(phases[0].kind, 'origin');
  assert.equal(phases.at(-1).kind, 'terminal');
  for (let i = 1; i < phases.length; i++) assert.ok(Math.abs(phases[i].start - phases[i - 1].end) < 1e-6);
  assert.deepEqual(phases.slice(0, 6).map((p) => p.kind), ['origin', 'depart', 'run', 'approach', 'stop', 'depart']);
});

test('站距很短時仍保留行駛階段', () => {
  const stop = (code, arr, dep) => ({ code, arr, dep });
  const phases = buildPhases({ stops: [stop('A', 0, 0), stop('B', 60, 60)] });
  const run = phases.find((p) => p.kind === 'run');
  assert.ok(run.end - run.start >= 23.9);
});

test('依時刻找階段，誤點整趟順延', () => {
  const trip = realTrip('285');
  const phases = buildPhases(trip);
  phases.forEach((p, i) => assert.equal(phaseIndexAt(phases, (p.start + p.end) / 2), i));
  assert.equal(phaseIndexAt(phases, -1e9), 0);
  assert.equal(phaseIndexAt(phases, 1e9), phases.length - 1);
  assert.equal(buildPhases(trip, { delay: 600 })[3].start, phases[3].start + 600);
});

test('時刻格式', () => {
  assert.equal(hhmm(82440), '22:54');
  assert.equal(hhmm(86400 + 300), '00:05');
  assert.equal(hhmm(-60), '23:59');
});
