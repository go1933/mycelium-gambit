// input.js — translates raw mouse and keyboard events into game intents:
// tile clicks, button clicks, hover tracking and hotkeys. All rules live
// in rules.js; this file only knows where things are on screen.

import { BOARD_H, BOARD_W } from './board.js';
import { BOARD_X, BOARD_Y, TILE, VIEW_H, VIEW_W } from './render.js';

// Convert a browser event into 1280x720 logical canvas coordinates,
// undoing whatever CSS scaling letterboxed the canvas into the window.
export function toLogical(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * VIEW_W / rect.width,
    y: (event.clientY - rect.top) * VIEW_H / rect.height,
  };
}

export function tileFromPoint(point) {
  const x = Math.floor((point.x - BOARD_X) / TILE);
  const y = Math.floor((point.y - BOARD_Y) / TILE);
  if (x < 0 || y < 0 || x >= BOARD_W || y >= BOARD_H) return null;
  return { x, y };
}

export function buttonFromPoint(buttons, point) {
  return buttons.find(b =>
    point.x >= b.x && point.x <= b.x + b.w &&
    point.y >= b.y && point.y <= b.y + b.h) || null;
}

// Wire DOM events to the handler callbacks main.js provides:
// onTile(x, y), onButton(id), onHover(tileOrNull), onKey(key).
export function attachInput(canvas, getButtons, handlers) {
  canvas.addEventListener('click', event => {
    const point = toLogical(canvas, event);
    const button = buttonFromPoint(getButtons(), point);
    if (button) {
      if (button.enabled) handlers.onButton(button.id);
      return;
    }
    const tile = tileFromPoint(point);
    if (tile) handlers.onTile(tile.x, tile.y);
  });
  canvas.addEventListener('mousemove', event => {
    handlers.onHover(tileFromPoint(toLogical(canvas, event)));
  });
  canvas.addEventListener('mouseleave', () => handlers.onHover(null));
  window.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
    if (key === 'tab' || key === ' ') event.preventDefault();
    handlers.onKey(key);
  });
}
