// rules.js — the deterministic heart of Mycelium Gambit: action points,
// movement ranges, the damage forecast (which resolution obeys exactly),
// pushes, growing, healing, Bloom, telegraph resolution and scoring.
// Every function is pure with respect to the outside world: state in,
// events out. No DOM, no timers, no dice rolls anywhere.

import {
  BOARD_H, BOARD_W, DIRS, DIR_NAMES, LAST_TURN, TERRAIN,
  buildTiles, canGrowOn, connectedNetwork, connectedNodes, inBounds,
  lineClear, livingUnits, manhattan, tileAt, tileKey, unitAt,
} from './board.js';
import { COLONY_START, RELICS, UNIT_TYPES, makeUnit, triangleBonus } from './units.js';
import { declareTelegraphs, isTelegraphed, landSpawns, spawnsForTurn, telegraphTiles } from './enemy.js';

export const BLOOM_MAX = 6;
export const BONUS_CAP = 2;

export function newGame() {
  const state = {
    turn: 1,
    phase: 'player', // 'player' | 'enemy' | 'won' | 'lost'
    tiles: buildTiles(),
    units: [],
    nextId: 1,
    nutrients: 3,
    bloom: 0,
    bloomGainedThisTurn: 0,
    bloomEventsThisTurn: [],
    grownThisTurn: false,
    neutralized: 0,
    gambits: 0,
    relic: null, // drafted at the start of turn 4 (see chooseRelic)
    relicChoice: null, // ['thorn','deep','lantern'] while the draft is open
    bossSlain: false,
    turnsSurvived: 0,
    spawnQueue: [],
    spawnWarnings: [],
    log: ['Turn 1 — the ember host is coming. Protect the Heartwood!'],
  };
  for (const start of COLONY_START) {
    state.units.push(makeUnit(start.type, start.x, start.y, state.nextId++));
  }
  landSpawns(state, spawnsForTurn(1));
  declareTelegraphs(state);
  state.spawnWarnings = spawnsForTurn(2);
  return state;
}

function note(state, events, kind, x, y, text) {
  const event = { kind, x, y, text };
  events.push(event);
  if (text) state.log.push(text);
  return event;
}

// ---------------------------------------------------------------- movement

// Dijkstra over terrain costs. Occupied tiles and rock block; pond costs 2.
export function reachableTiles(state, unit, budget) {
  const costs = new Map();
  const startKey = tileKey(unit.x, unit.y);
  costs.set(startKey, 0);
  const frontier = [{ x: unit.x, y: unit.y, cost: 0 }];
  while (frontier.length > 0) {
    frontier.sort((a, b) => a.cost - b.cost);
    const current = frontier.shift();
    if (current.cost > costs.get(tileKey(current.x, current.y))) continue;
    for (const name of DIR_NAMES) {
      const nx = current.x + DIRS[name].x, ny = current.y + DIRS[name].y;
      const tile = tileAt(state, nx, ny);
      if (!tile || TERRAIN[tile.terrain].blocksMove) continue;
      const occupant = unitAt(state, nx, ny);
      if (occupant && occupant.id !== unit.id) continue;
      const cost = current.cost + TERRAIN[tile.terrain].moveCost;
      if (cost > budget) continue;
      const key = tileKey(nx, ny);
      if (costs.get(key) === undefined || cost < costs.get(key)) {
        costs.set(key, cost);
        frontier.push({ x: nx, y: ny, cost });
      }
    }
  }
  costs.delete(startKey);
  return costs; // Map "x,y" -> movement cost
}

export function moveUnit(state, unit, x, y) {
  const events = [];
  const def = UNIT_TYPES[unit.type];
  if (unit.ap < 1 || def.move === 0) return events;
  const costs = reachableTiles(state, unit, def.move * 2);
  const cost = costs.get(tileKey(x, y));
  if (cost === undefined) return events;
  if (cost <= def.move) {
    unit.ap -= 1;
  } else if (unit.ap >= 2) {
    unit.ap = 0; // dash: both action points, no action afterwards
    note(state, events, 'dash', x, y, UNIT_TYPES[unit.type].name + ' dashes.');
  } else {
    return events;
  }
  unit.x = x; unit.y = y;
  events.push({ kind: 'move', unitId: unit.id, x, y });
  return events;
}

