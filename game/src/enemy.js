// enemy.js — the ember host: a fixed, deterministic spawn schedule (no dice,
// ever), spawn warnings one turn ahead, and telegraphs. A telegraph stores
// only a direction on the enemy, so pushing an enemy rewrites where its
// declared attack will land — the heart of Mycelium Gambit.

import { DIRS, DIR_NAMES, TERRAIN, directionToward, inBounds, livingUnits, manhattan, tileAt, unitAt } from './board.js';
import { UNIT_TYPES, makeUnit } from './units.js';

export const MAX_ENEMIES_ALIVE = 7;

// Who arrives at the start of each turn, and where. Turn 1 is already on
// the board when the game opens; later waves are warned one turn ahead.
export const SPAWN_SCHEDULE = {
  1: [ { type: 'mite', x: 8, y: 3 }, { type: 'mite', x: 9, y: 5 }, { type: 'archer', x: 9, y: 2 } ],
  2: [ { type: 'borer', x: 0, y: 2 } ],
  3: [ { type: 'mite', x: 9, y: 3 }, { type: 'mite', x: 8, y: 5 } ],
  4: [ { type: 'archer', x: 9, y: 6 }, { type: 'borer', x: 0, y: 6 } ],
  5: [ { type: 'mite', x: 9, y: 4 }, { type: 'sapper', x: 8, y: 2 }, { type: 'archer', x: 9, y: 1 } ],
  6: [ { type: 'borer', x: 0, y: 1 }, { type: 'sapper', x: 9, y: 7 } ],
  // Turn 7 is the boss turn: the Ember Tyrant arrives warned a turn ahead,
  // flanked by a mite and an archer. Survive its cross slams to dawn.
  7: [ { type: 'tyrant', x: 9, y: 4 }, { type: 'mite', x: 8, y: 6 }, { type: 'archer', x: 9, y: 2 } ],
  8: [],
};

export function spawnsForTurn(turn) {
  return (SPAWN_SCHEDULE[turn] || []).map(s => ({ ...s }));
}

// The tiles a telegraph threatens right now, recomputed from the enemy's
// current position every time — this is what a push changes.
export function telegraphTiles(state, enemy) {
  if (!enemy.telegraph || enemy.hp <= 0) return [];
  const dir = DIRS[enemy.telegraph.dir];
  if (enemy.telegraph.kind === 'shot') {
    const tiles = [];
    let x = enemy.x, y = enemy.y;
    for (let step = 0; step < UNIT_TYPES.archer.range; step++) {
      x += dir.x; y += dir.y;
      const tile = tileAt(state, x, y);
      if (!tile || TERRAIN[tile.terrain].blocksShot) break;
      tiles.push({ x, y });
    }
    return tiles;
  }
  const x = enemy.x + dir.x, y = enemy.y + dir.y;
  if (enemy.telegraph.kind === 'slam') {
    // The Tyrant's cross: the tile it faces plus both perpendicular
    // neighbours of that tile. Recomputed from its current position, so
    // one push swings the whole cross onto new ground.
    const perp = dir.x !== 0 ? [{ x: 0, y: -1 }, { x: 0, y: 1 }] : [{ x: -1, y: 0 }, { x: 1, y: 0 }];
    return [{ x, y }, ...perp.map(p => ({ x: x + p.x, y: y + p.y }))]
      .filter(t => {
        const tile = tileAt(state, t.x, t.y);
        return tile && !TERRAIN[tile.terrain].blocksMove;
      });
  }
  return inBounds(x, y) ? [{ x, y }] : [];
}

// Every threatened tile on the board, with who threatens it.
export function dangerZone(state) {
  const danger = [];
  for (const enemy of livingUnits(state, 'enemy')) {
    for (const t of telegraphTiles(state, enemy)) {
      danger.push({ x: t.x, y: t.y, enemyId: enemy.id, kind: enemy.telegraph.kind });
    }
  }
  return danger;
}

export function isTelegraphed(state, x, y, exceptEnemyId) {
  return dangerZone(state).some(d => d.x === x && d.y === y && d.enemyId !== exceptEnemyId);
}

