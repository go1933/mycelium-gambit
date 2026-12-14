// main.js — Mycelium Gambit game controller: owns the state, turns clicks
// and keys into rules.js actions, sequences the enemy phase one telegraph
// at a time, and drives the render loop. Screenshot scenes (?shot=cover)
// come from scenarios.js and render one frozen, deterministic frame.

import {
  BLOOM_MAX, attackUnit, blockStance, canAttack, castBloom, douseTile,
  chooseRelic, endPlayerPhase, beginNextTurn, growTile, healUnit, livingUnits, moveUnit,
  newGame, placeTrap, previewPush, pushUnit, resolveTelegraph,
} from './rules.js';
import { manhattan, unitAt } from './board.js';
import { isMuted, playSound, toggleMute } from './audio.js';
import { attachInput } from './input.js';
import { render } from './render.js';
import { SCENES } from './scenarios.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const shotName = new URLSearchParams(location.search).get('shot');
const staged = shotName && SCENES[shotName] ? SCENES[shotName]() : null;

let state = staged ? staged.state : newGame();
let ui = staged ? staged.ui : freshUi();
let buttons = [];
let lastFrame = performance.now();

function freshUi() {
  return {
    selectedId: state.units.find(u => u.type === 'elder').id,
    mode: 'attack', forecastId: null, hover: null,
    showTutorial: true, headline: null, floaters: [],
    pushPreview: null, bloomPreview: false, busy: false,
    abilities: [], muted: isMuted(),
  };
}

function selectedUnit() {
  return state.units.find(u => u.id === ui.selectedId && u.hp > 0) || null;
}

// Ability buttons for the selected defender, with costs in the label.
function computeAbilities() {
  const unit = selectedUnit();
  if (!unit || state.phase !== 'player') return [];
  const ap = unit.ap >= 1;
  const rich = state.nutrients >= 1;
  const list = [];
  const add = (id, label, enabled) => list.push({ id, label, enabled });
  if (unit.type !== 'heartwood') add('attack', '⚔ Attack · 1 AP', ap);
  if (unit.type === 'bruiser') add('push', '👊 Push · 1 AP', ap);
  if (unit.type === 'elder') add('bloom', '✿ BLOOM ' + state.bloom + '/' + BLOOM_MAX + ' · 1 AP', ap && state.bloom >= BLOOM_MAX);
  if (unit.type === 'weaver') {
    add('grow', '🌱 Grow · 1 AP +1◆', ap && rich && !state.grownThisTurn);
    add('heal', '✚ Heal +3 · 1 AP +1◆', ap && rich);
    add('trap', '✦ Trap · 1 AP +1◆', ap && rich);
  }
  if (unit.type === 'bruiser' || unit.type === 'heartwood') add('block', '🛡 Block · 1 AP', ap && !unit.blocking);
  add('douse', '💧 Douse · 1 AP', ap);
  return list;
}

const FLOATER_STYLE = {
  damage: ['#ff8a8a', t => '-' + (t.match(/takes (\d+)/) || [])[1]],
  heal: ['#7dff9a', t => '+' + (t.match(/\+(\d+)/) || [])[1]],
  grow: ['#53ffd8', () => '✿'],
  bloom: ['#ff9ecb', () => 'BLOOM!'],
  'bloom-gain': ['#ff9ecb', () => '✿+1'],
  ignite: ['#ffb03c', () => 'FIRE!'],
  cut: ['#ffb03c', () => 'CUT!'],
  death: ['#ffffff', () => '☠'],
  collision: ['#ffd94d', () => 'CRASH!'],
  doused: ['#5ee0ff', () => 'DOUSED!'],
  node: ['#ffd94d', () => 'NODE!'],
  harvest: ['#ffd94d', t => '+' + (t.match(/\+(\d+)/) || [])[1] + '◆'],
  spawn: ['#ffb03c', t => t || '!'],
  trap: ['#c99aff', () => 'TRAP -3'],
  gambit: ['#ffd94d', () => 'GAMBIT +1 AP'],
  slam: ['#ff4d4d', () => 'CROSS SLAM!'],
  'boss-down': ['#ffd94d', () => 'TYRANT DOWN! +500'],
  relic: ['#ffd94d', () => 'RELIC DRAFTED!'],
  'relic-offer': ['#ffd94d', () => 'DRAFT A RELIC!'],
  'boss-warning': ['#ff4d4d', () => '⚠ TYRANT NEXT TURN'],
};

