// The screen scrolls inside the app's frame (.shell); the page itself never does. iOS 26 (Safari and home-screen apps
// alike) misplaces bars fixed to the bottom of a page that scrolls: after the keyboard has been up, or with Reduce
// Motion's cross-fades on, the tab bar floats up to the middle of the screen as you scroll up. With the page still,
// there's nothing for it to drift with. These are the frame's scrolling, for anything that moves it.
export const scroller = () => document.querySelector(".shell") || document.scrollingElement || document.documentElement;
export const pageY = () => scroller().scrollTop;
export const pageTo = y => scroller().scrollTo(0, y);
export const pageBy = dy => scroller().scrollBy(0, dy);
// (iOS may still nudge the page itself to show a field above the keyboard: once the keyboard is down, put it back)
export function keepPageStill() {
  const vv = window.visualViewport;
  if (!vv) return;
  const settle = () => { if (vv.height >= innerHeight - 2 && (window.scrollY || document.documentElement.scrollTop)) window.scrollTo(0, 0); };
  vv.addEventListener("resize", settle);
  vv.addEventListener("scroll", settle);
  addEventListener("focusout", () => setTimeout(settle, 300));
}

// Where you were on each screen you've been to (each step in the phone's history), so going back (or forward) returns
// there. The browser does this itself only for a page that scrolls, so it's kept here: the frame's scroll, recorded as
// you scroll, against an id put on the history step; kept for the visit (and through a reload) in sessionStorage.
const SPOTS_KEY = "cvn.spots";
let spots = new Map(), here = null, pending = null, touched = 0;
const stepId = () => {
  let s = history.state;
  if (!s || !s.cvnSpot) {
    s = Object.assign({}, s || {}, {cvnSpot: Date.now().toString(36) + Math.random().toString(36).slice(2, 7)});
    try { history.replaceState(s, ""); } catch (e) { /* (too many: no spot kept for this one) */ }
  }
  return s.cvnSpot;
};
export function trackSpots() {
  try { spots = new Map(Object.entries(JSON.parse(sessionStorage.getItem(SPOTS_KEY) || "{}"))); } catch (e) { /* (off) */ }
  here = stepId();
  // (a reload: back to where you were, as the browser would)
  pending = spots.has(here) ? spots.get(here) : null;
  addEventListener("scroll", e => { if (here && e.target === scroller()) spots.set(here, Math.round(scroller().scrollTop)); }, {passive: true, capture: true});
  const save = () => { try { sessionStorage.setItem(SPOTS_KEY, JSON.stringify(Object.fromEntries([...spots].slice(-200)))); } catch (e) { /* (off) */ } };
  addEventListener("pagehide", save);
  addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") save(); });
  for (const t of ["pointerdown", "wheel", "touchstart", "keydown"]) addEventListener(t, () => { touched = Date.now(); }, {passive: true, capture: true});
}
// (on arriving at a screen, before it's drawn: a step you've been on before comes back to its spot)
export function arrived() {
  const s = history.state, id = s && s.cvnSpot;
  pending = id && spots.has(id) ? spots.get(id) : null;
  here = stepId();
}
// the spot to go back to, once (null: a screen you haven't been on, which starts at its top)
export function takeSpot() { const y = pending; pending = null; return y; }
// back to a spot once the screen is tall enough for it (its cards drawn), unless you touch it first
export function returnTo(y) {
  const start = Date.now();
  let reached = 0;
  const tick = () => {
    if (touched > start) return;
    const el = scroller();
    if (el.scrollHeight >= y + el.clientHeight - 2 || Date.now() - start > 1500) {
      if (Math.abs(el.scrollTop - y) > 1) el.scrollTo(0, y);
      reached = reached || Date.now();
    }
    if (Date.now() - start < 4000 && (!reached || Date.now() - reached < 400)) setTimeout(tick, 50);
  };
  tick();
}
