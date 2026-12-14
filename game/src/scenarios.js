// scenarios.js — deterministic staged scenes for screenshots (?shot=cover
// and friends). Each scene starts from a fresh game and places units,
// network, telegraphs and UI state exactly, so every render is reproducible
// byte for byte. Normal play never touches this file's scenes.

import { newGame } from './rules.js';
import { makeUnit } from './units.js';

function place(state, type, x, y, hp) {
  const unit = state.units.find(u => u.type === type);
  unit.x = x; unit.y = y;
  if (hp !== undefined) unit.hp = hp;
  return unit;
}

function clearEnemies(state) {
  state.units = state.units.filter(u => u.side === 'player');
}

function addEnemy(state, type, x, y, hp, telegraph) {
  const enemy = makeUnit(type, x, y, state.nextId++);
  if (hp !== undefined) enemy.hp = hp;
  enemy.telegraph = telegraph || null;
  state.units.push(enemy);
  return enemy;
}

function grow(state, spots) {
  for (const [x, y] of spots) {
    state.tiles[y][x].network = true;
    state.tiles[y][x].fire = false;
  }
}

function baseUi() {
  return {
    selectedId: null, mode: 'attack', forecastId: null, hover: null,
    showTutorial: false, headline: null, floaters: [], pushPreview: null,
    bloomPreview: false, busy: false,
  };
}

// Cover: turn 7, the Ember Tyrant boss has arrived and declared its cross
// slam; the Bruiser is about to Gambit-kill it through crit+chain under the
// Lantern Crown's raised bonus cap. Sapper, archer and borer close in.
function coverScene() {
  const state = newGame();
  clearEnemies(state);
  state.turn = 7;
  state.nutrients = 5;
  state.bloom = 4;
  state.relic = 'lantern';
  grow(state, [[5, 3], [5, 4], [5, 5], [6, 4], [1, 2], [4, 2], [3, 3], [3, 4], [4, 3], [6, 5], [5, 6], [5, 7], [4, 5], [2, 5], [2, 6], [3, 6]]);
  state.tiles[2][8].fire = true;
  place(state, 'elder', 2, 3);
  place(state, 'heartwood', 1, 4, 11);
  const bruiser = place(state, 'bruiser', 4, 4);
  place(state, 'spitter', 5, 5);
  place(state, 'weaver', 3, 2);
  const tyrant = addEnemy(state, 'tyrant', 5, 4, 6, { kind: 'slam', dir: 'left' });
  addEnemy(state, 'sapper', 7, 2, 5, { kind: 'charge', dir: 'down' });
  addEnemy(state, 'archer', 9, 6, 5, { kind: 'shot', dir: 'left' });
  addEnemy(state, 'borer', 0, 2, 7, { kind: 'cut', dir: 'right' });
  state.spawnWarnings = [];
  state.log = [
    'Turn 7 — THE EMBER TYRANT declares its cross slam!',
    'Crit + chain = GAMBIT kill. Push swings the cross.',
  ];
  state.gambits = 2;
  const ui = baseUi();
  ui.selectedId = bruiser.id;
  ui.forecastId = tyrant.id;
  ui.showTutorial = false;
  ui.headline = 'MYCELIUM GAMBIT';
  return { state, ui };
}

// Telegraphs: turn 4, hatched danger zones everywhere, Spitter forecast.
function telegraphScene() {
  const state = newGame();
  clearEnemies(state);
  state.turn = 6;
  state.nutrients = 5;
  state.bloom = 3;
  state.relic = 'thorn';
  grow(state, [[5, 3], [5, 4], [5, 5], [6, 4], [6, 3], [1, 2], [4, 2], [4, 5], [3, 3], [3, 4], [2, 5], [3, 6], [4, 6], [5, 6], [5, 7]]);
  state.tiles[5][7].fire = true;
  state.tiles[5][8].scorchedUntil = 6;
  place(state, 'elder', 2, 3);
  place(state, 'heartwood', 1, 4, 10);
  place(state, 'bruiser', 4, 4, 8);
  const spitter = place(state, 'spitter', 3, 5);
  place(state, 'weaver', 5, 5);
  addEnemy(state, 'archer', 9, 3, 5, { kind: 'shot', dir: 'left' });
  addEnemy(state, 'mite', 4, 2, 6, { kind: 'bite', dir: 'down' });
  const mite = addEnemy(state, 'sapper', 6, 5, 5, { kind: 'charge', dir: 'left' });
  addEnemy(state, 'borer', 5, 3, 7, { kind: 'cut', dir: 'left' });
  state.spawnWarnings = [
    { type: 'tyrant', x: 9, y: 4 }, { type: 'mite', x: 8, y: 6 }, { type: 'archer', x: 9, y: 2 },
  ];
  state.log = [
    'Turn 6 — the host declares its attacks.',
    'The Cinder Sapper plants a charge on the network!',
    'Push an enemy and its attack moves with it!',
    '⚠ The Ember Tyrant arrives next turn — 18 HP boss!',
  ];
  const ui = baseUi();
  ui.selectedId = spitter.id;
  ui.forecastId = mite.id;
  ui.headline = 'READ THE TELEGRAPHS';
  return { state, ui };
}