function nearestColonyUnit(state, enemy) {
  let best = null, bestDist = Infinity;
  for (const unit of livingUnits(state, 'player')) {
    const dist = manhattan(enemy.x, enemy.y, unit.x, unit.y);
    // The host hunts the colony's heart: the Heartwood and Elder draw
    // telegraphs from several tiles farther than anyone else.
    const draw = unit.type === 'heartwood' ? -3 : unit.type === 'elder' ? -1.5 : 0;
    if (dist + draw < bestDist) { best = unit; bestDist = dist + draw; }
  }
  return best;
}

// One greedy step toward (or away from) a tile; fixed direction order keeps
// it deterministic. Enemies never enter rock, fire, traps or occupied tiles.
function stepToward(state, enemy, tx, ty, away) {
  const here = manhattan(enemy.x, enemy.y, tx, ty);
  let bestMove = null, bestDist = away ? -1 : here;
  let sideStep = null;
  for (const name of DIR_NAMES) {
    const nx = enemy.x + DIRS[name].x, ny = enemy.y + DIRS[name].y;
    const tile = tileAt(state, nx, ny);
    if (!tile || TERRAIN[tile.terrain].blocksMove || tile.trap) continue;
    // Ember mites wade through their own fire; the rest of the host will not.
    if (tile.fire && enemy.type !== 'mite') continue;
    if (unitAt(state, nx, ny)) continue;
    const dist = manhattan(nx, ny, tx, ty);
    if (away ? dist > bestDist : dist < bestDist) {
      bestDist = dist;
      bestMove = { x: nx, y: ny };
    } else if (!away && dist === here && !sideStep) {
      sideStep = { x: nx, y: ny }; // unclog a blocked lane deterministically
    }
  }
  const move = bestMove || sideStep;
  if (move) { enemy.x = move.x; enemy.y = move.y; return true; }
  return false;
}

// Move each living enemy into position and declare its next telegraph.
// Called when a turn begins (after spawns land), in spawn order.
export function declareTelegraphs(state) {
  const events = [];
  const enemies = livingUnits(state, 'enemy').sort((a, b) => a.id - b.id);
  for (const enemy of enemies) {
    const def = UNIT_TYPES[enemy.type];
    const prey = nearestColonyUnit(state, enemy);
    if (!prey) { enemy.telegraph = null; continue; }

    if (enemy.type === 'mite') {
      // Scuttle up to bite range, then declare the bite direction.
      let steps = def.move;
      while (steps-- > 0 && manhattan(enemy.x, enemy.y, prey.x, prey.y) > 1) {
        if (!stepToward(state, enemy, prey.x, prey.y, false)) break;
      }
      enemy.telegraph = { kind: 'bite', dir: directionToward(enemy.x, enemy.y, prey.x, prey.y) };
    } else if (enemy.type === 'archer') {
      // Keep distance, sidestep onto the prey's row or column (whichever is
      // closer), advance if the prey is beyond bow range, declare the shot.
      const dist = manhattan(enemy.x, enemy.y, prey.x, prey.y);
      if (dist <= 2) {
        stepToward(state, enemy, prey.x, prey.y, true);
      } else if (enemy.x !== prey.x && enemy.y !== prey.y) {
        if (Math.abs(prey.y - enemy.y) <= Math.abs(prey.x - enemy.x)) {
          stepToward(state, enemy, enemy.x, prey.y, false);
        } else {
          stepToward(state, enemy, prey.x, enemy.y, false);
        }
      } else if (dist > UNIT_TYPES.archer.range) {
        stepToward(state, enemy, prey.x, prey.y, false);
      }
      enemy.telegraph = { kind: 'shot', dir: directionToward(enemy.x, enemy.y, prey.x, prey.y) };
    } else if (enemy.type === 'tyrant') {
      // The boss lumbers one tile toward its prey, then declares the cross
      // slam in that direction. Slow, huge, and entirely pushable.
      if (manhattan(enemy.x, enemy.y, prey.x, prey.y) > 1) {
        stepToward(state, enemy, prey.x, prey.y, false);
      }
      enemy.telegraph = { kind: 'slam', dir: directionToward(enemy.x, enemy.y, prey.x, prey.y) };
    } else if (enemy.type === 'sapper') {
      // Hunts the network like a borer, but plants a cinder charge on the
      // tile it faces instead of gnawing: damage plus ignition plus cut.
      let target = null, targetDist = Infinity;
      for (const row of state.tiles) {
        for (const tile of row) {
          if (!tile.network) continue;
          const dist = manhattan(enemy.x, enemy.y, tile.x, tile.y);
          if (dist < targetDist) { target = tile; targetDist = dist; }
        }
      }
      const goal = target && targetDist <= 5 ? target : prey;
      let steps = def.move;
      while (steps-- > 0 && manhattan(enemy.x, enemy.y, goal.x, goal.y) > 1) {
        if (!stepToward(state, enemy, goal.x, goal.y, false)) break;
      }
      const adjacentNetwork = DIR_NAMES
        .map(name => ({ name, tile: tileAt(state, enemy.x + DIRS[name].x, enemy.y + DIRS[name].y) }))
        .find(entry => entry.tile && entry.tile.network && !entry.tile.fire);
      enemy.telegraph = {
        kind: 'charge',
        dir: adjacentNetwork ? adjacentNetwork.name : directionToward(enemy.x, enemy.y, prey.x, prey.y),
      };
    } else if (enemy.type === 'borer') {
      // Prefer chewing the network: head for the nearest grown tile.
      let target = null, targetDist = Infinity;
      for (const row of state.tiles) {
        for (const tile of row) {
          if (!tile.network) continue;
          const dist = manhattan(enemy.x, enemy.y, tile.x, tile.y);
          if (dist < targetDist) { target = tile; targetDist = dist; }
        }
      }
      const goal = target && targetDist <= 4 ? target : prey;
      let steps = def.move;
      while (steps-- > 0 && manhattan(enemy.x, enemy.y, goal.x, goal.y) > 1) {
        if (!stepToward(state, enemy, goal.x, goal.y, false)) break;
      }
      const adjacentNetwork = DIR_NAMES
        .map(name => ({ name, tile: tileAt(state, enemy.x + DIRS[name].x, enemy.y + DIRS[name].y) }))
        .find(entry => entry.tile && entry.tile.network && !entry.tile.fire);
      if (adjacentNetwork) {
        enemy.telegraph = { kind: 'cut', dir: adjacentNetwork.name };
      } else {
        enemy.telegraph = { kind: 'bite', dir: directionToward(enemy.x, enemy.y, prey.x, prey.y) };
      }
    }
    events.push({ kind: 'declare', unitId: enemy.id, x: enemy.x, y: enemy.y });
  }
  return events;
}