// ---------------------------------------------------------------- forecast

// The damage forecast panel and the actual hit read from this one function,
// so what the panel promises is exactly what resolution deals.
export function forecastDamage(state, attacker, defender) {
  const def = UNIT_TYPES[attacker.type];
  const connected = connectedNetwork(state);
  // Thorn Cap relic: Bruiser and Elder hit one harder, in forecast and fact.
  const base = def.damage +
    (state.relic === 'thorn' && (attacker.type === 'bruiser' || attacker.type === 'elder') ? 1 : 0);
  const triangle = triangleBonus(attacker.type, defender.type);

  // Network crit: attacker stands on mycelium wired back to the Elder.
  const crit = connected.has(tileKey(attacker.x, attacker.y)) ? 2 : 0;

  // Chain: a connected ally (not the attacker) stands beside the target.
  const chainAlly = livingUnits(state, attacker.side).find(ally =>
    ally.id !== attacker.id &&
    manhattan(ally.x, ally.y, defender.x, defender.y) === 1 &&
    connected.has(tileKey(ally.x, ally.y)));
  const chain = chainAlly ? 1 : 0;

  // Root cover: -1 against ranged attacks, unless flanked by an adjacent ally.
  const defenderTile = tileAt(state, defender.x, defender.y);
  const ranged = def.range > 1;
  const flanked = livingUnits(state, attacker.side).some(ally =>
    ally.id !== attacker.id && manhattan(ally.x, ally.y, defender.x, defender.y) === 1);
  const cover = ranged && defenderTile && TERRAIN[defenderTile.terrain].cover && !flanked ? -1 : 0;

  // Lantern Crown relic raises the bonus cap so crit+chain+triangle stack.
  const bonusCap = state.relic === 'lantern' ? BONUS_CAP + 1 : BONUS_CAP;
  const positiveBonus = Math.min(bonusCap, Math.max(0, triangle) + crit + chain);
  const negative = Math.min(0, triangle) + cover;
  const total = Math.max(1, base + positiveBonus + negative);
  return {
    base, triangle, crit, chain, cover,
    chainAllyId: chainAlly ? chainAlly.id : null,
    flanked, capped: Math.max(0, triangle) + crit + chain > bonusCap, bonusCap,
    total,
    lethal: total >= defender.hp,
    // The Gambit: a lethal hit that is BOTH a network crit and a chain
    // refunds 1 AP (once per defender per turn). The forecast promises it,
    // resolution pays it — same function, no surprises.
    gambit: total >= defender.hp && crit > 0 && chain > 0 && !attacker.gambitUsed,
  };
}

export function canAttack(state, attacker, defender) {
  const def = UNIT_TYPES[attacker.type];
  if (def.damage === 0 || attacker.ap < 1 || defender.hp <= 0) return false;
  const dist = manhattan(attacker.x, attacker.y, defender.x, defender.y);
  if (dist > def.range) return false;
  if (def.range > 1) {
    if (attacker.x !== defender.x && attacker.y !== defender.y) return false;
    if (!lineClear(state, attacker.x, attacker.y, defender.x, defender.y)) return false;
  }
  return true;
}

// Tiles an attacker could strike from where it stands (for the range ring).
export function attackRangeTiles(state, unit) {
  const def = UNIT_TYPES[unit.type];
  const tiles = [];
  if (def.damage === 0) return tiles;
  for (let y = 0; y < BOARD_H; y++) {
    for (let x = 0; x < BOARD_W; x++) {
      const dist = manhattan(unit.x, unit.y, x, y);
      if (dist === 0 || dist > def.range) continue;
      if (def.range > 1) {
        if (unit.x !== x && unit.y !== y) continue;
        if (!lineClear(state, unit.x, unit.y, x, y)) continue;
      }
      tiles.push({ x, y });
    }
  }
  return tiles;
}

