// Couch play: this page may be one player's panel on a shared screen (couch.html holds up to four, one controller
// each). Imported first by main.js, so all of this is in place before anything else reads storage or moves focus.
// In a panel:
// - the controller comes from the couch page (it hands each panel its own), and keys, mouse and touch are left alone;
// - storage is the panel's own from player 2 on (name, creature, Kid Gloves, tips seen), so each child keeps theirs;
// - focus is the panel's own: a page can hold only one focused frame, and four menus need four highlighted buttons;
// - the address stays put, so a reload comes back as the same panel.
export const SEAT = (() => {
  try {
    const n = +new URLSearchParams(location.search).get('seat');
    return n >= 1 && n <= 4 && window.parent !== window && window.parent.__couch ? n : 0;
  } catch { return 0; } // (a page on another site framing this one can't be its couch)
})();
export const couch = SEAT ? window.parent.__couch : null;

if (SEAT) {
  document.documentElement.classList.add('seat');
  if (SEAT > 1) {
    const S = Storage.prototype, get = S.getItem, set = S.setItem, rm = S.removeItem, key = (k) => `seat${SEAT}:${k}`;
    S.getItem = function (k) { return get.call(this, key(k)); };
    S.setItem = function (k, v) { return set.call(this, key(k), v); };
    S.removeItem = function (k) { return rm.call(this, key(k)); };
  }
  // The button a controller is on is marked by a class (styled like focus) and stands in for document.activeElement.
  let on = null;
  const E = HTMLElement.prototype;
  E.focus = function (o) {
    if (on !== this) { if (on) on.classList.remove('vfocus'); on = this; this.classList.add('vfocus'); }
    if (!(o && o.preventScroll)) try { this.scrollIntoView({ block: 'nearest' }); } catch {}
  };
  E.blur = function () { if (on === this) { on.classList.remove('vfocus'); on = null; } };
  Object.defineProperty(document, 'activeElement', { configurable: true, get: () => (on && on.isConnected ? on : document.body) });
  history.replaceState = () => {};
}