// Land this turn's warned spawns. A blocked spawn tile shifts to the nearest
// free tile (fixed scan order); overflow past the alive cap queues for later.
export function landSpawns(state, warnings) {
  const events = [];
  for (const warning of warnings) {
    // The boss always arrives on its warned turn, cap or no cap.
    if (warning.type !== 'tyrant' && livingUnits(state, 'enemy').length >= MAX_ENEMIES_ALIVE) {
      state.spawnQueue.push({ type: warning.type, x: warning.x, y: warning.y });
      events.push({ kind: 'queued', x: warning.x, y: warning.y, text: 'QUEUED' });
      continue;
    }
    const spot = nearestFreeSpawnTile(state, warning.x, warning.y);
    if (!spot) {
      state.spawnQueue.push({ type: warning.type, x: warning.x, y: warning.y });
      continue;
    }
    const enemy = makeUnit(warning.type, spot.x, spot.y, state.nextId++);
    enemy.bornTurn = state.turn;
    state.units.push(enemy);
    events.push({ kind: 'spawn', unitId: enemy.id, x: spot.x, y: spot.y, text: UNIT_TYPES[warning.type].short + '!' });
    // A spore trap does not care who just arrived.
    const tile = tileAt(state, spot.x, spot.y);
    if (tile.trap) {
      tile.trap = false;
      enemy.hp -= 3;
      events.push({ kind: 'trap', unitId: enemy.id, x: spot.x, y: spot.y, text: 'TRAP -3' });
      if (enemy.hp <= 0) state.neutralized++;
    }
  }
  return events;
}

function nearestFreeSpawnTile(state, x, y) {
  for (let radius = 0; radius <= 4; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.abs(dx) + Math.abs(dy) !== radius) continue;
        const nx = x + dx, ny = y + dy;
        const tile = tileAt(state, nx, ny);
        if (!tile || TERRAIN[tile.terrain].blocksMove) continue;
        if (unitAt(state, nx, ny)) continue;
        return { x: nx, y: ny };
      }
    }
  }
  return null;
}