function applyEvents(events) {
  for (const event of events) {
    playSound(event.kind);
    const style = FLOATER_STYLE[event.kind];
    if (style && event.x !== undefined) {
      const label = style[1](event.text || '');
      if (label && !label.includes('undefined')) {
        ui.floaters.push({ x: event.x, y: event.y, text: label, color: style[0], age: 0 });
      }
    }
  }
  if (state.phase === 'won') playSound('victory');
  if (state.phase === 'lost') playSound('defeat');
  refreshUi();
}

function refreshUi() {
  ui.abilities = computeAbilities();
  ui.muted = isMuted();
  const forecast = state.units.find(u => u.id === ui.forecastId);
  if (!forecast || forecast.hp <= 0) {
    ui.forecastId = null;
    ui.pushPreview = null;
  }
  const unit = selectedUnit();
  ui.bloomPreview = Boolean(unit && unit.type === 'elder' && state.bloom >= BLOOM_MAX && state.phase === 'player');
}

function selectUnit(unit) {
  ui.selectedId = unit ? unit.id : null;
  ui.mode = 'attack';
  ui.forecastId = null;
  ui.pushPreview = null;
  if (unit) playSound('select');
  refreshUi();
}

// After spending the last AP, hop to the next defender who can still act.
function advanceSelectionIfSpent() {
  const unit = selectedUnit();
  if (unit && unit.ap > 0) return;
  const next = livingUnits(state, 'player').find(u => u.ap > 0);
  if (next) selectUnit(next);
}

function act(events) {
  if (events.length === 0) return false;
  applyEvents(events);
  advanceSelectionIfSpent();
  refreshUi();
  return true;
}

function onTile(x, y) {
  if (ui.busy || state.phase !== 'player' || state.relicChoice) return;
  const clicked = unitAt(state, x, y);
  const unit = selectedUnit();

  if (clicked && clicked.side === 'player') {
    if (unit && ui.mode === 'heal' && clicked.id !== unit.id) {
      if (act(healUnit(state, unit, clicked))) ui.mode = 'attack';
      return;
    }
    selectUnit(clicked);
    return;
  }

  if (!unit) {
    if (clicked) { ui.forecastId = clicked.id; refreshUi(); }
    return;
  }

  if (clicked && clicked.side === 'enemy') {
    if (ui.mode === 'push' && unit.type === 'bruiser' &&
        manhattan(unit.x, unit.y, clicked.x, clicked.y) === 1) {
      if (ui.forecastId === clicked.id && ui.pushPreview) {
        ui.forecastId = null; ui.pushPreview = null;
        act(pushUnit(state, unit, clicked));
      } else {
        ui.forecastId = clicked.id;
        ui.pushPreview = previewPush(state, unit, clicked);
        playSound('select');
        refreshUi();
      }
      return;
    }
    if (ui.mode === 'attack' && canAttack(state, unit, clicked)) {
      if (ui.forecastId === clicked.id) {
        ui.forecastId = null;
        act(attackUnit(state, unit, clicked));
      } else {
        ui.forecastId = clicked.id;
        ui.pushPreview = null;
        playSound('select');
        refreshUi();
      }
      return;
    }
    ui.forecastId = clicked.id;
    ui.pushPreview = null;
    refreshUi();
    return;
  }

  // Empty tile: ability target or a move.
  if (ui.mode === 'grow') { if (act(growTile(state, unit, x, y))) ui.mode = 'attack'; return; }
  if (ui.mode === 'trap') { if (act(placeTrap(state, unit, x, y))) ui.mode = 'attack'; return; }
  if (ui.mode === 'douse') { if (act(douseTile(state, unit, x, y))) ui.mode = 'attack'; return; }
  if (ui.mode === 'attack') {
    ui.forecastId = null;
    act(moveUnit(state, unit, x, y));
  }
}

