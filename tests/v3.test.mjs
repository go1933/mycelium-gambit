// v3 contract: Ember Tyrant boss (cross slam that a push re-aims), Cinder
// Sapper (cinder charge), and the turn-4 relic draft (Thorn / Deep /
// Lantern) all resolve exactly as their telegraphs and forecasts promise.
// Run: node --test tests/v3.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCENES } from '../game/src/scenarios.js';
import { telegraphTiles, spawnsForTurn } from '../game/src/enemy.js';
import {
  attackUnit, beginNextTurn, chooseRelic, forecastDamage, newGame,
  pushUnit, resolveTelegraph, scoreGame,
} from '../game/src/rules.js';

test('boss arrives turn 7, sapper joins turn 5', () => {
  assert.ok(spawnsForTurn(7).some(s => s.type === 'tyrant'));
  assert.ok(spawnsForTurn(5).some(s => s.type === 'sapper'));
  assert.ok(spawnsForTurn(6).some(s => s.type === 'sapper'));
});

test('tyrant slam telegraphs a three-tile cross', () => {
  const { state } = SCENES.cover();
  const tyrant = state.units.find(u => u.type === 'tyrant');
  const tiles = telegraphTiles(state, tyrant).map(t => t.x + ',' + t.y).sort();
  assert.deepEqual(tiles, ['4,3', '4,4', '4,5']); // facing left from (5,4)
});

test('pushing the tyrant swings the whole cross', () => {
  const { state } = SCENES.cover();
  const bruiser = state.units.find(u => u.type === 'bruiser');
  const tyrant = state.units.find(u => u.type === 'tyrant');
  // Bruiser stands west of the boss; shove it east, cross follows.
  bruiser.x = 4; bruiser.y = 4; bruiser.ap = 2;
  // Free the landing tile (spitter vacates the chain spot east is (6,4)).
  const events = pushUnit(state, bruiser, tyrant);
  assert.ok(events.length > 0);
  assert.equal(tyrant.x, 6);
  const tiles = telegraphTiles(state, tyrant).map(t => t.x + ',' + t.y).sort();
  assert.deepEqual(tiles, ['5,3', '5,4', '5,5']);
});

test('slam resolution damages and ignites the cross, sparing nobody', () => {
  const { state } = SCENES.cover();
  const tyrant = state.units.find(u => u.type === 'tyrant');
  const bruiser = state.units.find(u => u.type === 'bruiser');
  const before = bruiser.hp;
  resolveTelegraph(state, tyrant);
  assert.equal(bruiser.hp, before - 3);
  assert.equal(state.tiles[4][4].fire, true);
  assert.equal(state.tiles[4][4].network, false);
  assert.equal(tyrant.telegraph, null);
});

test('sapper charge ignites and severs the network tile it faces', () => {
  const { state } = SCENES.telegraph();
  const sapper = state.units.find(u => u.type === 'sapper');
  assert.equal(state.tiles[5][5].network, true); // charge faces left onto (5,5)
  resolveTelegraph(state, sapper);
  assert.equal(state.tiles[5][5].fire, true);
  assert.equal(state.tiles[5][5].network, false);
});

test('relic draft opens at turn 4 and each relic does what it says', () => {
  const state = newGame();
  state.turn = 3;
  state.phase = 'enemy';
  beginNextTurn(state);
  assert.equal(state.turn, 4);
  assert.deepEqual(state.relicChoice, ['thorn', 'deep', 'lantern']);

  // Lantern Crown: bonus cap 3 in the forecast.
  chooseRelic(state, 'lantern');
  assert.equal(state.relic, 'lantern');
  assert.equal(state.relicChoice, null);
  const bruiser = state.units.find(u => u.type === 'bruiser');
  const mite = state.units.find(u => u.type === 'mite');
  assert.equal(forecastDamage(state, bruiser, mite).bonusCap, 3);

  // Thorn Cap: +1 base for Bruiser/Elder only.
  const thorn = newGame();
  thorn.relicChoice = ['thorn', 'deep', 'lantern'];
  chooseRelic(thorn, 'thorn');
  const tBruiser = thorn.units.find(u => u.type === 'bruiser');
  const tMite = thorn.units.find(u => u.type === 'mite');
  assert.equal(forecastDamage(thorn, tBruiser, tMite).base, 4);

  // Deep Roots: +4 max HP on Heartwood/Elder, heal 3 for all.
  const deep = newGame();
  deep.relicChoice = ['thorn', 'deep', 'lantern'];
  const heart = deep.units.find(u => u.type === 'heartwood');
  heart.hp = 5;
  chooseRelic(deep, 'deep');
  assert.equal(heart.maxHp, 16);
  assert.equal(heart.hp, 8);
});

test('gambit-killing the tyrant flags bossSlain and scores +500', () => {
  const { state, ui } = SCENES.cover();
  const bruiser = state.units.find(u => u.id === ui.selectedId);
  const tyrant = state.units.find(u => u.id === ui.forecastId);
  attackUnit(state, bruiser, tyrant);
  assert.ok(tyrant.hp <= 0);
  assert.equal(state.bossSlain, true);
  state.phase = 'won';
  const line = scoreGame(state).lines.find(([label]) => label.includes('Tyrant'));
  assert.equal(line[1], 500);
});