function dealDamage(state, events, target, amount, cause) {
  if (target.hp <= 0 || amount <= 0) return;
  target.hp -= amount;
  note(state, events, 'damage', target.x, target.y,
    UNIT_TYPES[target.type].name + ' takes ' + amount + (cause ? ' (' + cause + ')' : '') + '.');
  if (target.hp <= 0) {
    target.telegraph = null;
    if (target.side === 'enemy') state.neutralized++;
    if (target.type === 'tyrant') {
      state.bossSlain = true;
      note(state, events, 'boss-down', target.x, target.y,
        'THE EMBER TYRANT FALLS! +500 score.');
    }
    note(state, events, 'death', target.x, target.y, UNIT_TYPES[target.type].name + ' is neutralized!');
  }
}

export function attackUnit(state, attacker, defender) {
  const events = [];
  if (!canAttack(state, attacker, defender)) return events;
  const forecast = forecastDamage(state, attacker, defender);
  attacker.ap -= 1;
  events.push({ kind: 'attack', unitId: attacker.id, x: defender.x, y: defender.y, forecast });
  dealDamage(state, events, defender, forecast.total, 'forecast ' + forecast.total);
  if (forecast.gambit && defender.hp <= 0) {
    attacker.gambitUsed = true;
    attacker.ap = Math.min(2, attacker.ap + 1);
    state.gambits = (state.gambits || 0) + 1;
    note(state, events, 'gambit', attacker.x, attacker.y,
      'GAMBIT! ' + UNIT_TYPES[attacker.type].name +
      ' crit-chained the kill and regains 1 AP.');
  }
  if (forecast.crit > 0) gainBloom(state, events, 'crit', attacker.x, attacker.y);
  if (forecast.chain > 0) gainBloom(state, events, 'chain', defender.x, defender.y);
  checkGameEnd(state, events);
  return events;
}

// ------------------------------------------------------------------- push

// What happens if the Bruiser shoves this enemy one tile. The preview and
// the shove share this, including the warning when the landing tile is
// telegraphed by somebody else.
export function previewPush(state, pusher, enemy) {
  const dirName = enemy.x !== pusher.x
    ? (enemy.x > pusher.x ? 'right' : 'left')
    : (enemy.y > pusher.y ? 'down' : 'up');
  const dir = DIRS[dirName];
  const destX = enemy.x + dir.x, destY = enemy.y + dir.y;
  const destTile = tileAt(state, destX, destY);
  const occupant = destTile ? unitAt(state, destX, destY) : null;
  const blocked = !destTile || TERRAIN[destTile.terrain].blocksMove || occupant !== null;
  return {
    dirName, destX, destY, blocked,
    intoFire: !blocked && destTile.fire,
    intoPond: !blocked && destTile.terrain === 'pond',
    intoTrap: !blocked && destTile.trap,
    landsInDanger: !blocked && isTelegraphed(state, destX, destY, enemy.id),
    occupantId: occupant ? occupant.id : null,
  };
}

export function pushUnit(state, pusher, enemy) {
  const events = [];
  if (pusher.ap < 1 || manhattan(pusher.x, pusher.y, enemy.x, enemy.y) !== 1) return events;
  const preview = previewPush(state, pusher, enemy);
  pusher.ap -= 1;
  events.push({ kind: 'push', unitId: pusher.id, x: enemy.x, y: enemy.y, preview });

  if (preview.blocked) {
    // Slammed into rock, a unit, or the board edge: both sides bruise.
    note(state, events, 'collision', enemy.x, enemy.y, 'Collision! Both take 1.');
    dealDamage(state, events, enemy, 1, 'collision');
    if (preview.occupantId !== null) {
      const occupant = state.units.find(u => u.id === preview.occupantId);
      if (occupant) dealDamage(state, events, occupant, 1, 'collision');
    }
    dealDamage(state, events, pusher, 1, 'collision');
    checkGameEnd(state, events);
    return events;
  }

  enemy.x = preview.destX;
  enemy.y = preview.destY;
  const destTile = tileAt(state, enemy.x, enemy.y);
  note(state, events, 'shoved', enemy.x, enemy.y,
    UNIT_TYPES[enemy.type].name + ' shoved ' + preview.dirName + ' — its telegraph now points elsewhere.');

  if (preview.intoFire) {
    destTile.fire = false;
    destTile.network = false;
    destTile.scorchedUntil = state.turn + 2;
    dealDamage(state, events, enemy, 2, 'fire');
  }
  if (preview.intoPond && (enemy.type === 'mite' || enemy.type === 'sapper')) {
    enemy.telegraph = null;
    dealDamage(state, events, enemy, 3, 'doused');
    note(state, events, 'doused', enemy.x, enemy.y,
      'The ' + UNIT_TYPES[enemy.type].name + ' is doused — telegraph cancelled!');
  } else if (preview.intoPond && enemy.type === 'tyrant') {
    // Too big to douse: the pond scalds it, but the cross slam still falls.
    dealDamage(state, events, enemy, 2, 'scalded');
    note(state, events, 'doused', enemy.x, enemy.y,
      'The Tyrant is scalded — but its slam still falls from here!');
  }
  if (preview.intoTrap) {
    destTile.trap = false;
    dealDamage(state, events, enemy, 3, 'spore trap');
  }
  checkGameEnd(state, events);
  return events;
}

