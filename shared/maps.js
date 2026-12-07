// Every map, by id, built once and shared (pieces are never changed: what's broken lives in each World).
import { buildMap, KINDS } from './map.js';
import { buildBrackenford, KINDS_EXTRA } from './brackenford.js';
import { BAR } from './species.js';
import { placePickups } from './pickups.js';

Object.assign(KINDS, KINDS_EXTRA);

// Which map each kind of battle is fought on.
export const MODE_MAP = { siege: 'pinehold', conquest: 'brackenford' };
export const MODES = ['siege', 'conquest'];
const built = new Map();
export function mapFor(id) {
  if (!built.has(id)) { const map = withSlots(id === 'brackenford' ? buildBrackenford(KINDS) : buildMap()); map.pickups = placePickups(map); built.set(id, map); }
  return built.get(id);
}

// Room at the end of every map for the barricades beavers put up: BAR.pool of them, BAR.segs sections each, standing
// nowhere until one is built (each World moves its own copies into place). After everything else, so no other
// piece's number changes.
function withSlots(map) {
  map.slot0 = map.pieces.length;
  for (let b = 0; b < BAR.pool; b++) for (let k = 0; k < BAR.segs; k++)
    map.pieces.push({ id: map.pieces.length, k: 'sticks', x: 0, y: -60, z: 0, sx: BAR.len, sy: BAR.h, sz: BAR.thick, hp: BAR.hp, sup: [], groups: [], need: 1, slot: true, bar: b, ry: 0, len: BAR.len });
  return map;
}
