// The map the page is showing. It changes when a battle on another map begins (and back again for the title).
import { mapFor } from '../../shared/maps.js';
import { useTerrain } from '../../shared/terrain.js';
export let MAP = mapFor('pinehold');
export function setMap(id) {
  MAP = mapFor(id);
  useTerrain(MAP.ground, MAP.grade);
  return MAP;
}