// ------------------------------------------------------- colony abilities

export function growTile(state, weaver, x, y) {
  const events = [];
  const tile = tileAt(state, x, y);
  if (weaver.ap < 1 || state.nutrients < 1 || state.grownThisTurn) return events;
  if (!canGrowOn(state, tile)) return events;
  if (manhattan(weaver.x, weaver.y, x, y) > 2) return events;
  const connectedBefore = connectedNodes(state).length;
  weaver.ap -= 1;
  state.nutrients -= 1;
  state.grownThisTurn = true;
  tile.network = true;
  note(state, events, 'grow', x, y, 'Mycelium spreads.');
  gainBloom(state, events, 'grow', x, y);
  if (connectedNodes(state).length > connectedBefore) {
    gainBloom(state, events, 'node', x, y);
    note(state, events, 'node', x, y, 'Nutrient node connected!');
  }
  return events;
}

export function healUnit(state, weaver, ally) {
  const events = [];
  if (weaver.ap < 1 || state.nutrients < 1 || ally.hp <= 0 || ally.hp >= ally.maxHp) return events;
  if (manhattan(weaver.x, weaver.y, ally.x, ally.y) > 2) return events;
  weaver.ap -= 1;
  state.nutrients -= 1;
  const healed = Math.min(3, ally.maxHp - ally.hp);
  ally.hp += healed;
  note(state, events, 'heal', ally.x, ally.y, UNIT_TYPES[ally.type].name + ' healed +' + healed + '.');
  if (connectedNetwork(state).has(tileKey(ally.x, ally.y))) {
    gainBloom(state, events, 'heal', ally.x, ally.y);
  }
  return events;
}

export function placeTrap(state, weaver, x, y) {
  const events = [];
  const tile = tileAt(state, x, y);
  if (weaver.ap < 1 || state.nutrients < 1 || !tile) return events;
  if (tile.trap || tile.fire || TERRAIN[tile.terrain].blocksMove) return events;
  if (manhattan(weaver.x, weaver.y, x, y) > 2) return events;
  weaver.ap -= 1;
  state.nutrients -= 1;
  tile.trap = true;
  note(state, events, 'trap-set', x, y, 'Spore trap set (3 damage).');
  return events;
}

export function douseTile(state, unit, x, y) {
  const events = [];
  const tile = tileAt(state, x, y);
  if (unit.ap < 1 || !tile || !tile.fire) return events;
  if (manhattan(unit.x, unit.y, x, y) > 1) return events;
  unit.ap -= 1;
  tile.fire = false;
  tile.scorchedUntil = state.turn + 1;
  note(state, events, 'douse', x, y, 'Fire doused.');
  gainBloom(state, events, 'douse', x, y);
  return events;
}

export function blockStance(state, unit) {
  const events = [];
  if (unit.ap < 1 || unit.blocking) return events;
  unit.ap -= 1;
  unit.blocking = true;
  note(state, events, 'block', unit.x, unit.y, UNIT_TYPES[unit.type].name + ' braces (-2 damage taken).');
  return events;
}

