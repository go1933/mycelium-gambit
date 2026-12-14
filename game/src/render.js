// render.js — draws Mycelium Gambit on a 1280x720 canvas: a huge readable
// board, big labeled mushroom and ember silhouettes, hatched telegraph
// danger zones, move/attack overlays that never hide the board, the damage
// forecast panel, turn-order strip and tutorial steps. Returns the button
// rectangles it drew so input.js can hit-test them.

import { BOARD_H, BOARD_W, DIRS, TERRAIN, connectedNetwork, connectedNodes, tileAt, tileKey } from './board.js';
import { RELICS, UNIT_TYPES, triangleHint } from './units.js';
import { attackRangeTiles, bloomTiles, forecastDamage, reachableTiles, scoreGame } from './rules.js';
import { dangerZone } from './enemy.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;
export const BOARD_X = 16;
export const BOARD_Y = 74;
export const TILE = 76;
const PANEL_X = 792;
const PANEL_W = 472;

const INK = '#f4fff8';
const DIM = '#b9d8c8';
const PANEL_BG = 'rgba(10, 32, 26, 0.92)';
const GOLD = '#ffd94d';
const DANGER = '#ff4d4d';
const GLOW = '#53ffd8';

function tileCenter(x, y) {
  return { cx: BOARD_X + x * TILE + TILE / 2, cy: BOARD_Y + y * TILE + TILE / 2 };
}

// Deterministic decorative hash (no dice rolls anywhere in the game).
function hash01(n) {
  let h = (n * 2654435761) >>> 0;
  h ^= h >> 13; h = (h * 1274126177) >>> 0; h ^= h >> 16;
  return (h >>> 0) / 4294967296;
}

