// The before/after review page for a visual pass: node tools/scratch/review-page.mjs
// Writes out/review/index.html. Its pictures sit beside it in out/review/img: the world ones are vq-shots.mjs
// photos turned to WebP (before-<mode>-<spot>.webp, after-…), the gear ones are the gear sheet cut up per view.
import { writeFileSync } from 'node:fs';
const OUT = new URL('./out/review/index.html', import.meta.url).pathname;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// [photo, name, what changed in it]
const GRASS = [
  ['siege-meadow', 'Meadow', 'Blades are curved and tapered, dark at the root and bright at the tip. Lush and dry patches break up the even green.'],
  ['siege-meadow-low', 'Tall grass', 'Eye level in the long grass. More and thinner blades, and one tuft in eight carries a small flower.'],
  ['siege-turf-down', 'Turf from above', 'Looking down at your feet. The ground under the turf is darkened near the camera, so the gaps read as shade.'],
  ['siege-road', 'Road', 'Bare earth has grit and streaks, and the grass edge is ragged where it used to fade out evenly.'],
  ['siege-road-down', 'Road from above', 'The grit and the ragged grass edge close up.'],
  ['siege-bank', 'Fort bank', 'On the slope the grain of the earth runs downhill.'],
  ['siege-pine', 'Tree line', 'Trunks get bark streaks. Toadstools sit at the feet of some trees, red under pines and brown under the rest.'],
  ['siege-rock', 'Outpost meadow', 'Flower heads in the turf, and the new well in the distance.'],
];
const FORT = [
  ['siege-gate', 'Gate', 'The door is uneven boards under three iron straps that each end in a leaf, with rivets, braces and a ring.'],
  ['siege-gate-close', 'Gate up close', 'Wall logs have axe-cut points, knots and two turns of rope.'],
  ['siege-wall', 'Wall', 'Every log has its own girth, lean and turn. A few carry bracket fungus or a leafy sprig.'],
  ['siege-tower', 'Tower', 'Deck, rails and posts are chamfered timber. The shingle roof flares like a hat and ends in an acorn.'],
  ['siege-yard', 'Yard', 'Flat pickets become sharpened poles crossed over a rail. The huts have board walls on posts.'],
  ['siege-hut', 'Hut', 'Board walls with corner posts, and a barrel with hoops and a tap.'],
  ['siege-lodge', 'Lodge', 'The outpost lodge gets the same boards, and thatch with a thick eave.'],
  ['siege-well', 'Well', 'New: posts, a windlass with crank and rope, a bucket, and a crooked shingle roof with an acorn on top. Before, this was a ring of stones.'],
  ['siege-stakes', 'Stakes', 'The crossed poles close up.'],
  ['siege-logpile', 'Log pile', 'Stacked logs with ring ends, held between posts. Some piles have a hatchet left in the top log, others fungus and toadstools.'],
  ['siege-hay', 'Hay bale', 'Rounded and tied with twine. Some bales carry a nest with eggs, some have daisies.'],
  ['siege-crates', 'Crates', 'A paw brand on the lid. Some crates stand open, heaped with acorns or apples.'],
  ['siege-roofs', 'Roofs', 'Thatch has rods, a thick eave and a sheaf tied on top with red cord.'],
  ['siege-camp', 'Camp', 'The tents are untouched. Only the grass and road changed here.'],
  ['siege-over', 'Fort from above', 'The whole map.'],
];
const BRACKEN = [
  ['conquest-meadow', 'Brackenford road', 'Toadstools by the road, part of a fairy ring.'],
  ['conquest-bank', 'Willows', 'Only the grass changed here.'],
  ['conquest-water', 'Stone bridge', 'The dirt bank gets grit. The stonework only picked up a faint grain.'],
  ['conquest-stone-bridge', 'Under the bridge', 'The water is untouched.'],
  ['conquest-wood-bridge', 'Mill shed', 'Board walls on posts, thatch with a topknot, and stacked logs with ring ends.'],
  ['conquest-mill', 'Mill and footbridge', 'The thatch and boards from above.'],
  ['conquest-millyard', 'Mill yard', 'A paw brand on the crate lid, and apples in the barrel.'],
  ['conquest-cave', 'Bramble Cave', 'Toadstools in the grass on the left. The rock face only picked up a faint grain.'],
  ['conquest-shrine', 'Shrine', 'Little changed beyond the grass.'],
  ['conquest-weir', 'Weir', 'Reeds and cattails are drawn at twice the size with shaded roots, so they hold up this close.'],
  ['conquest-camp', 'Brackenford camp', 'Tents untouched. Only the grass changed.'],
  ['conquest-sign', 'Signpost', 'The log pile on the left, and thicker grass.'],
  ['conquest-oak', 'River', 'Little changed. Water and bridge were left alone.'],
  ['conquest-over', 'Brackenford from above', 'The whole map.'],
];
// [picture name, heading, what changed]
const GEAR = [
  ['sword', 'Sword (wolf)', 'Leaf-shaped guard with veins, and an acorn in its cup for a pommel.'],
  ['shield', 'Shield (wolf)', 'A bronze acorn-cup boss, three cream leaves around it, and cord wound round the rim. Seen from the front, edge on and from behind.'],
  ['maul', 'Maul (badger)', 'A knot stub on the head and a sprig of three leaves under the lashing.'],
  ['knife', 'Knife (hare)', 'Leaf tips on the guard and an acorn pommel.'],
  ['bow', 'Bow (fox)', 'Limbs taper and curl back at the tips, with two leaves, a wrapped grip and cord at the nocks.'],
  ['pick', 'Pick (mole)', 'A cord wrap and a pair of jay feathers.'],
  ['mallet', 'Mallet', 'Rebuilt as a round of branch with the bark on: sawn ring faces, cord, a twig stub and a leaf.'],
];
// ---- round three: denser grass ----
// [id, heading, what changed, before picture, after picture]: the two PNGs in tools/scratch/out that become
// img/r3b-<id>.webp and img/r3a-<id>.webp. (g0 is the turf as round one left it, g4 the turf laid in tiles.)
const DENSE = [
  ['near', 'Underfoot', 'About eight times the tufts within a few steps of you, each of four broad blades, so the ground no longer shows between them.', 'g0-siege-grass-near', 'g4-siege-grass-near'],
  ['down', 'Looking down', "The same view as round one's turf picture. Tussocks about a stride across stand taller and paler than the grass between them, so the coat is not one flat tone.", 'g0-siege-turf-down', 'g4-siege-turf-down'],
  ['low', 'Low in the meadow', "From a small creature's eye level.", 'g0-siege-meadow-low', 'g4-siege-meadow-low'],
  ['long', 'Out from the camp', 'The thick coat runs to about 10 m, and the last blades give out at 38 m where the old turf stopped at 23 m.', 'g0-siege-grass-long', 'g4-siege-grass-long'],
  ['meadow', 'The meadow', 'The tall dark clumps and the flowers are the ones from round one, now standing in the coat.', 'g0-siege-meadow', 'g4-siege-meadow'],
  ['bracken', 'A Brackenford road', 'The second map gets the same grass. Roads, banks and water stay clear of it as before.', 'g0-conquest-meadow', 'g4-conquest-meadow'],
  ['bank', 'A Brackenford river bank', 'Under the willows.', 'g0-conquest-bank', 'g4-conquest-bank'],
];
// What the turf alone adds to a frame, in ms: the old turf and the new, at four meadow views, two runs of each.
const TURF_MS = { old: [0.453, 0.452, 0.486, 0.462, 0.507, 0.485, 0.524, 0.542], now: [0.371, 0.348, 0.412, 0.352, 0.378, 0.374, 0.448, 0.364] };
const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;