// Tiles Bloom would grow from the Elder: radius 2, empty of pond and rock.
export function bloomTiles(state) {
  const elder = state.units.find(u => u.type === 'elder' && u.hp > 0);
  if (!elder) return [];
  const tiles = [];
  for (let y = 0; y < BOARD_H; y++) {
    for (let x = 0; x < BOARD_W; x++) {
      if (manhattan(elder.x, elder.y, x, y) > 2) continue;
      const tile = tileAt(state, x, y);
      if (canGrowOn(state, tile)) tiles.push({ x, y });
    }
  }
  return tiles;
}

export function castBloom(state, elder) {
  const events = [];
  if (elder.ap < 1 || state.bloom < BLOOM_MAX) return events;
  elder.ap -= 1;
  state.bloom = 0;
  const connectedBefore = connectedNodes(state).length;
  for (const spot of bloomTiles(state)) {
    state.tiles[spot.y][spot.x].network = true;
    events.push({ kind: 'grow', x: spot.x, y: spot.y });
  }
  const connected = connectedNetwork(state);
  for (const ally of livingUnits(state, 'player')) {
    if (connected.has(tileKey(ally.x, ally.y)) && ally.hp < ally.maxHp) {
      ally.hp = Math.min(ally.maxHp, ally.hp + 2);
      note(state, events, 'heal', ally.x, ally.y, UNIT_TYPES[ally.type].name + ' blooms +2 HP.');
    }
  }
  if (connectedNodes(state).length > connectedBefore) {
    note(state, events, 'node', elder.x, elder.y, 'Bloom wired a nutrient node in!');
  }
  note(state, events, 'bloom', elder.x, elder.y, 'BLOOM! The network surges outward.');
  return events;
}

// Bloom meter: +1 per distinct kind of good deed, at most +2 per turn.
export function gainBloom(state, events, kind, x, y) {
  if (state.bloom >= BLOOM_MAX) return;
  if (state.bloomGainedThisTurn >= 2) return;
  if (state.bloomEventsThisTurn.includes(kind)) return;
  state.bloomEventsThisTurn.push(kind);
  state.bloomGainedThisTurn++;
  state.bloom++;
  note(state, events, 'bloom-gain', x, y, 'Bloom ' + state.bloom + '/' + BLOOM_MAX + ' (' + kind + ').');
}

// ------------------------------------------------------------ enemy phase