function onHover(tile) {
  ui.hover = tile;
  if (ui.busy || state.phase !== 'player' || !tile) return;
  const unit = selectedUnit();
  const hovered = unitAt(state, tile.x, tile.y);
  if (!unit || !hovered || hovered.side !== 'enemy') return;
  if (ui.mode === 'push' && unit.type === 'bruiser' &&
      manhattan(unit.x, unit.y, hovered.x, hovered.y) === 1) {
    ui.forecastId = hovered.id;
    ui.pushPreview = previewPush(state, unit, hovered);
  } else if (ui.mode === 'attack' && canAttack(state, unit, hovered)) {
    ui.forecastId = hovered.id;
    ui.pushPreview = null;
  }
  refreshUi();
}

function onButton(id) {
  if (id === 'mute') { toggleMute(); refreshUi(); return; }
  if (id.startsWith('relic:')) { act(chooseRelic(state, id.slice('relic:'.length))); return; }
  if (id === 'restart') { restart(); return; }
  if (ui.busy || state.phase !== 'player') return;
  if (id === 'end-turn') { endTurn(); return; }
  if (!id.startsWith('ability:')) return;
  const ability = id.slice('ability:'.length);
  const unit = selectedUnit();
  if (!unit) return;
  if (ability === 'block') { act(blockStance(state, unit)); return; }
  if (ability === 'bloom') { act(castBloom(state, unit)); return; }
  ui.mode = ability;
  ui.forecastId = null;
  ui.pushPreview = null;
  playSound('select');
  refreshUi();
}

function endTurn() {
  if (ui.busy || state.phase !== 'player' || state.relicChoice) return;
  ui.showTutorial = false;
  ui.forecastId = null;
  ui.pushPreview = null;
  ui.busy = true;
  applyEvents(endPlayerPhase(state));
  // Resolve telegraphs one at a time, in spawn order, so the player can
  // watch every declared attack land (or whiff) where it was promised.
  const queue = livingUnits(state, 'enemy')
    .filter(u => u.telegraph)
    .sort((a, b) => a.id - b.id);
  const step = () => {
    if (state.phase === 'lost' || queue.length === 0) {
      applyEvents(beginNextTurn(state));
      ui.busy = false;
      const first = livingUnits(state, 'player').find(u => u.ap > 0);
      if (first && state.phase === 'player') selectUnit(first);
      refreshUi();
      return;
    }
    const enemy = queue.shift();
    applyEvents(resolveTelegraph(state, enemy));
    setTimeout(step, 620);
  };
  setTimeout(step, 420);
}

function restart() {
  state = newGame();
  ui = freshUi();
  refreshUi();
  playSound('select');
}

function onKey(key) {
  if (key === 'm') { toggleMute(); refreshUi(); return; }
  if (key === 'r') { restart(); return; }
  if (ui.busy || state.phase !== 'player') return;
  if (key === ' ' || key === 'enter') { endTurn(); return; }
  if (key === 'tab') {
    const colony = livingUnits(state, 'player');
    const index = colony.findIndex(u => u.id === ui.selectedId);
    selectUnit(colony[(index + 1) % colony.length]);
    return;
  }
  const digit = Number(key);
  if (state.relicChoice && digit >= 1 && digit <= 3) {
    act(chooseRelic(state, state.relicChoice[digit - 1]));
    return;
  }
  if (digit >= 1 && digit <= 5) {
    const ability = ui.abilities[digit - 1];
    if (ability && ability.enabled) onButton('ability:' + ability.id);
  }
}

attachInput(canvas, () => buttons, { onTile, onButton, onHover, onKey });
refreshUi();
window.mycelium = { get state() { return state; }, get ui() { return ui; } };

function frame(now) {
  const dt = Math.min(100, now - lastFrame);
  lastFrame = now;
  if (!staged) {
    for (const floater of ui.floaters) floater.age += dt / 1100;
    ui.floaters = ui.floaters.filter(f => f.age < 1.15);
  }
  // Staged screenshot scenes render a fixed clock: same pixels every time.
  buttons = render(ctx, state, ui, staged ? 1200 : now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