// ---- round two ----
// [id, heading, what changed, before picture, after picture]: the two PNGs in tools/scratch/out that become
// img/r2b-<id>.webp and img/r2a-<id>.webp.
const R1 = 'Before here is the end of round one.';
const WILLOWS = [
  ['bank', 'Willows on the bank', `${R1} The crowns were flat plates with straight planks hanging off them. Each is now a dome, with strands of leaves pouring over its shoulders and swinging in the wind.`, 'after-conquest-bank', 'after2-conquest-bank'],
  ['willow', 'Three by the water', 'The trunk leans and grips the bank with roots like toes, and has a knot hole. Strands are paler toward their tips and hang to different lengths.', 'before-conquest-willow', 'after2-conquest-willow'],
  ['willow-front', 'Where the curtain parts', 'Every willow is drawn back on one side, like hair parted off a face, so the trunk shows and you can see in.', 'before-conquest-willow-front', 'after2-conquest-willow-front'],
  ['willow-door', 'Somebody lives in this one', 'About one willow in five has a stouter trunk with a round door between its roots, a toadstool cap for a porch, a lit window and a lantern on a crook.', 'before-conquest-willow-door-close', 'after2-conquest-willow-door-close'],
  ['willow-swing', 'A swing', 'Another one in five has a rope swing hanging in the parting.', 'before-conquest-willow-swing-close', 'after2-conquest-willow-swing-close'],
];
const STONE = [
  ['stone-bridge', 'The stone bridge from the bank', `${R1} Each arch has a ring of wedge stones with a proud keystone. Ivy hangs over the wall, and somebody's fishing float sits on the water under the second arch.`, 'after-conquest-stone-bridge', 'after2-conquest-stone-bridge'],
  ['parapet', 'On the bridge', 'The walls were plain slabs. They are two courses of squared stones with broken joints under mossy cap stones. The deck is paved in worn slabs, no two the same width.', 'before-conquest-parapet', 'after2-conquest-parapet'],
  ['parapet-end', 'The end of the wall', 'Each wall ends in a pier with a carved stone acorn on it. A lantern post replaces the bare torch pole, and the shrine column behind is rebuilt.', 'before-conquest-parapet-end', 'after2-conquest-parapet-end'],
  ['shrine', 'The shrine', `${R1} Flagstones are rounded slabs bedded into the slope where they used to be flat plates. Columns, walls and herons are all rebuilt.`, 'after-conquest-shrine', 'after2-conquest-shrine'],
  ['pillar-0', 'A whole column', 'Fluted drums that have slipped a little on each other, a capital with acorns carved round its neck, and ivy winding up. One whole column in two has a robin on a nest on top.', 'before-conquest-pillar-0', 'after2-conquest-pillar-0'],
  ['pillar-1', 'A heron with a scarf', 'The second heron got a knitted scarf. Behind it stand a broken column with its ivy in flower and a rebuilt wall.', 'before-conquest-pillar-1', 'after2-conquest-pillar-1'],
  ['ruin-0', 'A fallen wall and a broken column', 'The wall is squared stones in courses, its top broken down in steps with one block left teetering, moss on top and toadstools at the foot. Broken columns end in a ragged slant, and on some a snail is on its way up.', 'before-conquest-ruin-0', 'after2-conquest-ruin-0'],
  ['ruin-2', 'A paw print', 'One stone in the low walls carries a paw print somebody carved long ago.', 'before-conquest-ruin-2', 'after2-conquest-ruin-2'],
  ['heron-0', 'A heron with a daisy chain', 'The plinth is three real blocks. The valley folk have left a daisy chain round its neck and a bowl of acorns and berries at its feet.', 'before-conquest-heron-0', 'after2-conquest-heron-0'],
];
const FIRES = [
  ['campfire', 'The camp fire', 'Five tongues of flame in a curlier drawing where there were three plain ones. Rounded hearth stones, embers, charred split logs, a kettle keeping warm, supper on a stick, and stumps to sit on with a mug left on one.', 'before-siege-campfire', 'after2-siege-campfire'],
  ['campfire-dusk', 'The camp fire at dusk', 'The same fire as the light goes.', 'duskb-siege-campfire', 'dusk2-siege-campfire'],
  ['campfire-conquest', 'A Brackenford camp fire', 'The camps on the second map keep their own pot and log seats and get the new fire under them.', 'before-conquest-campfire', 'after2-conquest-campfire'],
  ['lantern', 'A lantern post by the gate', 'By day there was nothing here: the old torches only appeared at dusk. The posts now stand all day, each a crooked pole with an acorn on top, an iron crook, a roofed lamp and a toadstool at its foot.', 'before-siege-lantern-0', 'after2-siege-lantern-0'],
  ['lantern-dusk', 'Lit', 'At dusk the lamp is lit. It hangs lower than the old torch flame did, so its pool of light sits lower on the gate.', 'duskb-siege-lantern-0', 'dusk2-siege-lantern-0'],
  ['gate-dusk', 'The gate at dusk', 'Both gate lamps from the road.', 'duskb-siege-gate', 'dusk2-siege-gate'],
];
const FOLK = [
  ['toadhouse', 'A toadstool house', 'Somebody has moved into the middle of the first three fairy rings on each map: a door, a lit window in the cap, a crooked chimney, a doorstep.', 'before-siege-toadhouse-0', 'after2-siege-toadhouse-0'],
  ['birdhouse', 'A house for birds', 'Up to seven on each map, on poles near the broad trees, each with its tenant on the ridge.', 'before-conquest-birdhouse-0', 'after2-conquest-birdhouse-0'],
  ['scarecrow', 'A scarecrow', 'One on each map, out in the open, with button eyes, a stitched mouth and a crow that has stopped believing in it.', 'before-siege-scarecrow-0', 'after2-siege-scarecrow-0'],
  ['washing', 'Washing on a line', 'Beside the besiegers’ tents: a sock, a shirt, a nightcap and a pair of trousers.', 'before-siege-washing-0', 'after2-siege-washing-0'],
];
// Both rounds together against the game as it was, measured in one sitting on 2026-12-07.
const COST = [['Fort: meadow', 426, 321], ['Fort: gate', 477, 341], ['Fort: camp', 467, 332], ['Fort from above', 387, 292], ['Brackenford: river bank', 289, 226], ['Brackenford: shrine', 304, 234], ['Brackenford: stone bridge', 315, 222], ['Brackenford from above', 296, 199], ['Brackenford: among the willows', 372, 238]];
const L = (href, text, note = '') => `<a href="${href}">${text}</a>${note ? ` <span class="note">${note}</span>` : ''}`;
const SRC = {
  roystan: L('https://roystan.net/articles/grass-shader/', 'Roystan, grass shader'),
  godot: L('https://github.com/2Retr0/GodotGrass', 'GodotGrass'),
  tsushima: L('https://threadreaderapp.com/thread/1688939411575119872', 'Ghost of Tsushima grass talk', 'secondhand'),
  cinevva: L('https://app.cinevva.com/blog/2026-05-14-open-world-browser-part-28-grass-and-occlusion', 'Cinevva, open world in the browser'),
  terra: L('https://github.com/spacejack/terra', 'spacejack, terra'),
  splat: L('https://gamedev.net/articles/programming/graphics/advanced-terrain-texture-splatting-r3287', 'Mishkinis, terrain texture splatting', 'secondhand'),
  iq: L('https://iquilezles.org/articles/texturerepetition/', 'Inigo Quilez, texture repetition'),
  wyman: L('https://research.nvidia.com/sites/default/files/pubs/2017-02_Hashed-Alpha-Testing/Wyman2017Hashed.pdf', 'Wyman, hashed alpha testing', 'secondhand'),
  tavern: L('https://80.lv/articles/using-hand-painting-techniques-to-texture-a-d-d-inspired-tavern', 'Thomas Severi, hand-painted tavern'),
  cutlass: L('https://80.lv/articles/recreating-the-soulflame-cutlass-from-sea-of-thieves-in-3d', 'Soulflame cutlass breakdown'),
  heckel: L('https://blog.maximeheckel.com/posts/moebius-style-post-processing', 'Maxime Heckel, Moebius-style post-processing'),
  section: L('https://80.lv/articles/how-to-use-section-map-to-render-clean-edge-detection-outlines/', 'Section maps for outlines'),
};
// [method, sources, used?, note]
const METHODS = [
  ['Dark root and bright tip on every blade', [SRC.roystan, SRC.godot], true, 'The cheapest depth cue: each blade looks like it stands inside the lawn.'],
  ['Patches that differ in color and height', [SRC.tsushima, SRC.cinevva], true, 'Lush and dry patches, taller and shorter ones.'],
  ['Curved, tapered blades', [SRC.tsushima, SRC.roystan], true, 'Three triangles a blade close to, one far off.'],
  ['Grass in tiles, drawn only where the camera looks', [SRC.tsushima], true, 'New with the denser grass. Three rings of tiles; a far tile draws fewer tufts and simpler blades.'],
  ['Darker ground under the grass near the camera', [SRC.terra], true, 'Gaps between blades read as shade.'],
  ['A ragged border between grass and dirt', [SRC.splat], true, 'Simpler than the article: noise pushes the edge around.'],
  ['Two lookups at different scales to hide tiling', [SRC.iq], true, 'On bare earth.'],
  ['Alpha to coverage for plant cards', [SRC.wyman], true, 'Softer edges on reeds and flowers, when anti-aliasing is on.'],
  ['Detail at joints and ends, quiet faces between', [SRC.tavern], true, 'On every fort piece.'],
  ['Chamfered edges that catch a band of light', [SRC.cutlass], true, 'Beams and boards. Carrying the idea into code is my own step.'],
  ['One modeled part per material on weapons', [SRC.cutlass], true, 'Guards, wraps, cord and pommels are separate shapes.'],
  ['Ink lines inside shapes, from a depth and normal pass', [SRC.heckel, SRC.section], false, 'Costs two more renders of the scene each frame. A candidate for an extra quality tier.'],
  ['Blades widened when seen edge on', [SRC.tsushima, SRC.godot], false, 'Would keep the turf full at low camera angles.'],
];

