// Swiping between cards: on a card's page, the next or previous card of the list you came to it from (your collection
// as it's sorted and filtered, a set's pockets, the shop's stock). A screen offers its cards as it draws them
// (offerList); a card opened from that screen swipes through them, and so does each card swiped to. Swiping replaces
// the page rather than stacking it, so Back still goes straight back to the list. The arrows at the top of the card's
// page, and the keyboard's left and right arrows, do the same.
import {useEffect} from "./ui.js";

const norm = h => String(h || "").replace(/^#?\/?/, "") || "cards";
const isCard = h => norm(h).startsWith("card/");
const pidOf = h => { const m = /^card\/(\d+)/.exec(norm(h)); return m ? m[1] : null; };
let offered = null;   // {at (the screen's address), list: [addresses of its cards]}
let active = null;    // the list the card on show swipes through, or null
let beside = false;   // (a list drawn beside the card, on a wide screen: what it offers is the list at once)
export const offerList = list => {
  offered = {at: norm(location.hash), list};
  if (beside && isCard(location.hash)) active = list;
};
export const setBeside = on => { beside = !!on; };
// where an address is in a list: the very card, else the same printing
function indexIn(list, h) {
  const n = norm(h), i = list.findIndex(x => norm(x) === n);
  if (i >= 0) return i;
  const id = pidOf(h);
  return id ? list.findIndex(x => pidOf(x) === id) : -1;
}
addEventListener("hashchange", e => {
  const from = norm((e.oldURL || "").split("#")[1]), to = location.hash;
  if (!isCard(to)) { active = null; return; }
  if (offered && offered.at === from && indexIn(offered.list, to) >= 0) active = offered.list;
  else if (!(isCard(from) && active && indexIn(active, to) >= 0)) active = null;
});

// the card on show in its list: {i, n, prev, next}, or null when it wasn't opened from one
export function swipeAt() {
  if (!active || !isCard(location.hash)) return null;
  const i = indexIn(active, location.hash);
  if (i < 0 || active.length < 2) return null;
  return {i, n: active.length, prev: i > 0 ? active[i - 1] : null, next: i < active.length - 1 ? active[i + 1] : null};
}
let came = "";
export function swipeTo(href, dir) {
  if (!href) return;
  came = dir;
  location.replace(href.startsWith("#") ? href : "#/" + href);
}
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// the card's page: swiping its card (and the page around it) left or right, and the arrow keys. el: a ref to the page's
// main part (ready: drawn); at: swipeAt(); id: which card
export function useCardSwipe(ref, at, id, ready) {
  // (the card swiped to slides in from the side it came from)
  useEffect(() => {
    const c = ref.current && ref.current.querySelector(".slab-case");
    if (!c) return;
    c.style.transition = ""; c.style.transform = ""; c.style.opacity = "";
    if (came && !calm() && c.animate) c.animate([{transform: "translateX(" + (came === "next" ? 56 : -56) + "px)", opacity: 0.2}, {transform: "none", opacity: 1}], {duration: 200, easing: "cubic-bezier(.2,.8,.3,1)"});
    came = "";
  }, [id, ready]);
  // (where it is read as it happens: the card may have changed since these were set up)
  const on = !!at;
  useEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    const now = () => swipeAt() || {};
    let pid = null, sx = 0, sy = 0, dx = 0, t0 = 0, going = false, swallow = false;
    const pic = () => el.querySelector(".slab-case");
    const down = e => {
      swallow = false;
      if (e.pointerType === "mouse" || !e.isPrimary) return;
      if (e.target.closest("input, select, textarea, .seg, .chart, .sheet")) return;
      if (e.clientX < 24 || e.clientX > innerWidth - 24) return;   // (the phone's own edge gestures)
      pid = e.pointerId; sx = e.clientX; sy = e.clientY; dx = 0; t0 = Date.now(); going = false;
    };
    const move = e => {
      if (e.pointerId !== pid) return;
      const x = e.clientX - sx, y = e.clientY - sy;
      if (!going) {
        if (Math.abs(x) > 12 && Math.abs(x) > Math.abs(y) * 1.4) going = true;
        else { if (Math.abs(y) > 12) pid = null; return; }
      }
      dx = x;
      const a = now(), end = (x > 0 && !a.prev) || (x < 0 && !a.next), c = pic();
      if (c) { c.style.transition = "none"; c.style.transform = "translateX(" + (end ? x / 4 : x) + "px)" + (end ? "" : " rotate(" + (x / 60).toFixed(2) + "deg)"); }
    };
    const up = e => {
      if (e.pointerId !== pid) return;
      pid = null;
      if (!going) return;
      swallow = true;
      const a = now(), c = pic(), to = dx < 0 ? a.next : a.prev, fast = Math.abs(dx) / Math.max(1, Date.now() - t0) > 0.5;
      if (to && (Math.abs(dx) > 80 || (fast && Math.abs(dx) > 30))) {
        if (c && !calm()) { c.style.transition = "transform .14s ease-in, opacity .14s ease-in"; c.style.transform = "translateX(" + (dx < 0 ? -1 : 1) * innerWidth * 0.6 + "px)"; c.style.opacity = "0"; }
        setTimeout(() => swipeTo(to, dx < 0 ? "next" : "prev"), calm() ? 0 : 120);
      } else if (c) { c.style.transition = "transform .2s ease"; c.style.transform = ""; }
    };
    const cancel = e => { if (e.pointerId !== pid) return; pid = null; const c = pic(); if (c) { c.style.transition = "transform .2s ease"; c.style.transform = ""; } };
    // (the lift that ends a swipe doesn't also tap what's under it)
    const click = e => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } };
    const key = e => {
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || document.querySelector(".sheet")) return;
      if (e.target.closest && e.target.closest("input, select, textarea, [contenteditable]")) return;
      const a = now();
      if (e.key === "ArrowLeft" && a.prev) { e.preventDefault(); swipeTo(a.prev, "prev"); }
      if (e.key === "ArrowRight" && a.next) { e.preventDefault(); swipeTo(a.next, "next"); }
    };
    el.addEventListener("pointerdown", down);
    addEventListener("pointermove", move, {passive: true});
    addEventListener("pointerup", up);
    addEventListener("pointercancel", cancel);
    el.addEventListener("click", click, true);
    addEventListener("keydown", key);
    return () => {
      el.removeEventListener("pointerdown", down);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", cancel);
      el.removeEventListener("click", click, true);
      removeEventListener("keydown", key);
    };
  }, [ready, on]);
}