function text(ctx, str, x, y, size, color, align, weight) {
  ctx.font = (weight || 700) + ' ' + size + 'px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(2, size / 7);
  ctx.strokeStyle = 'rgba(4, 18, 12, 0.85)';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color || INK;
  ctx.fillText(str, x, y);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ------------------------------------------------------------------- tiles

function drawTileBase(ctx, state, tile, time) {
  const x = BOARD_X + tile.x * TILE, y = BOARD_Y + tile.y * TILE;
  const checker = (tile.x + tile.y) % 2 === 0;
  ctx.fillStyle = checker ? '#1e5236' : '#17402a';
  ctx.fillRect(x, y, TILE, TILE);

  if (tile.scorchedUntil > state.turn && !tile.network) {
    ctx.fillStyle = '#2b2320';
    ctx.fillRect(x + 3, y + 3, TILE - 6, TILE - 6);
    ctx.strokeStyle = '#57463c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 12, y + 52); ctx.lineTo(x + 30, y + 34); ctx.lineTo(x + 46, y + 46);
    ctx.moveTo(x + 30, y + 34); ctx.lineTo(x + 52, y + 18);
    ctx.stroke();
  }

  if (tile.terrain === 'pond') {
    ctx.fillStyle = '#17688f';
    roundRect(ctx, x + 4, y + 6, TILE - 8, TILE - 12, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(140, 220, 255, 0.75)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 2; i++) {
      ctx.beginPath();
      ctx.arc(x + 24 + i * 26, y + 30 + i * 16, 9, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    }
  } else if (tile.terrain === 'root') {
    ctx.strokeStyle = '#8a5a33';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x + 8, y + TILE - 10);
    ctx.quadraticCurveTo(x + TILE / 2, y + 18, x + TILE - 8, y + TILE - 14);
    ctx.moveTo(x + 14, y + TILE - 6);
    ctx.quadraticCurveTo(x + TILE / 2, y + 34, x + TILE - 16, y + TILE - 4);
    ctx.stroke();
    ctx.lineCap = 'butt';
  } else if (tile.terrain === 'rock') {
    ctx.fillStyle = '#5c665f';
    ctx.beginPath();
    ctx.moveTo(x + 10, y + TILE - 10);
    ctx.lineTo(x + 16, y + 26);
    ctx.lineTo(x + 38, y + 10);
    ctx.lineTo(x + TILE - 12, y + 24);
    ctx.lineTo(x + TILE - 8, y + TILE - 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#7d8a80';
    ctx.beginPath();
    ctx.moveTo(x + 16, y + 26); ctx.lineTo(x + 38, y + 10); ctx.lineTo(x + 44, y + 40); ctx.lineTo(x + 24, y + 48);
    ctx.closePath();
    ctx.fill();
  }

  // Grass tufts and spores, seeded per tile so frames never shimmer.
  ctx.strokeStyle = 'rgba(130, 245, 180, 0.55)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    const gx = x + 10 + hash01(tile.x * 31 + tile.y * 57 + i * 7) * (TILE - 20);
    const gy = y + TILE - 8 - hash01(tile.x * 17 + tile.y * 41 + i * 3) * 10;
    ctx.beginPath();
    ctx.moveTo(gx, gy); ctx.lineTo(gx - 3, gy - 9);
    ctx.moveTo(gx + 4, gy); ctx.lineTo(gx + 6, gy - 11);
    ctx.stroke();
  }

  if (tile.node) drawNutrientNode(ctx, state, tile, time);
  if (tile.trap) drawSporeTrap(ctx, tile);
  if (tile.fire) drawFire(ctx, tile, time);

  ctx.strokeStyle = 'rgba(190, 255, 220, 0.14)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
}

function drawNutrientNode(ctx, state, tile, time) {
  const { cx, cy } = tileCenter(tile.x, tile.y);
  const connected = connectedNetwork(state).has(tileKey(tile.x, tile.y));
  const pulse = 1 + Math.sin(time / 350 + tile.x) * 0.08;
  ctx.save();
  ctx.translate(cx, cy - 4);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = connected ? GOLD : '#9a8a4d';
  ctx.beginPath();
  ctx.moveTo(0, -20); ctx.lineTo(13, -4); ctx.lineTo(7, 16); ctx.lineTo(-7, 16); ctx.lineTo(-13, -4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.beginPath();
  ctx.moveTo(0, -20); ctx.lineTo(6, -4); ctx.lineTo(0, 8); ctx.lineTo(-6, -4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  text(ctx, connected ? 'NODE +1' : 'NODE', cx, cy + 26, 13, connected ? GOLD : DIM, 'center', 800);
}

function drawSporeTrap(ctx, tile) {
  const { cx, cy } = tileCenter(tile.x, tile.y);
  ctx.strokeStyle = '#c99aff';
  ctx.lineWidth = 3;
  ctx.setLineDash([6, 5]);
  ctx.beginPath(); ctx.arc(cx, cy, 24, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#c99aff';
  for (let i = 0; i < 5; i++) {
    const a = i * (Math.PI * 2 / 5);
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 11, cy + Math.sin(a) * 11, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  text(ctx, 'TRAP 3', cx, cy + 32, 12, '#e3ccff', 'center', 800);
}

function drawFire(ctx, tile, time) {
  const x = BOARD_X + tile.x * TILE, y = BOARD_Y + tile.y * TILE;
  ctx.fillStyle = 'rgba(255, 90, 30, 0.30)';
  ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
  for (let i = 0; i < 4; i++) {
    const fx = x + 14 + i * 16;
    const flicker = Math.sin(time / 120 + tile.x * 3 + i * 1.7) * 4;
    ctx.fillStyle = i % 2 ? '#ff7a3c' : '#ffb03c';
    ctx.beginPath();
    ctx.moveTo(fx - 8, y + TILE - 8);
    ctx.quadraticCurveTo(fx - 6, y + 34 + flicker, fx, y + 14 + flicker);
    ctx.quadraticCurveTo(fx + 7, y + 36 - flicker, fx + 8, y + TILE - 8);
    ctx.closePath();
    ctx.fill();
  }
  text(ctx, 'FIRE', x + TILE / 2, y + 13, 13, '#ffd9b0', 'center', 800);
}

// Glowing mycelium: soft fill plus bright veins to network neighbours.
function drawNetwork(ctx, state, time) {
  const connected = connectedNetwork(state);
  for (const row of state.tiles) {
    for (const tile of row) {
      if (!tile.network) continue;
      const x = BOARD_X + tile.x * TILE, y = BOARD_Y + tile.y * TILE;
      const isLive = connected.has(tileKey(tile.x, tile.y));
      ctx.fillStyle = isLive ? 'rgba(46, 230, 190, 0.34)' : 'rgba(90, 140, 130, 0.16)';
      ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
      const { cx, cy } = tileCenter(tile.x, tile.y);
      ctx.strokeStyle = isLive ? GLOW : '#5f8a80';
      ctx.lineWidth = isLive ? 7 : 3;
      ctx.lineCap = 'round';
      for (const name of ['right', 'down', 'left', 'up']) {
        const nx = tile.x + DIRS[name].x, ny = tile.y + DIRS[name].y;
        const neighbour = tileAt(state, nx, ny);
        if (neighbour && neighbour.network) {
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + DIRS[name].x * TILE / 2, cy + DIRS[name].y * TILE / 2);
          ctx.stroke();
        }
      }
      ctx.lineCap = 'butt';
      const pulse = 4.5 + Math.sin(time / 300 + tile.x * 1.3 + tile.y) * 1.2;
      ctx.fillStyle = isLive ? '#d8fff2' : '#7fa89c';
      ctx.beginPath(); ctx.arc(cx, cy, pulse, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// Hatched danger zones: pattern, not just hue, so they read at any size.
function drawDanger(ctx, state) {
  const danger = dangerZone(state);
  const seen = new Set();
  for (const spot of danger) {
    const key = tileKey(spot.x, spot.y);
    if (seen.has(key)) continue;
    seen.add(key);
    const x = BOARD_X + spot.x * TILE, y = BOARD_Y + spot.y * TILE;
    ctx.save();
    ctx.beginPath(); ctx.rect(x + 2, y + 2, TILE - 4, TILE - 4); ctx.clip();
    ctx.fillStyle = 'rgba(255, 45, 45, 0.26)';
    ctx.fillRect(x, y, TILE, TILE);
    ctx.strokeStyle = 'rgba(255, 70, 70, 0.75)';
    ctx.lineWidth = 4;
    for (let d = -TILE; d < TILE * 2; d += 15) {
      ctx.beginPath();
      ctx.moveTo(x + d, y + TILE);
      ctx.lineTo(x + d + TILE, y);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = DANGER;
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 2, y + 2, TILE - 4, TILE - 4);
  }
}

function drawSpawnWarnings(ctx, state, time) {
  for (const warning of state.spawnWarnings) {
    const x = BOARD_X + warning.x * TILE, y = BOARD_Y + warning.y * TILE;
    const blink = 0.55 + Math.sin(time / 220) * 0.3;
    ctx.strokeStyle = 'rgba(255, 176, 60, ' + blink + ')';
    ctx.lineWidth = 4;
    ctx.setLineDash([9, 6]);
    ctx.strokeRect(x + 4, y + 4, TILE - 8, TILE - 8);
    ctx.setLineDash([]);
    const def = UNIT_TYPES[warning.type];
    ctx.fillStyle = 'rgba(60, 30, 4, 0.88)';
    roundRect(ctx, x + 3, y + 6, TILE - 6, 24, 6);
    ctx.fill();
    text(ctx, '⚠ ' + def.short, x + TILE / 2, y + 18, 13, '#ffb03c', 'center', 800);
  }
}

function drawOverlays(ctx, state, ui, selected) {
  if (ui.bloomPreview) {
    for (const spot of bloomTiles(state)) {
      const x = BOARD_X + spot.x * TILE, y = BOARD_Y + spot.y * TILE;
      ctx.fillStyle = 'rgba(255, 217, 77, 0.38)';
      ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 3, y + 3, TILE - 6, TILE - 6);
      text(ctx, '✿', x + TILE / 2, y + TILE / 2, 30, '#fff3c4', 'center', 800);
    }
  }
  if (!selected || state.phase !== 'player') return;
  const def = UNIT_TYPES[selected.type];

  if (ui.mode === 'grow' || ui.mode === 'trap') {
    for (let y = 0; y < BOARD_H; y++) {
      for (let x = 0; x < BOARD_W; x++) {
        if (Math.abs(x - selected.x) + Math.abs(y - selected.y) > 2) continue;
        const tile = state.tiles[y][x];
        const ok = ui.mode === 'grow'
          ? !tile.network && !tile.fire && TERRAIN[tile.terrain].canGrow && tile.scorchedUntil <= state.turn
          : !tile.trap && !tile.fire && !TERRAIN[tile.terrain].blocksMove;
        if (!ok) continue;
        ctx.fillStyle = ui.mode === 'grow' ? 'rgba(83, 255, 216, 0.35)' : 'rgba(201, 154, 255, 0.35)';
        ctx.fillRect(BOARD_X + x * TILE + 3, BOARD_Y + y * TILE + 3, TILE - 6, TILE - 6);
        text(ctx, ui.mode === 'grow' ? '+' : '✦', BOARD_X + x * TILE + TILE / 2, BOARD_Y + y * TILE + TILE / 2, 28, INK, 'center', 800);
      }
    }
    return;
  }

  // Move range: bright filled tiles (dash-only tiles get a hollow marker).
  if (selected.ap >= 1 && def.move > 0 && ui.mode === 'attack') {
    const costs = reachableTiles(state, selected, def.move * (selected.ap >= 2 ? 2 : 1));
    for (const [key, cost] of costs) {
      const [x, y] = key.split(',').map(Number);
      const px = BOARD_X + x * TILE, py = BOARD_Y + y * TILE;
      if (cost <= def.move) {
        ctx.fillStyle = 'rgba(64, 224, 255, 0.36)';
        ctx.fillRect(px + 3, py + 3, TILE - 6, TILE - 6);
        ctx.fillStyle = '#eafcff';
        ctx.beginPath(); ctx.arc(px + TILE / 2, py + TILE / 2, 6, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(64, 224, 255, 0.45)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([7, 6]);
        ctx.strokeRect(px + 5, py + 5, TILE - 10, TILE - 10);
        ctx.setLineDash([]);
      }
    }
  }

  // Attack range ring: orange corner brackets, board stays visible.
  if (selected.ap >= 1 && def.damage > 0 && (ui.mode === 'attack' || ui.mode === 'push')) {
    for (const spot of attackRangeTiles(state, selected)) {
      const px = BOARD_X + spot.x * TILE, py = BOARD_Y + spot.y * TILE;
      ctx.strokeStyle = 'rgba(255, 176, 60, 0.9)';
      ctx.lineWidth = 3.5;
      const c = 12;
      ctx.beginPath();
      ctx.moveTo(px + 4, py + 4 + c); ctx.lineTo(px + 4, py + 4); ctx.lineTo(px + 4 + c, py + 4);
      ctx.moveTo(px + TILE - 4 - c, py + 4); ctx.lineTo(px + TILE - 4, py + 4); ctx.lineTo(px + TILE - 4, py + 4 + c);
      ctx.moveTo(px + TILE - 4, py + TILE - 4 - c); ctx.lineTo(px + TILE - 4, py + TILE - 4); ctx.lineTo(px + TILE - 4 - c, py + TILE - 4);
      ctx.moveTo(px + 4 + c, py + TILE - 4); ctx.lineTo(px + 4, py + TILE - 4); ctx.lineTo(px + 4, py + TILE - 4 - c);
      ctx.stroke();
    }
  }
}

// ------------------------------------------------------------------- units

function drawEyes(ctx, cx, cy, lookX, angry) {
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(cx + side * 9, cy, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#14231c';
    ctx.beginPath(); ctx.arc(cx + side * 9 + lookX * 2.5, cy + 0.5, 3.2, 0, Math.PI * 2); ctx.fill();
    if (angry) {
      ctx.strokeStyle = '#14231c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx + side * 15, cy - 10);
      ctx.lineTo(cx + side * 4, cy - 5);
      ctx.stroke();
    }
  }
}

function drawMushroom(ctx, unit, cx, cy, time) {
  const def = UNIT_TYPES[unit.type];
  const bob = Math.sin(time / 420 + unit.id * 1.7) * 1.6;
  cy += bob;
  // Stem body
  ctx.fillStyle = '#f3ead2';
  roundRect(ctx, cx - 13, cy + 2, 26, 26, 9);
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,35,28,0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (unit.type === 'heartwood') {
    // Heart-shaped pink cap with a glowing core.
    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 12);
    ctx.bezierCurveTo(cx - 34, cy - 6, cx - 26, cy - 32, cx - 12, cy - 32);
    ctx.bezierCurveTo(cx - 4, cy - 32, cx, cy - 26, cx, cy - 20);
    ctx.bezierCurveTo(cx, cy - 26, cx + 4, cy - 32, cx + 12, cy - 32);
    ctx.bezierCurveTo(cx + 26, cy - 32, cx + 34, cy - 6, cx, cy + 12);
    ctx.fill();
    ctx.strokeStyle = def.dark; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#fff0f7';
    ctx.beginPath(); ctx.arc(cx, cy - 12, 7 + Math.sin(time / 260) * 1.4, 0, Math.PI * 2); ctx.fill();
    drawEyes(ctx, cx, cy + 14, 0, false);
    return;
  }

  // Cap silhouettes differ per defender.
  ctx.fillStyle = def.color;
  ctx.strokeStyle = def.dark;
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (unit.type === 'elder') {
    ctx.arc(cx, cy - 2, 30, Math.PI, 0);
    ctx.quadraticCurveTo(cx, cy + 10, cx - 30, cy - 2);
  } else if (unit.type === 'bruiser') {
    ctx.moveTo(cx - 34, cy + 2);
    ctx.quadraticCurveTo(cx - 30, cy - 22, cx, cy - 24);
    ctx.quadraticCurveTo(cx + 30, cy - 22, cx + 34, cy + 2);
    ctx.quadraticCurveTo(cx, cy + 10, cx - 34, cy + 2);
  } else if (unit.type === 'spitter') {
    ctx.moveTo(cx - 20, cy + 4);
    ctx.quadraticCurveTo(cx - 16, cy - 34, cx + 2, cy - 38);
    ctx.quadraticCurveTo(cx + 20, cy - 30, cx + 20, cy + 4);
    ctx.quadraticCurveTo(cx, cy + 10, cx - 20, cy + 4);
  } else { // weaver
    ctx.moveTo(cx - 28, cy + 6);
    ctx.quadraticCurveTo(cx - 24, cy - 26, cx, cy - 30);
    ctx.quadraticCurveTo(cx + 24, cy - 26, cx + 28, cy + 6);
    ctx.quadraticCurveTo(cx + 14, cy - 2, cx, cy + 6);
    ctx.quadraticCurveTo(cx - 14, cy - 2, cx - 28, cy + 6);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cap spots.
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  const spots = unit.type === 'elder' ? [[-16, -16, 6], [4, -24, 7], [18, -12, 5]]
    : unit.type === 'bruiser' ? [[-18, -12, 5], [14, -14, 6]]
    : unit.type === 'spitter' ? [[-6, -24, 5], [8, -14, 4]]
    : [[-12, -16, 5], [10, -18, 5]];
  for (const [sx, sy, r] of spots) {
    ctx.beginPath(); ctx.arc(cx + sx, cy + sy, r, 0, Math.PI * 2); ctx.fill();
  }

  if (unit.type === 'elder') {
    // Crown of glow-spores and a root beard.
    ctx.fillStyle = '#fff3c4';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath(); ctx.arc(cx + i * 15, cy - 34, 4.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = '#cbb98a';
    ctx.lineWidth = 3;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * 8, cy + 18);
      ctx.quadraticCurveTo(cx + i * 11, cy + 26, cx + i * 7, cy + 32);
      ctx.stroke();
    }
  } else if (unit.type === 'bruiser') {
    // Big shoving arms.
    ctx.fillStyle = def.color;
    ctx.strokeStyle = def.dark;
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.arc(cx + side * 27, cy + 16, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  } else if (unit.type === 'spitter') {
    // Spore nozzle.
    ctx.fillStyle = def.dark;
    roundRect(ctx, cx + 12, cy + 8, 17, 10, 5);
    ctx.fill();
    ctx.fillStyle = '#d8fbff';
    ctx.beginPath(); ctx.arc(cx + 31, cy + 13, 4, 0, Math.PI * 2); ctx.fill();
  } else if (unit.type === 'weaver') {
    // Hanging silk strands.
    ctx.strokeStyle = '#e3ccff';
    ctx.lineWidth = 2.5;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + side * 24, cy + 2);
      ctx.quadraticCurveTo(cx + side * 30, cy + 16, cx + side * 24, cy + 28);
      ctx.stroke();
    }
  }
  drawEyes(ctx, cx, cy + 13, 1, unit.type === 'bruiser');
}

function drawEmber(ctx, unit, cx, cy, time) {
  const def = UNIT_TYPES[unit.type];
  const lookX = unit.telegraph ? DIRS[unit.telegraph.dir].x : -1;
  const jitter = Math.sin(time / 90 + unit.id * 2.3) * 1.2;
  cy += jitter;

  if (unit.type === 'mite') {
    // Spiky ember ball with a flame tuft.
    ctx.fillStyle = def.color;
    ctx.strokeStyle = def.dark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      const r = i % 2 ? 20 : 27;
      const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r * 0.92;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy - 22);
    ctx.quadraticCurveTo(cx, cy - 40, cx + 8, cy - 22);
    ctx.quadraticCurveTo(cx, cy - 16, cx - 7, cy - 22);
    ctx.fill();
    drawEyes(ctx, cx, cy - 2, lookX, true);
    ctx.fillStyle = '#5c1f08';
    ctx.beginPath(); ctx.arc(cx, cy + 12, 6, 0, Math.PI); ctx.fill();
  } else if (unit.type === 'archer') {
    // Pale hood, bow arc toward its telegraph.
    ctx.fillStyle = def.color;
    ctx.strokeStyle = def.dark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 22, cy + 28);
    ctx.quadraticCurveTo(cx - 24, cy - 26, cx, cy - 34);
    ctx.quadraticCurveTo(cx + 24, cy - 26, cx + 22, cy + 28);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#2e2a24';
    ctx.beginPath(); ctx.arc(cx, cy - 6, 15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffb03c';
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.arc(cx + side * 6 + lookX * 2, cy - 8, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    const bowX = cx + (lookX === 0 ? -26 : lookX * 26);
    ctx.strokeStyle = '#8a5a33';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(bowX, cy + 2, 19, -Math.PI * 0.42, Math.PI * 0.42, lookX < 0);
    ctx.stroke();
    ctx.strokeStyle = '#e8e4da';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bowX + (lookX < 0 ? -13 : 13), cy - 14);
    ctx.lineTo(bowX + (lookX < 0 ? -13 : 13), cy + 18);
    ctx.stroke();
  } else if (unit.type === 'tyrant') {
    // BOSS: a horned magma colossus with a cracked, glowing core.
    ctx.fillStyle = def.color;
    ctx.strokeStyle = def.dark;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 30, cy + 30);
    ctx.quadraticCurveTo(cx - 36, cy - 18, cx - 14, cy - 30);
    ctx.lineTo(cx + 14, cy - 30);
    ctx.quadraticCurveTo(cx + 36, cy - 18, cx + 30, cy + 30);
    ctx.quadraticCurveTo(cx, cy + 38, cx - 30, cy + 30);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Horns
    ctx.fillStyle = '#f3ead2';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + side * 14, cy - 28);
      ctx.quadraticCurveTo(cx + side * 34, cy - 44, cx + side * 38, cy - 26);
      ctx.quadraticCurveTo(cx + side * 26, cy - 22, cx + side * 18, cy - 18);
      ctx.closePath(); ctx.fill();
    }
    // Crown flame + molten core
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy - 30);
    ctx.quadraticCurveTo(cx, cy - 52, cx + 9, cy - 30);
    ctx.quadraticCurveTo(cx, cy - 24, cx - 8, cy - 30);
    ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath(); ctx.arc(cx, cy + 14, 10 + Math.sin(time / 180) * 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8a1f08'; ctx.lineWidth = 3; ctx.stroke();
    drawEyes(ctx, cx, cy - 10, lookX, true);
    ctx.fillStyle = '#4a0d04';
    ctx.beginPath(); ctx.arc(cx, cy + 2, 8, 0, Math.PI); ctx.fill();
  } else if (unit.type === 'sapper') {
    // A hunched cinder carrier with a sparking charge on its back.
    ctx.fillStyle = def.color;
    ctx.strokeStyle = def.dark;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(cx, cy + 8, 23, 20, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#3a3a3a';
    roundRect(ctx, cx - 13, cy - 30, 26, 22, 6); ctx.fill();
    ctx.strokeStyle = '#ffb03c'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 30); ctx.quadraticCurveTo(cx + 8, cy - 42, cx + 15, cy - 38);
    ctx.stroke();
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath(); ctx.arc(cx + 16, cy - 38, 4.5 + Math.sin(time / 90) * 1.2, 0, Math.PI * 2); ctx.fill();
    text(ctx, '✹', cx, cy - 19, 16, '#ffb03c', 'center', 900);
    drawEyes(ctx, cx, cy + 2, lookX, true);
    ctx.fillStyle = '#5c1f08';
    ctx.beginPath(); ctx.arc(cx, cy + 15, 5.5, 0, Math.PI); ctx.fill();
  } else { // borer
    // Amber beetle with gnawing mandibles.
    ctx.fillStyle = def.color;
    ctx.strokeStyle = def.dark;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(cx, cy + 4, 24, 21, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = def.dark;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx, cy - 18); ctx.lineTo(cx, cy + 24); ctx.stroke();
    ctx.fillStyle = 'rgba(92, 52, 8, 0.55)';
    for (const [sx, sy] of [[-14, -4], [14, -4], [-12, 12], [12, 12]]) {
      ctx.beginPath(); ctx.arc(cx + sx, cy + sy, 4.5, 0, Math.PI * 2); ctx.fill();
    }
    const mx = cx + (lookX === 0 ? -24 : lookX * 24);
    ctx.strokeStyle = '#f3ead2';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(mx, cy - 8); ctx.quadraticCurveTo(mx + lookX * 12, cy - 2, mx + lookX * 6, cy + 6);
    ctx.moveTo(mx, cy + 14); ctx.quadraticCurveTo(mx + lookX * 12, cy + 10, mx + lookX * 6, cy + 4);
    ctx.stroke();
    ctx.lineCap = 'butt';
    drawEyes(ctx, cx, cy - 12, lookX, true);
  }
}

function drawUnit(ctx, state, unit, ui, time) {
  const { cx, cy } = tileCenter(unit.x, unit.y);
  const def = UNIT_TYPES[unit.type];
  const isSelected = ui.selectedId === unit.id;
  const isForecast = ui.forecastId === unit.id;

  // Ground shadow + side ring.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(cx, cy + 28, 27, 8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = unit.side === 'player' ? GLOW : DANGER;
  ctx.lineWidth = isSelected ? 5 : 3;
  ctx.beginPath(); ctx.ellipse(cx, cy + 27, 29, 10, 0, 0, Math.PI * 2); ctx.stroke();
  if (isSelected) {
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.arc(cx, cy - 2, 36, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (isForecast) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    const r = 34, c = 14;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy - r + c); ctx.lineTo(cx - r, cy - r); ctx.lineTo(cx - r + c, cy - r);
    ctx.moveTo(cx + r - c, cy - r); ctx.lineTo(cx + r, cy - r); ctx.lineTo(cx + r, cy - r + c);
    ctx.moveTo(cx + r, cy + r - c); ctx.lineTo(cx + r, cy + r); ctx.lineTo(cx + r - c, cy + r);
    ctx.moveTo(cx - r + c, cy + r); ctx.lineTo(cx - r, cy + r); ctx.lineTo(cx - r, cy + r - c);
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(cx, cy);
  const unitScale = def.boss ? 1.34 : 1.14;
  ctx.scale(unitScale, unitScale);
  ctx.translate(-cx, -cy);
  if (unit.side === 'player') drawMushroom(ctx, unit, cx, cy - 4, time);
  else drawEmber(ctx, unit, cx, cy - 4, time);
  ctx.restore();

  if (unit.blocking) {
    text(ctx, '🛡', cx + 27, cy - 24, 20, '#bdf3ff', 'center', 800);
  }

  // Telegraph badge: icon + damage + direction arrow above the enemy.
  if (unit.telegraph) {
    const kind = unit.telegraph.kind;
    const icon = kind === 'slam' ? '💥' : kind === 'charge' ? '🧨'
      : kind === 'bite' ? (unit.type === 'mite' ? '🔥' : '🦷') : kind === 'shot' ? '🏹' : '✂';
    const dmg = kind === 'cut' ? 'CUT' : kind === 'slam' ? '3×3' : String(def.damage);
    ctx.fillStyle = 'rgba(90, 8, 8, 0.92)';
    const badgeX = Math.max(BOARD_X + 2, Math.min(cx - 34, BOARD_X + BOARD_W * TILE - 70));
    roundRect(ctx, badgeX, cy - 58, 68, 24, 7);
    ctx.fill();
    ctx.strokeStyle = DANGER; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, icon + ' ' + dmg + ' ' + DIRS[unit.telegraph.dir].arrow, badgeX + 34, cy - 46, 14.5, '#ffe1e1', 'center', 800);
  }

  // Name + HP plate at the tile's foot. Long names (BRUISER, SPITTER,
  // ARCHER, WEAVER) shrink so name and HP never collide on the plate.
  const plateY = BOARD_Y + unit.y * TILE + TILE - 21;
  ctx.fillStyle = 'rgba(4, 20, 14, 0.88)';
  roundRect(ctx, cx - 38, plateY, 76, 19, 5);
  ctx.fill();
  const nameSize = def.short.length > 6 ? 9 : def.short.length > 5 ? 10 : 11.5;
  text(ctx, def.short, cx - 35, plateY + 10, nameSize, unit.side === 'player' ? '#d8fff2' : '#ffd9d9', 'left', 800);
  text(ctx, unit.hp + '/' + unit.maxHp, cx + 35, plateY + 10, 11, INK, 'right', 800);
  // HP bar above the plate.
  const barW = 64, frac = Math.max(0, unit.hp / unit.maxHp);
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(cx - barW / 2, plateY - 8, barW, 6);
  ctx.fillStyle = frac > 0.5 ? '#53ff8a' : frac > 0.25 ? '#ffb03c' : '#ff4d4d';
  ctx.fillRect(cx - barW / 2, plateY - 8, barW * frac, 6);

  // Action-point pips for the colony.
  if (unit.side === 'player' && state.phase === 'player') {
    for (let i = 0; i < 2; i++) {
      ctx.fillStyle = i < unit.ap ? GOLD : 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(BOARD_X + unit.x * TILE + 11 + i * 15, BOARD_Y + unit.y * TILE + 11, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
    }
  }
}

// ------------------------------------------------------------------ panel

function drawBanner(ctx, state, ui) {
  ctx.fillStyle = 'rgba(6, 26, 19, 0.95)';
  ctx.fillRect(0, 0, VIEW_W, 62);
  ctx.fillStyle = GLOW;
  ctx.fillRect(0, 62, VIEW_W, 3);
  text(ctx, ui.headline || 'MYCELIUM GAMBIT', 18, 32, 25, GOLD, 'left', 900);
  const phaseText = state.phase === 'won' ? 'VICTORY — DAWN BREAKS'
    : state.phase === 'lost' ? 'THE FOREST GOES DARK'
    : state.phase === 'enemy' ? 'TURN ' + state.turn + '/8 — ENEMY PHASE'
    : 'TURN ' + state.turn + '/8 — YOUR MOVE';
  text(ctx, phaseText, VIEW_W / 2 + 60, 32, 31, INK, 'center', 900);
  text(ctx, '♥ Protect the Heartwood', VIEW_W - 18, 32, 21, '#ff9ecb', 'right', 800);
}

function drawTurnStrip(ctx, state, ui) {
  const y = BOARD_Y;
  const boss = state.units.find(u => u.type === 'tyrant' && u.hp > 0) || null;
  const stripH = boss ? 104 : 66;
  ctx.fillStyle = PANEL_BG;
  roundRect(ctx, PANEL_X, y, PANEL_W, stripH, 10);
  ctx.fill();
  if (boss) {
    ctx.strokeStyle = DANGER; ctx.lineWidth = 2.5;
    roundRect(ctx, PANEL_X, y, PANEL_W, stripH, 10); ctx.stroke();
  }
  text(ctx, 'TURN ORDER', PANEL_X + 12, y + 14, 13, DIM, 'left', 800);
  text(ctx, 'colony → ember host', PANEL_X + PANEL_W - 12, y + 14, 12, DIM, 'right', 600);
  const order = [
    ...state.units.filter(u => u.side === 'player' && u.hp > 0),
    ...state.units.filter(u => u.side === 'enemy' && u.hp > 0).sort((a, b) => a.id - b.id),
  ];
  const chipW = Math.min(40, (PANEL_W - 20) / Math.max(1, order.length));
  order.forEach((unit, i) => {
    const cx = PANEL_X + 12 + chipW * i + chipW / 2;
    const cy = y + 42;
    const def = UNIT_TYPES[unit.type];
    ctx.fillStyle = def.color;
    ctx.beginPath(); ctx.arc(cx, cy - 4, 13, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = ui.selectedId === unit.id ? GOLD : unit.side === 'player' ? GLOW : DANGER;
    ctx.lineWidth = ui.selectedId === unit.id ? 4 : 2.5;
    ctx.stroke();
    text(ctx, def.short[0], cx, cy - 4, 14, '#14231c', 'center', 900);
    const frac = Math.max(0, unit.hp / unit.maxHp);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(cx - 13, cy + 12, 26, 4);
    ctx.fillStyle = frac > 0.5 ? '#53ff8a' : frac > 0.25 ? '#ffb03c' : '#ff4d4d';
    ctx.fillRect(cx - 13, cy + 12, 26 * frac, 4);
  });
  if (boss) {
    const barY = y + 72;
    text(ctx, '♛ EMBER TYRANT — BOSS', PANEL_X + 12, barY + 8, 16, '#ff8a7a', 'left', 900);
    text(ctx, boss.hp + '/' + boss.maxHp + ' HP', PANEL_X + PANEL_W - 12, barY + 8, 16, INK, 'right', 900);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    roundRect(ctx, PANEL_X + 12, barY + 18, PANEL_W - 24, 10, 5); ctx.fill();
    ctx.fillStyle = '#ff3d2e';
    roundRect(ctx, PANEL_X + 12, barY + 18, (PANEL_W - 24) * Math.max(0, boss.hp / boss.maxHp), 10, 5); ctx.fill();
  }
  return stripH;
}

function drawForecastCard(ctx, state, attacker, defender, y) {
  const forecast = forecastDamage(state, attacker, defender);
  const aDef = UNIT_TYPES[attacker.type], dDef = UNIT_TYPES[defender.type];
  ctx.fillStyle = 'rgba(46, 16, 8, 0.94)';
  roundRect(ctx, PANEL_X, y, PANEL_W, 220, 10);
  ctx.fill();
  ctx.strokeStyle = '#ffb03c'; ctx.lineWidth = 2.5; ctx.stroke();
  text(ctx, 'DAMAGE FORECAST', PANEL_X + 14, y + 18, 14, '#ffb03c', 'left', 800);
  text(ctx, aDef.name + ' → ' + dDef.name, PANEL_X + 14, y + 44, 22, INK, 'left', 900);
  // Big total on the right.
  text(ctx, String(forecast.total), PANEL_X + PANEL_W - 74, y + 52, 58, GOLD, 'center', 900);
  text(ctx, 'DMG', PANEL_X + PANEL_W - 74, y + 88, 16, GOLD, 'center', 800);
  if (forecast.lethal) {
    ctx.fillStyle = DANGER;
    roundRect(ctx, PANEL_X + PANEL_W - 124, y + 100, 100, 26, 7);
    ctx.fill();
    text(ctx, '☠ LETHAL', PANEL_X + PANEL_W - 74, y + 114, 16, '#ffffff', 'center', 900);
  }
  if (forecast.gambit) {
    ctx.fillStyle = GOLD;
    roundRect(ctx, PANEL_X + PANEL_W - 156, y + 134, 148, 30, 8);
    ctx.fill();
    ctx.strokeStyle = '#8a6d1f'; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, 'GAMBIT +1 AP', PANEL_X + PANEL_W - 82, y + 150, 16, '#241a02', 'center', 900);
  }
  const sign = v => (v > 0 ? '+' + v : String(v));
  const lines = [
    ['Base damage' + (state.relic === 'thorn' && (attacker.type === 'bruiser' || attacker.type === 'elder') ? ' (Thorn Cap +1)' : ''), String(forecast.base), INK],
    ['Spore triangle (' + aDef.family + ' vs ' + dDef.family + ')', sign(forecast.triangle), forecast.triangle > 0 ? '#53ff8a' : forecast.triangle < 0 ? DANGER : DIM],
    ['Network crit (on the glow)', forecast.crit ? '+' + forecast.crit : '—', forecast.crit ? GLOW : DIM],
    ['Chain (connected ally beside foe)', forecast.chain ? '+' + forecast.chain : '—', forecast.chain ? GLOW : DIM],
    ['Root cover vs ranged' + (forecast.flanked ? ' (flanked!)' : ''), forecast.cover ? String(forecast.cover) : '—', forecast.cover ? DANGER : DIM],
  ];
  if (forecast.capped) lines.push(['Bonus cap' + (state.relic === 'lantern' ? ' (Lantern Crown)' : ''), 'max +' + forecast.bonusCap, '#ffb03c']);
  lines.forEach(([label, value, color], i) => {
    const ly = y + 74 + i * 19;
    text(ctx, label, PANEL_X + 14, ly, 15.5, DIM, 'left', 600);
    text(ctx, value, PANEL_X + 300, ly, 16, color, 'right', 800);
  });
  // Target HP bar with the forecast chunk marked.
  const barX = PANEL_X + 14, barY = y + 220 - 22, barW = 286;
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(barX, barY, barW, 12);
  const after = Math.max(0, defender.hp - forecast.total);
  ctx.fillStyle = '#53ff8a';
  ctx.fillRect(barX, barY, barW * after / defender.maxHp, 12);
  ctx.fillStyle = DANGER;
  ctx.fillRect(barX + barW * after / defender.maxHp, barY, barW * (defender.hp - after) / defender.maxHp, 12);
  text(ctx, dDef.short + ' HP ' + defender.hp + ' → ' + after, barX, barY - 11, 13, DIM, 'left', 700);
  return y + 220;
}

function drawUnitCard(ctx, state, unit, y) {
  const def = UNIT_TYPES[unit.type];
  ctx.fillStyle = PANEL_BG;
  roundRect(ctx, PANEL_X, y, PANEL_W, 132, 10);
  ctx.fill();
  ctx.strokeStyle = def.color; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = def.color;
  ctx.beginPath(); ctx.arc(PANEL_X + 34, y + 36, 22, 0, Math.PI * 2); ctx.fill();
  text(ctx, def.short[0], PANEL_X + 34, y + 37, 24, '#14231c', 'center', 900);
  text(ctx, def.name, PANEL_X + 68, y + 26, 24, INK, 'left', 900);
  const stats = unit.side === 'player'
    ? 'HP ' + unit.hp + '/' + unit.maxHp + '   AP ' + unit.ap + '/2   MOVE ' + def.move +
      (def.damage ? '   DMG ' + def.damage + '   RANGE ' + def.range : '')
    : 'HP ' + unit.hp + '/' + unit.maxHp + '   DMG ' + def.damage + '   RANGE ' + def.range;
  text(ctx, stats, PANEL_X + 68, y + 52, 16, GOLD, 'left', 800);
  text(ctx, triangleHint(unit.type), PANEL_X + 14, y + 78, 15, GLOW, 'left', 700);
  // Blurb, wrapped by hand to two lines.
  const words = def.blurb.split(' ');
  let line = '', lines = [];
  for (const word of words) {
    if ((line + ' ' + word).length > 58) { lines.push(line); line = word; }
    else line = line ? line + ' ' + word : word;
  }
  lines.push(line);
  lines.slice(0, 2).forEach((l, i) => text(ctx, l, PANEL_X + 14, y + 98 + i * 18, 14.5, DIM, 'left', 600));
  return y + 132;
}

function drawPushCard(ctx, state, enemy, preview, y) {
  ctx.fillStyle = 'rgba(20, 40, 16, 0.94)';
  roundRect(ctx, PANEL_X, y, PANEL_W, 118, 10);
  ctx.fill();
  ctx.strokeStyle = '#9dff57'; ctx.lineWidth = 2.5; ctx.stroke();
  text(ctx, 'PUSH FORECAST', PANEL_X + 14, y + 18, 14, '#9dff57', 'left', 800);
  text(ctx, 'Shove ' + UNIT_TYPES[enemy.type].name + ' ' + preview.dirName, PANEL_X + 14, y + 44, 22, INK, 'left', 900);
  const outcome = preview.blocked ? 'Blocked! Collision: both take 1.'
    : preview.intoFire ? 'Into fire: 2 damage, tile scorches.'
    : preview.intoPond && (enemy.type === 'mite' || enemy.type === 'sapper') ? 'Into pond: 3 damage, telegraph cancelled!'
    : preview.intoPond && enemy.type === 'tyrant' ? 'Into pond: 2 scald damage — slam still falls!'
    : preview.intoPond ? 'Into pond: no damage, telegraph moves.'
    : preview.intoTrap ? 'Onto spore trap: 3 damage!'
    : 'Its telegraph re-aims from the new tile.';
  text(ctx, outcome, PANEL_X + 14, y + 72, 16, DIM, 'left', 600);
  if (preview.landsInDanger) {
    text(ctx, '⚠ Landing tile is telegraphed by another enemy!', PANEL_X + 14, y + 96, 15.5, '#ffb03c', 'left', 800);
  }
  return y + 118;
}

function drawScoreCard(ctx, state, y) {
  const score = scoreGame(state);
  const cardH = 76 + score.lines.length * 24 + 58;
  ctx.fillStyle = PANEL_BG;
  roundRect(ctx, PANEL_X, y, PANEL_W, cardH, 10);
  ctx.fill();
  ctx.strokeStyle = score.won ? GOLD : DANGER; ctx.lineWidth = 3; ctx.stroke();
  text(ctx, score.won ? '☀ VICTORY' : '☠ DEFEAT', PANEL_X + PANEL_W / 2, y + 34, 36, score.won ? GOLD : DANGER, 'center', 900);
  score.lines.forEach(([label, value], i) => {
    const ly = y + 76 + i * 24;
    text(ctx, label, PANEL_X + 24, ly, 17, DIM, 'left', 600);
    text(ctx, String(value), PANEL_X + PANEL_W - 24, ly, 17, INK, 'right', 800);
  });
  const totalY = y + 76 + score.lines.length * 24 + 14;
  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.beginPath(); ctx.moveTo(PANEL_X + 24, totalY - 16); ctx.lineTo(PANEL_X + PANEL_W - 24, totalY - 16); ctx.stroke();
  text(ctx, 'SCORE', PANEL_X + 24, totalY + 8, 22, GOLD, 'left', 900);
  text(ctx, String(score.total), PANEL_X + PANEL_W - 24, totalY + 8, 30, GOLD, 'right', 900);
  return y + cardH;
}

function drawRelicChoice(ctx, state, y, buttons) {
  const cardH = 196;
  ctx.fillStyle = 'rgba(38, 28, 6, 0.96)';
  roundRect(ctx, PANEL_X, y, PANEL_W, cardH, 10);
  ctx.fill();
  ctx.strokeStyle = GOLD; ctx.lineWidth = 3; ctx.stroke();
  text(ctx, '✿ DRAFT A RELIC — permanent upgrade', PANEL_X + PANEL_W / 2, y + 20, 18, GOLD, 'center', 900);
  state.relicChoice.forEach((relicId, i) => {
    const relic = RELICS[relicId];
    const by = y + 40 + i * 52;
    ctx.fillStyle = 'rgba(255, 217, 77, 0.14)';
    roundRect(ctx, PANEL_X + 12, by, PANEL_W - 24, 46, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 217, 77, 0.65)'; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, (i + 1) + '  ' + relic.icon + ' ' + relic.name, PANEL_X + 24, by + 15, 18, INK, 'left', 900);
    text(ctx, relic.blurb, PANEL_X + 24, by + 34, 14, DIM, 'left', 600);
    buttons.push({ id: 'relic:' + relicId, x: PANEL_X + 12, y: by, w: PANEL_W - 24, h: 46, enabled: true });
  });
  return y + cardH;
}

function drawTutorial(ctx, y) {
  const steps = [
    ['1', 'MOVE & GAMBIT on the network', 'Crit + chain kill = GAMBIT, refund 1 AP'],
    ['2', 'PUSH enemies', 'Shove them out of their telegraphs — even the boss cross'],
    ['3', 'BLOOM, draft a relic (turn 4)', 'Survive the Ember Tyrant boss on turn 7'],
  ];
  ctx.fillStyle = PANEL_BG;
  roundRect(ctx, PANEL_X, y, PANEL_W, 118, 10);
  ctx.fill();
  ctx.strokeStyle = GLOW; ctx.lineWidth = 2; ctx.stroke();
  steps.forEach(([num, title, sub], i) => {
    const sy = y + 24 + i * 36;
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.arc(PANEL_X + 28, sy, 14, 0, Math.PI * 2); ctx.fill();
    text(ctx, num, PANEL_X + 28, sy + 1, 17, '#14231c', 'center', 900);
    text(ctx, title, PANEL_X + 54, sy - 8, 18, INK, 'left', 800);
    text(ctx, sub, PANEL_X + 54, sy + 11, 14, DIM, 'left', 600);
  });
  return y + 118;
}

function drawLog(ctx, state, y, height) {
  ctx.fillStyle = 'rgba(6, 26, 19, 0.75)';
  roundRect(ctx, PANEL_X, y, PANEL_W, height, 10);
  ctx.fill();
  const lines = state.log.slice(-Math.max(1, Math.floor(height / 21)));
  lines.forEach((line, i) => {
    const shown = line.length > 62 ? line.slice(0, 61) + '…' : line;
    text(ctx, shown, PANEL_X + 12, y + 16 + i * 21, 14, i === lines.length - 1 ? INK : DIM, 'left', 600);
  });
  return y + height;
}

function drawButtons(ctx, ui, y, buttons) {
  const abilities = ui.abilities || [];
  const cols = 2, gap = 8;
  const bw = (PANEL_W - gap) / cols, bh = 40;
  abilities.forEach((ability, i) => {
    const bx = PANEL_X + (i % cols) * (bw + gap);
    const by = y + Math.floor(i / cols) * (bh + gap);
    const active = ui.mode === ability.id || (ability.id === 'bloom' && ui.bloomPreview);
    ctx.fillStyle = !ability.enabled ? 'rgba(70, 90, 82, 0.55)'
      : active ? 'rgba(255, 217, 77, 0.9)' : 'rgba(24, 74, 58, 0.95)';
    roundRect(ctx, bx, by, bw, bh, 8);
    ctx.fill();
    ctx.strokeStyle = active ? GOLD : 'rgba(160, 255, 220, 0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();
    text(ctx, ability.label, bx + bw / 2, by + bh / 2, 16.5,
      !ability.enabled ? '#8aa89a' : active ? '#14231c' : INK, 'center', 800);
    buttons.push({ id: 'ability:' + ability.id, x: bx, y: by, w: bw, h: bh, enabled: ability.enabled });
  });
  return y + Math.ceil(abilities.length / cols) * (bh + gap);
}

function drawBottomBar(ctx, state, ui, buttons) {
  const y = 688;
  ctx.fillStyle = 'rgba(6, 26, 19, 0.95)';
  ctx.fillRect(0, y, VIEW_W, VIEW_H - y);
  const nodes = connectedNodes(state).length;
  text(ctx, '◆ Nutrients ' + state.nutrients, 18, y + 16, 18, GOLD, 'left', 800);
  text(ctx, '✿ Bloom', 190, y + 16, 18, '#ff9ecb', 'left', 800);
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i < state.bloom ? '#ff9ecb' : 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.arc(288 + i * 20, y + 16, 7, 0, Math.PI * 2); ctx.fill();
  }
  text(ctx, state.bloom + '/6', 416, y + 16, 16, DIM, 'left', 700);
  text(ctx, 'Nodes ' + nodes + '/4  Kills ' + state.neutralized + '  Gambits ' + (state.gambits || 0), 486, y + 16, 16, DIM, 'left', 700);
  if (state.relic) {
    text(ctx, RELICS[state.relic].icon + ' ' + RELICS[state.relic].name, 760, y + 16, 16, GOLD, 'left', 900);
  } else {
    text(ctx, 'Click select · Tab cycle · Space end turn', 760, y + 16, 14.5, DIM, 'left', 600);
  }
  const small = [
    { id: 'mute', label: ui.muted ? '🔇 M' : '🔊 M' },
    { id: 'restart', label: '↻ R' },
  ];
  small.forEach((btn, i) => {
    const bx = VIEW_W - 148 + i * 72;
    ctx.fillStyle = 'rgba(24, 74, 58, 0.95)';
    roundRect(ctx, bx, y + 3, 64, 26, 6);
    ctx.fill();
    text(ctx, btn.label, bx + 32, y + 17, 14, INK, 'center', 800);
    buttons.push({ id: btn.id, x: bx, y: y + 3, w: 64, h: 26, enabled: true });
  });
}

// -------------------------------------------------------------------- main

export function render(ctx, state, ui, time) {
  const buttons = [];
  // Forest backdrop with drifting spores.
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  grad.addColorStop(0, '#0a241a');
  grad.addColorStop(1, '#06150f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  for (let i = 0; i < 110; i++) {
    const sx = hash01(i * 13) * VIEW_W;
    const sy = (hash01(i * 29) * VIEW_H + time / 90 * (0.4 + hash01(i))) % VIEW_H;
    ctx.fillStyle = 'rgba(140, 255, 210, ' + (0.14 + hash01(i * 7) * 0.30) + ')';
    ctx.beginPath(); ctx.arc(sx, sy, 1.6 + hash01(i * 3) * 2.2, 0, Math.PI * 2); ctx.fill();
  }

  drawBanner(ctx, state, ui);

  // Board frame.
  ctx.fillStyle = '#0d2f21';
  roundRect(ctx, BOARD_X - 6, BOARD_Y - 6, BOARD_W * TILE + 12, BOARD_H * TILE + 12, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(83, 255, 216, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  for (const row of state.tiles) for (const tile of row) drawTileBase(ctx, state, tile, time);
  drawNetwork(ctx, state, time);
  drawDanger(ctx, state);

  const selected = state.units.find(u => u.id === ui.selectedId && u.hp > 0) || null;
  drawOverlays(ctx, state, ui, selected);
  drawSpawnWarnings(ctx, state, time);

  if (ui.hover && state.phase === 'player') {
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(BOARD_X + ui.hover.x * TILE + 2, BOARD_Y + ui.hover.y * TILE + 2, TILE - 4, TILE - 4);
  }

  const sorted = [...state.units].filter(u => u.hp > 0).sort((a, b) => a.y - b.y || a.id - b.id);
  for (const unit of sorted) drawUnit(ctx, state, unit, ui, time);

  // Floating combat text.
  for (const floater of ui.floaters || []) {
    const { cx, cy } = tileCenter(floater.x, floater.y);
    const rise = floater.age * 44;
    ctx.globalAlpha = Math.max(0, 1 - floater.age * 0.85);
    text(ctx, floater.text, cx, cy - 52 - rise, 24, floater.color || GOLD, 'center', 900);
    ctx.globalAlpha = 1;
  }

  if (state.phase === 'won' || state.phase === 'lost') {
    const ribbonY = BOARD_Y + BOARD_H * TILE - 112;
    ctx.fillStyle = state.phase === 'won' ? 'rgba(20, 60, 30, 0.88)' : 'rgba(60, 14, 14, 0.88)';
    roundRect(ctx, BOARD_X + 90, ribbonY, BOARD_W * TILE - 180, 88, 14);
    ctx.fill();
    ctx.strokeStyle = state.phase === 'won' ? GOLD : DANGER;
    ctx.lineWidth = 3;
    ctx.stroke();
    text(ctx, state.phase === 'won' ? '☀ VICTORY — ' + scoreGame(state).total : '☠ DEFEAT — ' + scoreGame(state).total,
      BOARD_X + BOARD_W * TILE / 2, ribbonY + 34, 38, state.phase === 'won' ? GOLD : '#ffb0b0', 'center', 900);
    text(ctx, state.phase === 'won' ? 'The Heartwood glows on. Press R to play again.' : 'Press R to try the gambit again.',
      BOARD_X + BOARD_W * TILE / 2, ribbonY + 66, 17, INK, 'center', 700);
  }

  // Right panel stack.
  const stripH = drawTurnStrip(ctx, state, ui);
  let y = BOARD_Y + stripH + 8;
  const forecastTarget = state.units.find(u => u.id === ui.forecastId && u.hp > 0) || null;
  if (state.phase === 'won' || state.phase === 'lost') {
    y = drawScoreCard(ctx, state, y) + 10;
  } else if (state.relicChoice) {
    y = drawRelicChoice(ctx, state, y, buttons) + 10;
  } else if (ui.pushPreview && forecastTarget) {
    y = drawPushCard(ctx, state, forecastTarget, ui.pushPreview, y) + 10;
  } else if (selected && forecastTarget && forecastTarget.side === 'enemy') {
    y = drawForecastCard(ctx, state, selected, forecastTarget, y) + 10;
  } else if (selected) {
    y = drawUnitCard(ctx, state, selected, y) + 10;
  } else if (forecastTarget) {
    y = drawUnitCard(ctx, state, forecastTarget, y) + 10;
  } else {
    y = drawTutorial(ctx, y) + 10;
  }

  if (state.phase === 'player') {
    y = drawButtons(ctx, ui, y, buttons) + 4;
  }

  const endTurnY = 622;
  if (ui.showTutorial && state.phase === 'player') {
    drawTutorial(ctx, Math.min(y, endTurnY - 128));
  } else if (state.phase === 'player' || state.phase === 'enemy') {
    const logH = endTurnY - y - 10;
    if (logH >= 44) drawLog(ctx, state, y, logH);
  }

  // End turn button (becomes Play Again once the game is decided).
  const gameOver = state.phase === 'won' || state.phase === 'lost';
  const canEnd = ((state.phase === 'player' && !ui.busy) || gameOver) && !state.relicChoice;
  ctx.fillStyle = canEnd ? '#1f9d63' : 'rgba(70, 90, 82, 0.6)';
  roundRect(ctx, PANEL_X, endTurnY, PANEL_W, 58, 12);
  ctx.fill();
  ctx.strokeStyle = canEnd ? '#53ff8a' : 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 3;
  ctx.stroke();
  text(ctx, gameOver ? '↻ PLAY AGAIN  (R)' : state.relicChoice ? 'DRAFT A RELIC FIRST ↑' : state.phase === 'enemy' ? 'ENEMY PHASE…' : 'END TURN  ⏎',
    PANEL_X + PANEL_W / 2, endTurnY + 29, 26, canEnd ? '#ffffff' : '#8aa89a', 'center', 900);
  buttons.push({ id: gameOver ? 'restart' : 'end-turn', x: PANEL_X, y: endTurnY, w: PANEL_W, h: 58, enabled: canEnd });

  drawBottomBar(ctx, state, ui, buttons);
  return buttons;
}