// Resolve one enemy's telegraph against the board as it stands NOW.
// Returns events; the caller steps through enemies in spawn-id order.
export function resolveTelegraph(state, enemy) {
  const events = [];
  if (enemy.hp <= 0 || !enemy.telegraph) return events;
  const kind = enemy.telegraph.kind;
  const tiles = telegraphTiles(state, enemy);
  enemy.telegraph = null;

  if (kind === 'cut') {
    const spot = tiles[0];
    const tile = spot ? tileAt(state, spot.x, spot.y) : null;
    if (tile && tile.network) {
      tile.network = false;
      note(state, events, 'cut', spot.x, spot.y, 'The Borer severs the network!');
    } else {
      note(state, events, 'whiff', enemy.x, enemy.y, 'The Borer gnaws at empty earth.');
    }
    return events;
  }

  if (kind === 'shot') {
    for (const spot of tiles) {
      const victim = unitAt(state, spot.x, spot.y);
      if (!victim) continue;
      if (victim.side === 'player') {
        const tile = tileAt(state, victim.x, victim.y);
        let damage = UNIT_TYPES.archer.damage;
        if (TERRAIN[tile.terrain].cover) damage -= 1;
        if (victim.blocking) damage -= 2;
        dealDamage(state, events, victim, Math.max(0, damage), 'ash arrow');
      } else {
        note(state, events, 'blocked-shot', spot.x, spot.y, 'The arrow thuds into its own host.');
      }
      break; // first unit in line stops the arrow
    }
    return events;
  }

  if (kind === 'slam') {
    // The Tyrant's cross falls where it stands NOW: every tile takes the
    // slam, ignites, and loses its mycelium. Its own host is not spared.
    note(state, events, 'slam', enemy.x, enemy.y, 'The Ember Tyrant slams the cross!');
    for (const spot of tiles) {
      const victim = unitAt(state, spot.x, spot.y);
      const tile = tileAt(state, spot.x, spot.y);
      if (victim && victim.id !== enemy.id) {
        let damage = UNIT_TYPES.tyrant.damage;
        if (victim.side === 'player' && victim.blocking) damage -= 2;
        dealDamage(state, events, victim, Math.max(0, damage), 'cross slam');
      }
      if (tile && tile.terrain !== 'pond' && !TERRAIN[tile.terrain].blocksMove) {
        tile.fire = true;
        tile.network = false;
      }
    }
    checkGameEnd(state, events);
    return events;
  }

  if (kind === 'charge') {
    // The Sapper's cinder charge: damage on the tile, ignition, network cut.
    const spot = tiles[0];
    const tile = spot ? tileAt(state, spot.x, spot.y) : null;
    if (!spot || !tile || tile.terrain === 'pond') {
      note(state, events, 'whiff', enemy.x, enemy.y, 'The cinder charge fizzles in the pond.');
      return events;
    }
    const victim = unitAt(state, spot.x, spot.y);
    if (victim) {
      let damage = UNIT_TYPES.sapper.damage;
      if (victim.side === 'player' && victim.blocking) damage -= 2;
      dealDamage(state, events, victim, Math.max(0, damage), 'cinder charge');
    }
    if (!TERRAIN[tile.terrain].blocksMove) {
      tile.fire = true;
      tile.network = false;
      note(state, events, 'ignite', spot.x, spot.y, 'The cinder charge ignites — network severed!');
    }
    checkGameEnd(state, events);
    return events;
  }

  // bite: mite burns the tile, borer just bites
  const spot = tiles[0];
  if (!spot) return events;
  const victim = unitAt(state, spot.x, spot.y);
  const tile = tileAt(state, spot.x, spot.y);
  if (victim && victim.side === 'player') {
    let damage = UNIT_TYPES[enemy.type].damage;
    if (victim.blocking) damage -= 2;
    dealDamage(state, events, victim, Math.max(0, damage), enemy.type === 'mite' ? 'ember bite' : 'gnaw');
  } else if (victim) {
    note(state, events, 'friendly-bite', spot.x, spot.y, 'The bite lands on its own host!');
    dealDamage(state, events, victim, UNIT_TYPES[enemy.type].damage, 'friendly fire');
  }
  if (enemy.type === 'mite' && tile && tile.terrain !== 'pond' && !TERRAIN[tile.terrain].blocksMove) {
    tile.fire = true;
    tile.network = false;
    note(state, events, 'ignite', spot.x, spot.y, 'The tile catches fire!');
  }
  return events;
}

// End of the player phase: harvest nutrients, let fires burn down to
// scorched earth, then hand over to the enemy phase.
export function endPlayerPhase(state) {
  const events = [];
  const nodes = connectedNodes(state);
  if (nodes.length > 0) {
    state.nutrients += nodes.length;
    note(state, events, 'harvest', nodes[0].x, nodes[0].y,
      '+' + nodes.length + ' nutrients from connected nodes.');
  }
  for (const row of state.tiles) {
    for (const tile of row) {
      if (tile.fire) {
        tile.fire = false;
        tile.network = false;
        tile.scorchedUntil = state.turn + 2;
      }
    }
  }
  state.phase = 'enemy';
  return events;
}