// Bloom: turn 6, meter full, Elder selected with the growth preview lit.
function bloomScene() {
  const state = newGame();
  clearEnemies(state);
  state.turn = 4;
  state.nutrients = 6;
  state.bloom = 6;
  state.relicChoice = ['thorn', 'deep', 'lantern'];
  grow(state, [[4, 2], [3, 1], [2, 1], [2, 0], [3, 0], [1, 2], [3, 3], [3, 4], [2, 4], [4, 4], [5, 5], [5, 6], [5, 7], [6, 4]]);
  place(state, 'elder', 4, 3, 8);
  place(state, 'heartwood', 1, 4, 9);
  place(state, 'bruiser', 5, 4, 6);
  place(state, 'spitter', 4, 5, 5);
  place(state, 'weaver', 3, 1);
  addEnemy(state, 'mite', 7, 3, 4, { kind: 'bite', dir: 'left' });
  addEnemy(state, 'archer', 9, 6, 5, { kind: 'shot', dir: 'left' });
  addEnemy(state, 'borer', 0, 1, 7, { kind: 'cut', dir: 'down' });
  state.spawnWarnings = [{ type: 'mite', x: 8, y: 4 }, { type: 'archer', x: 9, y: 3 }];
  state.log = [
    'Turn 4 — the colony blooms a relic. Draft one of three!',
    'Bloom is full! Gold tiles will grow.',
    'Every connected defender heals +2.',
  ];
  const ui = baseUi();
  ui.selectedId = state.units.find(u => u.type === 'elder').id;
  ui.mode = 'bloom';
  ui.bloomPreview = true;
  ui.headline = 'DRAFT A RELIC';
  ui.floaters = [
    { x: 1, y: 4, text: '+2', color: '#7dff9a', age: 0.35 },
    { x: 5, y: 4, text: '+2', color: '#7dff9a', age: 0.5 },
  ];
  return { state, ui };
}

// Victory: dawn after turn 8, score breakdown over the glowing board.
function victoryScene() {
  const state = newGame();
  clearEnemies(state);
  state.turn = 8;
  state.phase = 'won';
  state.turnsSurvived = 8;
  state.nutrients = 7;
  state.bloom = 2;
  state.neutralized = 14;
  state.gambits = 4;
  state.relic = 'lantern';
  state.bossSlain = true;
  grow(state, [[5, 3], [5, 4], [5, 5], [6, 4], [4, 2], [3, 1], [2, 1], [2, 0], [3, 0],
    [6, 3], [7, 3], [4, 5], [6, 5], [1, 2], [5, 6], [5, 7], [6, 7], [3, 3], [3, 4],
    [2, 5], [3, 5], [3, 6], [4, 6], [7, 4], [8, 4], [8, 5], [7, 6], [7, 7], [8, 7]]);
  place(state, 'elder', 3, 3, 8);
  place(state, 'heartwood', 1, 4, 10);
  place(state, 'bruiser', 5, 4, 7);
  place(state, 'spitter', 4, 5, 6);
  place(state, 'weaver', 6, 4, 7);
  state.spawnWarnings = [];
  state.log = ['The Ember Tyrant fell. Dawn breaks — the Heartwood still glows.'];
  const ui = baseUi();
  ui.headline = 'VICTORY';
  ui.floaters = [
    { x: 6, y: 7, text: 'NODE!', color: '#ffd94d', age: 0.3 },
  ];
  return { state, ui };
}

export const SCENES = {
  cover: coverScene,
  telegraph: telegraphScene,
  bloom: bloomScene,
  victory: victoryScene,
};
