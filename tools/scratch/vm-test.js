import { World } from '../../shared/physics.js';
import { MAP } from '../../client/src/map-instance.js';
import { Renderer } from '../../client/src/render/renderer.js';
import { newPlayerState } from '../../shared/sim.js';
import { SPECIES } from '../../shared/species.js';
const canvas = document.createElement('canvas');
canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
document.body.style.margin = '0';
document.body.appendChild(canvas);
const r = new Renderer(canvas, new World(MAP), 'high');
// Play a sequence of [t, stateOverrides] frames, rendering the last one.
window.shot = (sp, frames) => {
  r.setViewmodel(sp, 0);
  if (!Array.isArray(frames)) { frames = [[0.2, frames || {}]]; r.viewmodel.relAt = -1; r.viewmodel.prevDraw = 0; }
  if (frames[0][0] < r.t) { r.viewmodel.relAt = -1; r.viewmodel.prevDraw = 0; } // a new sequence
  for (const [t, st] of frames) {
    const p = newPlayerState(sp, 0, 0, 0, 0);
    Object.assign(p, st || {});
    r.t = t;
    if (st && st.gest) r.viewmodel.gesture(st.gest, t);
    r.animateViewmodel(p, (st && st.moving) || 0);
  }
  r.camera.position.set(0, 9, 40); r.camera.lookAt(0, 6, -20);
  r.renderer.clear(); r.renderer.render(r.scene, r.camera); r.renderer.clearDepth(); r.renderer.render(r.vmScene, r.vmCam);
};
window.READY = true;