// After every telegraph has resolved: check the ending, advance the turn,
// land warned spawns, declare fresh telegraphs, refresh the colony.
export function beginNextTurn(state) {
  const events = [];
  state.turnsSurvived = state.turn;
  if (checkGameEnd(state, events)) return events;
  if (state.turn >= LAST_TURN) {
    state.phase = 'won';
    note(state, events, 'victory', 4, 3, 'Dawn breaks. The Heartwood still glows — you win!');
    return events;
  }
  state.turn++;
  const warnings = state.spawnWarnings;
  events.push(...landSpawns(state, warnings));
  // Queued overflow tries again alongside this turn's arrivals.
  if (state.spawnQueue.length > 0) {
    const queued = state.spawnQueue.splice(0, state.spawnQueue.length);
    events.push(...landSpawns(state, queued));
  }
  state.spawnWarnings = spawnsForTurn(state.turn + 1);
  events.push(...declareTelegraphs(state));
  for (const ally of livingUnits(state, 'player')) {
    ally.ap = 2;
    ally.blocking = false;
    ally.gambitUsed = false;
  }
  state.grownThisTurn = false;
  state.bloomGainedThisTurn = 0;
  state.bloomEventsThisTurn = [];
  state.phase = 'player';
  note(state, events, 'turn', 4, 0, 'Turn ' + state.turn + ' of ' + LAST_TURN + ' — your move.');
  if (state.turn === 4 && !state.relic && !state.relicChoice) {
    // Mid-run draft: one of three permanent relics, chosen before play
    // continues (the controller refuses End Turn while the draft is open).
    state.relicChoice = ['thorn', 'deep', 'lantern'];
    note(state, events, 'relic-offer', 4, 3,
      'The colony blooms a relic — draft one of three!');
  }
  if (state.turn === 6) {
    note(state, events, 'boss-warning', 9, 4,
      '⚠ The Ember Tyrant arrives next turn — cross slam, 18 HP!');
  }
  checkGameEnd(state, events);
  return events;
}

export function checkGameEnd(state, events) {
  const heartwood = state.units.find(u => u.type === 'heartwood');
  const elder = state.units.find(u => u.type === 'elder');
  if (state.phase === 'won' || state.phase === 'lost') return true;
  if ((heartwood && heartwood.hp <= 0) || (elder && elder.hp <= 0)) {
    state.phase = 'lost';
    const fallen = heartwood.hp <= 0 ? 'Heartwood' : 'Elder Cap';
    note(state, events, 'defeat', 4, 3, 'The ' + fallen + ' has fallen. The forest goes dark.');
    return true;
  }
  return false;
}

// Draft one relic (turn 4). Effects are immediate and permanent; Thorn and
// Lantern flow through forecastDamage, Deep Roots through unit HP.
export function chooseRelic(state, relicId) {
  const events = [];
  if (!state.relicChoice || !state.relicChoice.includes(relicId)) return events;
  state.relic = relicId;
  state.relicChoice = null;
  if (relicId === 'deep') {
    for (const ally of livingUnits(state, 'player')) {
      if (ally.type === 'heartwood' || ally.type === 'elder') ally.maxHp += 4;
      ally.hp = Math.min(ally.maxHp, ally.hp + 3);
    }
  }
  note(state, events, 'relic', 4, 3,
    'Relic drafted: ' + RELICS[relicId].name + ' — ' + RELICS[relicId].blurb);
  return events;
}

export { RELICS };

// ------------------------------------------------------------------ score

export function scoreGame(state) {
  const hpOf = type => {
    const unit = state.units.find(u => u.type === type);
    return unit ? Math.max(0, unit.hp) : 0;
  };
  if (state.phase === 'won') {
    const others = livingUnits(state, 'player')
      .filter(u => u.type !== 'heartwood' && u.type !== 'elder')
      .reduce((sum, u) => sum + u.hp, 0);
    const lines = [
      ['Survived all 8 turns', 1000],
      ['Heartwood HP x50', hpOf('heartwood') * 50],
      ['Elder Cap HP x20', hpOf('elder') * 20],
      ['Colony HP x10', others * 10],
      ['Connected nodes x100', connectedNodes(state).length * 100],
      ['Enemies neutralized x75', state.neutralized * 75],
      ['Gambits landed x100', (state.gambits || 0) * 100],
      ['Ember Tyrant slain', state.bossSlain ? 500 : 0],
    ];
    return { won: true, lines, total: lines.reduce((s, [, v]) => s + v, 0) };
  }
  const lines = [
    ['Full turns survived x100', state.turnsSurvived * 100],
    ['Enemies neutralized x50', state.neutralized * 50],
  ];
  return { won: false, lines, total: lines.reduce((s, [, v]) => s + v, 0) };
}

export { inBounds, tileAt, unitAt, livingUnits, manhattan, connectedNetwork, connectedNodes };
