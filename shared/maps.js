// Every map, by id, built once and shared (pieces are never changed: what's broken lives in each World).
import { buildMap, KINDS } from './map.js';
import { buildBrackenford, KINDS_EXTRA } from './brackenford.js';

Object.assign(KINDS, KINDS_EXTRA);

// Which map each kind of battle is fought on.
export const MODE_MAP = { siege: 'pinehold', conquest: 'brackenford' };
export const MODES = ['siege', 'conquest'];
const built = new Map();
export function mapFor(id) {
  if (!built.has(id)) built.set(id, id === 'brackenford' ? buildBrackenford(KINDS) : buildMap());
  return built.get(id);
}