const cmp = (id, name, before, after, { w = 1600, h = 900, group = '', eager = false, cls = '' } = {}) => `
        <div class="cmp${cls}"${group ? ` data-group="${group}"` : ''} data-at="split">
          <img src="img/${before}.webp" alt="${esc(name)}, before" width="${w}" height="${h}" ${eager ? '' : 'loading="lazy" '}decoding="async" draggable="false">
          <img class="after" src="img/${after}.webp" alt="${esc(name)}, after" width="${w}" height="${h}" ${eager ? '' : 'loading="lazy" '}decoding="async" draggable="false">
          <span class="bar" aria-hidden="true"></span>
          <button type="button" class="tag tag-b" data-set="100" aria-pressed="false">Before</button>
          <button type="button" class="tag tag-a" data-set="0" aria-pressed="false">After</button>
          <input type="range" id="r-${id}" min="0" max="100" step="5" value="50" aria-label="${esc(name)}: share of the picture showing before">
        </div>`;
const shot = ([file, name, text], i) => `
      <figure id="shot-${file}">${cmp(file, name, 'before-' + file, 'after-' + file, { eager: file === 'siege-meadow' })}
        <figcaption><h3>${esc(name)}</h3><p>${esc(text)}</p></figcaption>
      </figure>`;
const shot3 = ([id, name, text]) => `
      <figure id="shot-r3-${id}">${cmp('r3-' + id, name, 'r3b-' + id, 'r3a-' + id)}
        <figcaption><h3>${esc(name)}</h3><p>${esc(text)}</p></figcaption>
      </figure>`;
