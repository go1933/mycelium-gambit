// units.js — every fighter in Mycelium Gambit: the five mushroom defenders,
// the ember invaders and their Tyrant boss, and the spore triangle that bends damage by one.

export const UNIT_TYPES = {
  // ---- the colony (player) ----
  elder: {
    side: 'player', name: 'Elder Cap', short: 'ELDER', family: 'cap',
    hp: 10, move: 2, range: 1, damage: 2, color: '#ffd94d', dark: '#8a6d1f',
    blurb: 'Heart of the network. Bloom grows and heals everything connected.',
  },
  heartwood: {
    side: 'player', name: 'Heartwood', short: 'HEART', family: 'cap',
    hp: 12, move: 0, range: 0, damage: 0, color: '#ff9ecb', dark: '#8a3d63',
    blurb: 'The colony heart. It cannot move. If it falls, all is ash.',
  },
  spitter: {
    side: 'player', name: 'Spitter', short: 'SPITTER', family: 'spore',
    hp: 6, move: 3, range: 3, damage: 2, color: '#5ee0ff', dark: '#1f6d8a',
    blurb: 'Lobs spore pods down rows and columns. Spore beats ember.',
  },
  bruiser: {
    side: 'player', name: 'Bruiser', short: 'BRUISER', family: 'root',
    hp: 10, move: 2, range: 1, damage: 3, color: '#9dff57', dark: '#4d8a1f',
    blurb: 'Shoves enemies out of their own telegraphs. Root beats gnaw.',
  },
  weaver: {
    side: 'player', name: 'Weaver', short: 'WEAVER', family: 'silk',
    hp: 7, move: 3, range: 2, damage: 1, color: '#c99aff', dark: '#5f3d8a',
    blurb: 'Grows the network, heals, sets spore traps. Silk beats ash.',
  },
  // ---- the ember host (enemy) ----
  mite: {
    side: 'enemy', name: 'Ember Mite', short: 'MITE', family: 'ember',
    hp: 6, move: 2, range: 1, damage: 2, color: '#ff7a3c', dark: '#8a3a14',
    blurb: 'Telegraphs a burning bite: 2 damage and the tile catches fire.',
  },
  archer: {
    side: 'enemy', name: 'Ash Archer', short: 'ARCHER', family: 'ash',
    hp: 5, move: 1, range: 4, damage: 2, color: '#e8e4da', dark: '#5c574c',
    blurb: 'Telegraphs a whole row or column. First unit in line takes 2.',
  },
  borer: {
    side: 'enemy', name: 'Borer', short: 'BORER', family: 'gnaw',
    hp: 7, move: 2, range: 1, damage: 1, color: '#ffb03c', dark: '#8a5a14',
    blurb: 'Gnaws through mycelium, cutting the network, or bites for 1.',
  },
  sapper: {
    side: 'enemy', name: 'Cinder Sapper', short: 'SAPPER', family: 'gnaw',
    hp: 5, move: 2, range: 1, damage: 2, color: '#ff8a5c', dark: '#7a2e12',
    blurb: 'Plants a cinder charge on the network: 2 damage, tile ignites, link severed. Push it and the charge re-aims.',
  },
  tyrant: {
    side: 'enemy', name: 'Ember Tyrant', short: 'TYRANT', family: 'ember', boss: true,
    hp: 18, move: 1, range: 1, damage: 3, color: '#ff3d2e', dark: '#6e0f08',
    blurb: 'BOSS (turn 7). Telegraphs a cross slam: 3 damage on three tiles, all ignite. Push it — the whole cross moves.',
  },
};

// Relics: at the start of turn 4 the colony drafts one of three permanent
// upgrades. The choice is real buildcraft — damage, durability, or a
// higher bonus cap — and every effect flows through the same forecast.
export const RELICS = {
  thorn: {
    name: 'Thorn Cap', icon: '♠',
    blurb: 'Bruiser and Elder deal +1 base damage.',
  },
  deep: {
    name: 'Deep Roots', icon: '♥',
    blurb: 'Heartwood and Elder +4 max HP; every defender heals 3 now.',
  },
  lantern: {
    name: 'Lantern Crown', icon: '✿',
    blurb: 'Bonus cap rises +2 → +3: crit, chain and triangle stack fully.',
  },
};

// The spore triangle, as a cycle: each family beats the next one for +1
// damage and loses to the previous one for -1 (minimum total damage 1).
// spore > ember > silk > ash > root > gnaw > spore. Caps stand outside it.
export const FAMILY_CYCLE = ['spore', 'ember', 'silk', 'ash', 'root', 'gnaw'];

export function triangleBonus(attackerType, defenderType) {
  const a = UNIT_TYPES[attackerType].family;
  const d = UNIT_TYPES[defenderType].family;
  const ai = FAMILY_CYCLE.indexOf(a);
  const di = FAMILY_CYCLE.indexOf(d);
  if (ai === -1 || di === -1) return 0;
  if ((ai + 1) % FAMILY_CYCLE.length === di) return 1;
  if ((di + 1) % FAMILY_CYCLE.length === ai) return -1;
  return 0;
}

export function triangleHint(type) {
  const family = UNIT_TYPES[type].family;
  const i = FAMILY_CYCLE.indexOf(family);
  if (i === -1) return 'outside the spore triangle';
  const beats = FAMILY_CYCLE[(i + 1) % FAMILY_CYCLE.length];
  return family + ' beats ' + beats + ' (+1)';
}

// Starting positions of the colony, in turn-order strip order.
export const COLONY_START = [
  { type: 'elder', x: 2, y: 3 },
  { type: 'heartwood', x: 1, y: 4 },
  { type: 'bruiser', x: 3, y: 4 },
  { type: 'spitter', x: 2, y: 5 },
  { type: 'weaver', x: 3, y: 2 },
];

let fallbackId = 1;
export function makeUnit(type, x, y, id) {
  const def = UNIT_TYPES[type];
  return {
    id: id === undefined ? fallbackId++ : id,
    type, side: def.side, x, y,
    hp: def.hp, maxHp: def.hp,
    ap: def.side === 'player' ? 2 : 0,
    blocking: false,
    gambitUsed: false, // one Gambit AP refund per defender per turn
    telegraph: null, // enemies: { kind: 'bite'|'shot'|'cut', dir: 'up'|... }
    bornTurn: 0,
  };
}
