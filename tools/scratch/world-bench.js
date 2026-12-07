// What the world costs to draw, from set spots, with the battle's creatures hidden so two builds can be compared.
// It runs in the page. With a local server up (PW_DEV=1) and a battle started:
//   cp tools/scratch/world-bench.js dist/ ; then in the page's console:
//   (await import('/world-bench.js?' + Date.now())).run().then(console.table)
// Each spot is drawn `frames` times at 1920x1080, waiting for the GPU after every frame (a one-pixel read), so the
// time is the whole frame's, not just the JavaScript's. `js` is the frame with the drawing itself left out. `ms` is
// the median; `p10` (the tenth fastest in a hundred) moves least from run to run, so compare builds on that.
const SPOTS = {
  pinehold: [['field', -14, -1.6, 30, 4, 1, 0], ['low', -4, -0.5, 44, -4, 0.3, 30], ['wood', 34, -1.6, 22, 10, 1, 4], ['camp', 0, -1.6, 60, 0, 1.5, 20], ['over', 26, 22, 36, 0, 2, -8]],
  brackenford: [['camp', 0, -1.7, 52, 0, 1, 20], ['bank', -20, -1.7, 18, 0, 0, 5], ['isle', 0, -1.7, 3, 0, 1, -20], ['road', -14, -1.7, 44, -33, 1, 15], ['over', 0, 60, 70, 0, 0, 0]],
};
const median = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];

export async function run({ frames = 120, w = 1920, h = 1080, weather = 'fair', tod = 0 } = {}) {
  const pw = window.__pw, R = pw.renderer, gl = R.renderer, ctx = gl.getContext(), world = pw.world;
  const was = { ratio: gl.getPixelRatio(), size: R.sized, view: pw.view, keep: R.keepShadows, frame: pw.game.frame };
  // Hold the game still while this runs: nothing else draws or moves the camera.
  pw.game.frame = () => {};
  R.keepShadows = true; R.setWeather(weather); R.setTimeOfDay(tod, true);
  gl.setPixelRatio(1); gl.setSize(w, h, false); R.camera.aspect = w / h; R.camera.updateProjectionMatrix();
  const hidden = []; for (const a of R.avatars.values()) if (a.group.visible) { a.group.visible = false; hidden.push(a.group); }
  const px = new Uint8Array(4), out = [];
  const draw = R._bare || (R._bare = Object.getPrototypeOf(R).render.bind(R));
  for (const [name, x, y, z, tx, ty, tz] of SPOTS[world.map.id] || SPOTS.pinehold) {
    const g = world.ground(x, z), cy = y < 0 ? g - y : y, lookY = y < 0 ? ty + g : ty;
    const aim = () => { R.camera.position.set(x, cy, z); R.camera.lookAt(tx, lookY, tz); R.camera.updateMatrixWorld(); };
    pw.view = aim;
    for (let i = 0; i < 20; i++) { aim(); draw(1 / 60, false); } // (warm: shaders, shadow map)
    ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
    const t = [];
    for (let i = 0; i < frames; i++) { const a = performance.now(); aim(); draw(1 / 60, false); ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px); t.push(performance.now() - a); }
    gl.info.autoReset = false; gl.info.reset(); aim(); draw(1 / 60, false);
    const calls = gl.info.render.calls, tris = gl.info.render.triangles; gl.info.autoReset = true;
    const real = gl.render, clear = gl.clear; gl.render = () => {}; gl.clear = () => {};
    const j = []; for (let i = 0; i < frames; i++) { const a = performance.now(); aim(); draw(1 / 60, false); j.push(performance.now() - a); }
    gl.render = real; gl.clear = clear;
    const at = (k) => +[...t].sort((a, b) => a - b)[Math.floor(frames * k)].toFixed(2);
    out.push({ spot: name, ms: +median(t).toFixed(2), p10: at(0.1), p90: at(0.9), js: +median(j).toFixed(3), calls, tris });
    await new Promise((r) => setTimeout(r, 30));
  }
  for (const g of hidden) g.visible = true;
  pw.view = was.view; R.keepShadows = was.keep; pw.game.frame = was.frame;
  gl.setPixelRatio(was.ratio); R.sized = null; R.resize();
  return out;
}