const shot2 = ([id, name, text]) => `
      <figure id="shot-r2-${id}">${cmp('r2-' + id, name, 'r2b-' + id, 'r2a-' + id)}
        <figcaption><h3>${esc(name)}</h3><p>${esc(text)}</p></figcaption>
      </figure>`;
const gear = ([file, name, text]) => `
      <div class="gear" id="gear-${file}">
        <div class="cap"><h3>${esc(name)}</h3><p>${esc(text)}</p></div>
        <div class="trio">${[1, 2, 3].map((v) => cmp(`gear-${file}-${v}`, `${name}, view ${v}`, `before-gear-${file}-${v}`, `after-gear-${file}-${v}`, { w: 960, h: 720, group: file, cls: ' g' })).join('')}
        </div>
      </div>`;
const ms = (b, a) => (1000 / a - 1000 / b).toFixed(2);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pine Wars Visual Pass</title>
<meta name="claude:search" content="Before and after pictures from a visual quality pass on Pine Wars, a woodland creature game. Drag across each picture to compare the grass and ground, fort and scenery pieces, the Brackenford map and the creatures' gear. It also lists the frame cost, what has not been checked, and the rendering methods behind the changes. A paper-colored review page of image comparison sliders.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Grenze+Gotisch:wght@600;800&family=Alegreya+Sans:wght@500;700&display=swap">
<style>
  :root {
    /* Layout: one column. Pictures run the full width, up to 1200px; words hold to 66 characters; a jump bar sticks to the top. */
    --bg: #f2e4c4; --bg-2: #e8d6ad; --line: #d3ba88; --ink: #2a1d15; --ink-soft: #5b4433; --accent: #87341a; --moss: #47602f;
    --display: "Grenze Gotisch", "Palatino Linotype", Georgia, serif;
    --body: "Alegreya Sans", "Trebuchet MS", system-ui, sans-serif;
    --gutter: clamp(16px, 4vw, 40px);
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) { --bg: #1f1711; --bg-2: #2b2018; --line: #4a382b; --ink: #f2e4c4; --ink-soft: #cdb994; --accent: #e9976c; --moss: #a9c486; color-scheme: dark; }
  }
  :root[data-theme="dark"] { --bg: #1f1711; --bg-2: #2b2018; --line: #4a382b; --ink: #f2e4c4; --ink-soft: #cdb994; --accent: #e9976c; --moss: #a9c486; color-scheme: dark; }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  @media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 500 1.0625rem/1.5 var(--body); }
  main { max-width: calc(1200px + 2 * var(--gutter)); margin: 0 auto; padding: 0 var(--gutter) 96px; display: flex; flex-direction: column; gap: 64px; }
  header { padding-top: 48px; display: flex; flex-direction: column; gap: 16px; }
  h1 { margin: 0; font: 800 clamp(2.5rem, 7vw, 3.75rem)/1 var(--display); text-wrap: balance; }
  h2 { margin: 0; font: 600 2.125rem/1.1 var(--display); text-wrap: balance; }
  h3 { margin: 0; font: 700 1.125rem/1.35 var(--body); }
  p { margin: 0; max-width: 66ch; }
  .lede { font-size: 1.1875rem; }
  a { color: var(--accent); text-underline-offset: 2px; }
  a:focus-visible, button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; border-radius: 2px; }
  code { font: 0.9em ui-monospace, "SF Mono", Menlo, monospace; overflow-wrap: anywhere; }
  ul { margin: 0; padding-left: 1.2em; max-width: 66ch; display: flex; flex-direction: column; gap: 8px; }
  nav { position: sticky; top: 0; z-index: 5; margin-top: -32px; padding: 10px 0; background: var(--bg); border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 4px 22px; }
  nav a { color: var(--ink); font-weight: 700; text-decoration: none; }
  nav a:hover { text-decoration: underline; }
  section { display: flex; flex-direction: column; gap: 28px; scroll-margin-top: 60px; }
  .head { display: flex; flex-direction: column; gap: 10px; }
  .shots { display: flex; flex-direction: column; gap: 44px; }
  figure, .gear { margin: 0; display: flex; flex-direction: column; gap: 10px; scroll-margin-top: 60px; }
  figcaption, .cap { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 14px; }
  figcaption p, .cap p { color: var(--ink-soft); }
  .cmp { --p: 50%; position: relative; aspect-ratio: 16 / 9; overflow: hidden; border-radius: 4px; background: var(--bg-2); outline: 1px solid var(--line); cursor: ew-resize; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
  .cmp.g { aspect-ratio: 4 / 3; }
  .cmp img { position: absolute; inset: 0; width: 100%; height: 100%; max-width: 100%; object-fit: cover; display: block; pointer-events: none; }
  .cmp img.after { clip-path: inset(0 0 0 var(--p)); }
  .bar { position: absolute; top: 0; bottom: 0; left: var(--p); width: 2px; margin-left: -1px; background: #f2e4c4; box-shadow: 0 0 0 1px rgba(42, 29, 21, 0.6); pointer-events: none; }
  .bar::after { content: "\\2039\\00a0\\203a"; position: absolute; top: 50%; left: 50%; width: 30px; height: 30px; transform: translate(-50%, -50%); display: grid; place-items: center; border-radius: 50%; background: #f2e4c4; color: #2a1d15; box-shadow: 0 0 0 1.5px #2a1d15; font: 700 15px/1 var(--body); }
  .cmp[data-at="before"] .bar, .cmp[data-at="after"] .bar { opacity: 0; }
  .tag { position: absolute; top: 10px; padding: 7px 10px; border: 0; border-radius: 3px; background: rgba(42, 29, 21, 0.8); color: #f2e4c4; font: 700 0.8125rem/1 var(--body); letter-spacing: 0.02em; cursor: pointer; }
  .tag-b { left: 10px; }
  .tag-a { right: 10px; }
  .tag[aria-pressed="true"] { background: #a13d1e; color: #fff8e8; }
  .tag:focus-visible { outline-color: #f2e4c4; }
  .cmp input { position: absolute; left: 0; bottom: 0; width: 100%; height: 1px; margin: 0; opacity: 0; pointer-events: none; }
  .cmp:has(input:focus-visible) { outline: 3px solid var(--accent); outline-offset: 3px; }
  .trio { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  @media (max-width: 720px) { .trio { grid-template-columns: minmax(0, 1fr); } }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th, td { padding: 9px 24px 9px 0; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
  th { color: var(--ink-soft); font-size: 0.9375rem; font-weight: 700; }
  .num { text-align: right; }
  #methods table { min-width: 720px; }
  #methods td:first-child { font-weight: 700; min-width: 15em; }
  #methods td:nth-child(2) { min-width: 15em; }
  .pill { display: inline-block; margin-right: 8px; padding: 1px 9px; border: 1.5px solid currentColor; border-radius: 999px; font-size: 0.8125rem; font-weight: 700; white-space: nowrap; }
  .pill.used { color: var(--moss); }
  .pill.no { color: var(--ink-soft); }
  .note { color: var(--ink-soft); font-size: 0.875rem; }
</style>
</head>
<body>
<main>
  <header>
    <h1>Pine Wars visual pass</h1>
    <p class="lede">The newest work comes first: denser grass. Round two follows: the willows, the stonework, the fires and lamps, and things the valley's folk have put up. Round one is last, as it stood: grass and ground, the fort and scenery pieces, and the creatures' gear. Drag across any picture to wipe between before and after, or use its Before and After corners to flip the whole frame.</p>
    <p>All of it sits on the branch <code>claude/pinewars-visual-quality-b488c9</code>. Nothing is committed or merged, so players see none of it yet. Round two's close-up before pictures are the game before either round, so the grass in them is the old grass.</p>
  </header>

  <nav aria-label="Sections">
    <a href="#unsure">Least sure</a>
    <a href="#dense">Denser grass</a>
    <a href="#willows">Willows</a>
    <a href="#stone">Stone</a>
    <a href="#fires">Fires and lamps</a>
    <a href="#folk">Around the valley</a>
    <a href="#grass">Grass and ground</a>
    <a href="#fort">Fort and scenery</a>
    <a href="#brackenford">Brackenford</a>
    <a href="#gear">Gear</a>
    <a href="#cost">Cost</a>
    <a href="#methods">Methods</a>
  </nav>

  <section id="unsure">
    <h2>Where I am least sure</h2>
    <ul>
      <li>Thick grass hides more of what lies in it. I have not looked at pine cones, dropped things or a small creature's feet in it during play (<a href="#shot-r3-low">Low in the meadow</a>). The blades are no taller than before.</li>
      <li>The grass reads paler and more yellow-green near you, because the shaded ground no longer shows between the blades (<a href="#shot-r3-down">Looking down</a>).</li>
      <li>How far the whimsy now goes. There is a <a href="#shot-r2-willow-door">toadstool porch</a> on a willow, <a href="#shot-r2-toadhouse">toadstool houses</a>, a <a href="#shot-r2-pillar-1">scarf on a heron</a> and <a href="#shot-r2-washing">washing on a line</a>. The <a href="#shot-r2-scarecrow">scarecrow</a> has button eyes and a stitched mouth, the only face in the scenery. Say which of these tips into cartoon.</li>
      <li>Nobody can bump into the new small things. Creatures walk through the stools, the washing, the birdhouse poles, the toadstool houses and the scarecrow.</li>
      <li>A willow's strands fill the screen while you walk through its curtain. That was true of the old planks too, and there are more strands now.</li>
      <li>Stone has lichen in soft blotches. In these pictures I can barely pick it out, so it may want to be stronger.</li>
      <li>The lamps hang at about head height, where the torch flames sat above it. The <a href="#shot-r2-lantern-dusk">pool of light at dusk</a> is lower and smaller.</li>
      <li>Brackenford pays the most for round two. See <a href="#cost">Cost</a>.</li>
      <li>From round one: the leaf and acorn touches on the <a href="#gear">gear</a> are small.</li>
    </ul>
  </section>

  <section id="dense">
    <div class="head">
      <h2>Denser grass</h2>
      <p>There are methods for it, and the game was already using the main one: every blade is placed and bent by the graphics card. What it did not do was choose what to draw. The old turf drew every tuft in a square round you, and by my estimate about four in five of those were behind you or already faded out. The turf is now laid in small tiles, and each frame only the tiles on screen are drawn. Far tiles draw fewer tufts, each blade as one triangle. That saving pays for the density: about five times the blades underfoot, for ${Math.round((1 - mean(TURF_MS.now) / mean(TURF_MS.old)) * 100)}% less time than the old turf took. See <a href="#cost">Cost</a>.</p>
    </div>
    <div class="shots">${DENSE.map(shot3).join('')}
    </div>
  </section>

  <section id="willows">
    <div class="head">
      <h2>Willows</h2>
      <p>All 54 on Brackenford are rebuilt. Their strands now swing in the wind from where they are tied, which these stills cannot show.</p>
    </div>
    <div class="shots">${WILLOWS.map(shot2).join('')}
    </div>
  </section>

  <section id="stone">
    <div class="head">
      <h2>Stone</h2>
      <p>The bridge, the shrine's columns and walls, the herons and the flagstones were plain blocks with a faint grain. Each is now built stone by stone.</p>
    </div>
    <div class="shots">${STONE.map(shot2).join('')}
    </div>
  </section>

  <section id="fires">
    <div class="head">
      <h2>Fires and lamps</h2>
      <p>Every camp fire on both maps is the new one, and every torch pole is a lantern post.</p>
    </div>
    <div class="shots">${FIRES.map(shot2).join('')}
    </div>
  </section>

  <section id="folk">
    <div class="head">
      <h2>Around the valley</h2>
      <p>New things on High quality, placed where nothing is fought over.</p>
    </div>
    <div class="shots">${FOLK.map(shot2).join('')}
    </div>
  </section>

  <section id="grass">
    <div class="head">
      <h2>Grass and ground</h2>
      <p>The close turf is a ring of real blades around the camera, drawn only on High quality. Past it the ground is painted, with denser painted blades than before.</p>
    </div>
    <div class="shots">${GRASS.map(shot).join('')}
    </div>
  </section>

  <section id="fort">
    <div class="head">
      <h2>Fort and scenery</h2>
      <p>Every fort and scenery piece is rebuilt from shaped timber, rope, iron and stone in place of plain blocks. Pieces of one kind now differ, and a share of them carry something extra.</p>
    </div>
    <div class="shots">${FORT.map(shot).join('')}
    </div>
  </section>

  <section id="brackenford">
    <div class="head">
      <h2>Brackenford</h2>
      <p>The second map is built from the same pieces, so most of round one carried over. These after pictures are from the end of round one: the willows, stone and fires in them have since changed again.</p>
    </div>
    <div class="shots">${BRACKEN.map(shot).join('')}
    </div>
  </section>

  <section id="gear">
    <div class="head">
      <h2>Gear</h2>
      <p>Each weapon as first person builds it, from three sides. Dragging one view moves all three. The crossbow is unchanged and left out.</p>
    </div>
    <div class="shots">${GEAR.map(gear).join('')}
    </div>
  </section>

  <section id="cost">
    <div class="head">
      <h2>Frame cost</h2>
      <p>Measured at 1600 by 900 on High quality with the frame cap off, on this Mac: both rounds together against the game as it was. The rate fell by about a quarter on the fort map and by a fifth to a third on Brackenford. That is 0.8 to 1.6 ms more work per frame; a frame at 60 a second has 16.7 ms to spend. At the river bank Brackenford went from 246 to 334 draw calls and from 1.1 to 1.9 million triangles, most of the new ones in the willows.</p>
    </div>
    <div class="scroll">
      <table>
        <thead><tr><th>View</th><th class="num">Before</th><th class="num">After</th><th class="num">Added per frame</th></tr></thead>
        <tbody>${COST.map(([n, b, a]) => `
          <tr><td>${n}</td><td class="num">${b} fps</td><td class="num">${a} fps</td><td class="num">${ms(b, a)} ms</td></tr>`).join('')}
        </tbody>
      </table>
    </div>
    <p>The denser grass was timed on its own, because this Mac was busy with other work and whole-frame rates were jumping about: the old turf and the new were each drawn sixteen times over in the same scene and the extra time divided out. The old turf added ${mean(TURF_MS.old).toFixed(2)} ms to a frame and the new one adds ${mean(TURF_MS.now).toFixed(2)} ms (four meadow views, two runs of each). It puts about 91,000 triangles on screen where the old one sent 270,000 to the card. The table above was measured before the grass changed. On this Mac the cost of grass goes by how much of the screen the blades cover, so thicker still costs more: a near ring half as thick again cost roughly 0.07 ms more.</p>
    <p>Fast quality keeps the old piece shapes and draws no turf ring, toadstool houses, birdhouses, scarecrow or washing. It does get the new willows with fewer strands, the bridge, the herons, the fires and the lantern posts. Phones start on Fast, and I have not measured Fast since round two. Fast has no turf, so the denser grass changes nothing there.</p>
    <h3>Not checked yet</h3>
    <ul>
      <li>A real phone or a weak graphics card on High.</li>
      <li>The new gear in first person during play, and the bow's draw with its new limbs.</li>
      <li>Pieces rising as they are built and falling when broken, now that each has its own turn.</li>
      <li>Fast quality after round two.</li>
      <li>The denser grass on any other graphics card. This Mac's card does not pay for blades hidden behind other blades, and many cards do.</li>
      <li>The denser grass in play: pickups lying in it, creatures pushing through it, and turning fast.</li>
      <li>Rain and full night. Dusk is in the pictures.</li>
      <li>A match in play on Brackenford with the new willows, to see whether the swinging strands distract.</li>
      <li>Thin dark lines cross the dirt in a few pictures. They are in the before pictures too, and I have not looked into them.</li>
    </ul>
  </section>

  <section id="methods">
    <div class="head">
      <h2>Methods behind it</h2>
      <p>What I read before building, and whether it went in. A source marked secondhand was read through someone else's summary, not the original.</p>
    </div>
    <div class="scroll">
      <table>
        <thead><tr><th>Method</th><th>Source</th><th>In this build</th></tr></thead>
        <tbody>${METHODS.map(([m, src, used, note]) => `
          <tr><td>${m}</td><td>${src.join('<br>')}</td><td><span class="pill ${used ? 'used' : 'no'}">${used ? 'Used' : 'Not used'}</span>${note}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>
  </section>
</main>
<script>
  // Each picture pair: --p is how far from the left the divider sits. Left of it is before, right of it is after.
  const groups = new Map();
  for (const el of document.querySelectorAll('.cmp')) {
    const g = el.dataset.group;
    if (g) groups.set(g, [...(groups.get(g) || []), el]);
  }
  for (const el of document.querySelectorAll('.cmp')) {
    const peers = el.dataset.group ? groups.get(el.dataset.group) : [el];
    const set = (v) => {
      v = Math.max(0, Math.min(100, v));
      const at = v <= 0.5 ? 'after' : v >= 99.5 ? 'before' : 'split';
      for (const p of peers) {
        p.style.setProperty('--p', v + '%');
        p.dataset.at = at;
        p.querySelector('input').value = v;
        p.querySelector('.tag-b').setAttribute('aria-pressed', at === 'before');
        p.querySelector('.tag-a').setAttribute('aria-pressed', at === 'after');
      }
    };
    const toPointer = (e) => { const r = el.getBoundingClientRect(); set(((e.clientX - r.left) / r.width) * 100); };
    let startX = null, live = false;
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || e.button > 0) return;
      startX = e.clientX; live = e.pointerType !== 'touch';
      try { el.setPointerCapture(e.pointerId); } catch {}
      if (live) toPointer(e);
    });
    el.addEventListener('pointermove', (e) => {
      if (startX === null) return;
      // A finger has to move sideways a little first, so scrolling the page past a picture leaves it alone.
      if (!live && Math.abs(e.clientX - startX) > 8) live = true;
      if (live) toPointer(e);
    });
    for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => { startX = null; live = false; });
    el.querySelector('input').addEventListener('input', (e) => set(+e.target.value));
    for (const b of el.querySelectorAll('button')) b.addEventListener('click', () => set(+b.dataset.set));
  }
</script>
</body>
</html>
`;
writeFileSync(OUT, html);
console.log('wrote', OUT, (html.length / 1024).toFixed(1) + ' KB');
