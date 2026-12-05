import { drawAtlas, drawViewmodel } from '../../client/src/art/standee.js';
window.SCALE = 1; window.TEAMS_SHOWN = [0];
import { SPECIES_ORDER } from '../../client/src/art/palette.js';
document.body.style.background = '#cdb98f';
document.body.style.margin = '0';
const ONLY = (location.hash.slice(1) || SPECIES_ORDER.join(",")).split(",");
for (const sp of ONLY) {
  const row = document.createElement('div');
  for (const t of (window.TEAMS_SHOWN||[0,1])) { const a = drawAtlas(sp, t); a.style.width = (a.width * (window.SCALE||0.5)) + "px"; row.appendChild(a); }
  document.body.appendChild(row);
}
window.DONE = true;
