// Gambit contract: a lethal network-crit + chain hit refunds 1 AP,
// once per defender per turn, and the forecast promises exactly that.
// Run: node --test tests/gambit.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCENES } from '../game/src/scenarios.js';
import { attackUnit, forecastDamage } from '../game/src/rules.js';

test('cover forecast promises a Gambit', () => {
  const { state, ui } = SCENES.cover();
  const bruiser = state.units.find(u => u.id === ui.selectedId);
  const mite = state.units.find(u => u.id === ui.forecastId);
  const forecast = forecastDamage(state, bruiser, mite);
  assert.equal(forecast.crit, 2);
  assert.equal(forecast.chain, 1);
  assert.equal(forecast.lethal, true);
  assert.equal(forecast.gambit, true);
});

test('Gambit kill refunds the AP and counts once', () => {
  const { state, ui } = SCENES.cover();
  const bruiser = state.units.find(u => u.id === ui.selectedId);
  const mite = state.units.find(u => u.id === ui.forecastId);
  const before = state.gambits;
  bruiser.ap = 1; // spent one AP moving onto the glow
  const events = attackUnit(state, bruiser, mite);
  assert.ok(mite.hp <= 0);
  assert.equal(bruiser.ap, 1); // 1 - 1 attack + 1 gambit refund
  assert.equal(bruiser.gambitUsed, true);
  assert.equal(state.gambits, before + 1);
  assert.ok(events.some(e => e.kind === 'gambit'));
});

test('no second Gambit promised in the same turn', () => {
  const { state, ui } = SCENES.cover();
  const bruiser = state.units.find(u => u.id === ui.selectedId);
  const mite = state.units.find(u => u.id === ui.forecastId);
  bruiser.gambitUsed = true;
  assert.equal(forecastDamage(state, bruiser, mite).gambit, false);
});
