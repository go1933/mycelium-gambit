// board.js — the 10x8 forest floor: terrain layout, tile queries, and the
// glowing mycelium network (which tiles are connected back to the Elder Cap).
// Pure data and pure functions; no DOM, no randomness, safe to import in Node.

export const BOARD_W = 10;
export const BOARD_H = 8;
export const LAST_TURN = 8;

// Terrain kinds. A tile also carries live flags: network (mycelium grown on
// it), fire (burning this turn), scorchedUntil (turn when it can regrow),
// trap (a spore trap waits here), node (a nutrient node sits here).
export const TERRAIN = {
  floor:    { name: 'Forest floor', moveCost: 1, blocksMove: false, blocksShot: false, canGrow: true },
  rock:     { name: 'Rock',         moveCost: 99, blocksMove: true,  blocksShot: true,  canGrow: false },
  root:     { name: 'Root tangle',  moveCost: 1, blocksMove: false, blocksShot: false, canGrow: true, cover: true },
  pond:     { name: 'Pond',         moveCost: 2, blocksMove: false, blocksShot: false, canGrow: false },
};

// Hand-drawn map. Legend: . floor, # rock, r root tangle, ~ pond, N nutrient node.
const MAP_ROWS = [
  '...N......',
  '....#.r.~N',
  '..r..~....',
  '..........',
  '.....r.#..',
  '...#......',
  '.r....~#..',
  '......N..N',
];

// The network the colony starts with, around the Heartwood and the Elder.
const START_NETWORK = [
  [1, 3], [2, 3], [3, 3], [4, 3],
  [1, 4], [2, 4], [3, 4], [4, 4],
  [2, 2], [3, 2], [2, 5], [3, 5],
];

export function tileKey(x, y) { return x + ',' + y; }
export function inBounds(x, y) { return x >= 0 && y >= 0 && x < BOARD_W && y < BOARD_H; }
export function manhattan(ax, ay, bx, by) { return Math.abs(ax - bx) + Math.abs(ay - by); }

export const DIRS = {
  up:    { x: 0, y: -1, arrow: '▲' },
  down:  { x: 0, y: 1,  arrow: '▼' },
  left:  { x: -1, y: 0, arrow: '◀' },
  right: { x: 1, y: 0,  arrow: '▶' },
};
export const DIR_NAMES = ['up', 'right', 'down', 'left'];

// Dominant-axis direction from one tile toward another (ties go horizontal).
export function directionToward(fromX, fromY, toX, toY) {
  const dx = toX - fromX, dy = toY - fromY;
  if (dx === 0 && dy === 0) return 'right';
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}

export function buildTiles() {
  const tiles = [];
  for (let y = 0; y < BOARD_H; y++) {
    const row = [];
    for (let x = 0; x < BOARD_W; x++) {
      const glyph = MAP_ROWS[y][x];
      const terrain = glyph === '#' ? 'rock' : glyph === 'r' ? 'root' : glyph === '~' ? 'pond' : 'floor';
      row.push({
        x, y, terrain,
        node: glyph === 'N',
        network: false,
        fire: false,
        scorchedUntil: 0,
        trap: false,
      });
    }
    tiles.push(row);
  }
  for (const [x, y] of START_NETWORK) tiles[y][x].network = true;
  return tiles;
}

export function tileAt(state, x, y) {
  return inBounds(x, y) ? state.tiles[y][x] : null;
}

export function unitAt(state, x, y) {
  return state.units.find(u => u.hp > 0 && u.x === x && u.y === y) || null;
}

export function livingUnits(state, side) {
  return state.units.filter(u => u.hp > 0 && (side === undefined || u.side === side));
}

export function findUnit(state, type) {
  return state.units.find(u => u.type === type && u.hp > 0) || null;
}

// Every network tile reachable from the Elder Cap through other network
// tiles. Ponds, fire and scorched earth never carry the network, so a cut
// anywhere on the path disconnects everything beyond it.
export function connectedNetwork(state) {
  const connected = new Set();
  const elder = findUnit(state, 'elder');
  if (!elder) return connected;
  const queue = [[elder.x, elder.y]];
  connected.add(tileKey(elder.x, elder.y));
  while (queue.length > 0) {
    const [x, y] = queue.shift();
    for (const name of DIR_NAMES) {
      const nx = x + DIRS[name].x, ny = y + DIRS[name].y;
      const tile = tileAt(state, nx, ny);
      if (!tile || connected.has(tileKey(nx, ny))) continue;
      if (tile.network && !tile.fire) {
        connected.add(tileKey(nx, ny));
        queue.push([nx, ny]);
      }
    }
  }
  return connected;
}

export function isConnected(state, x, y) {
  return connectedNetwork(state).has(tileKey(x, y));
}

// Nutrient nodes currently wired into the Elder's network.
export function connectedNodes(state) {
  const connected = connectedNetwork(state);
  const nodes = [];
  for (const row of state.tiles) {
    for (const tile of row) {
      if (tile.node && connected.has(tileKey(tile.x, tile.y))) nodes.push(tile);
    }
  }
  return nodes;
}

// Can mycelium be grown on this tile right now?
export function canGrowOn(state, tile) {
  if (!tile || tile.network || tile.fire) return false;
  if (!TERRAIN[tile.terrain].canGrow) return false;
  if (tile.scorchedUntil > state.turn) return false;
  return true;
}

// Is the straight orthogonal line between two tiles clear of rock?
// (Ranged shots travel along rows and columns only.)
export function lineClear(state, ax, ay, bx, by) {
  if (ax !== bx && ay !== by) return false;
  const stepX = Math.sign(bx - ax), stepY = Math.sign(by - ay);
  let x = ax + stepX, y = ay + stepY;
  while (x !== bx || y !== by) {
    const tile = tileAt(state, x, y);
    if (!tile || TERRAIN[tile.terrain].blocksShot) return false;
    x += stepX; y += stepY;
  }
  return true;
}
