// A master set's binder the way it is in real life: pages of 4, 9, 12 or 16 pockets, the pockets in your own order,
// and pack art or an empty spot wherever you keep one. Kept on the checklist (and synced with it):
//   per     pockets on a page (9 unless chosen)
//   layout  the pockets in order: a card's product id, "copy:<product id>:<k>" an extra copy of it (decoration: a
//           second field center, say), "pack:<product id>:<k>" a pack's art, "gap:<k>" an empty spot
//   fit     how each pack art is cut to fill its pocket, if moved from the usual cut: {"pack:...": {z, x, y}}
import {html, useState, useEffect, Icon, Sleeve, cleanName, labelOf, toast, uid, imgUrl} from "../ui.js";
import {put} from "../store.js";
import {sets as allSets, setMarket, search} from "../data.js";

export const PAGE_SIZES = [4, 9, 12, 16];
// (a binder's page: 2 x 2, 3 x 3, 4 across by 3 down, 4 x 4)
const COLS = {4: 2, 9: 3, 12: 4, 16: 4};
// (how wide a page needs to be before two fit side by side, like an open binder)
const PAGE_MIN = {4: 240, 9: 300, 12: 420, 16: 420};
export const perOf = list => PAGE_SIZES.includes(list && list.per) ? list.per : 9;
export const colsOf = per => COLS[per] || 3;
export const pageMinOf = per => PAGE_MIN[per] || 300;

const isPack = k => typeof k === "string" && k.startsWith("pack:");
const isGap = k => typeof k === "string" && k.startsWith("gap:");
const isCopy = k => typeof k === "string" && k.startsWith("copy:");

// the binder's pockets in order: [{key, card} | {key, card, copy: true} | {key, pack: product id} | {key, gap: true}]. An
// extra copy shows while its card does (a field center's, unless field centers are turned off). A card the layout doesn't
// place (new to the set, or turned back on) goes after the card before it in the set's order (the set's first card:
// before the first card, so pack art at the front stays at the front).
export function arrange(cards, layout) {
  if (!cards) return [];
  if (!layout || !layout.length) return cards.map(p => ({key: p.id, card: p}));
  const byId = new Map(cards.map(p => [p.id, p]));
  const out = [], placed = new Set();
  for (const k of layout) {
    if (typeof k === "number") {
      const p = byId.get(k);
      if (p && !placed.has(k)) { out.push({key: k, card: p}); placed.add(k); }
    } else if (isCopy(k)) {
      const p = byId.get(+k.split(":")[1]);
      if (p) out.push({key: k, card: p, copy: true});
    } else if (isPack(k)) out.push({key: k, pack: +k.split(":")[1]});
    else if (isGap(k)) out.push({key: k, gap: true});
  }
  let before = null;
  for (const p of cards) {
    if (!placed.has(p.id)) {
      const first = out.findIndex(s => s.card);
      out.splice(before == null ? (first < 0 ? out.length : first) : out.findIndex(s => s.key === before) + 1, 0, {key: p.id, card: p});
      placed.add(p.id);
    }
    before = p.id;
  }
  return out;
}

// a pocket moved to where another one is (the ones between shift along, as they would in the binder)
export function moved(keys, from, to) {
  const out = keys.slice(), i = out.indexOf(from), j = out.indexOf(to);
  if (i < 0 || j < 0 || i === j) return out;
  out.splice(i, 1);
  out.splice(j, 0, from);
  return out;
}

// the order to keep: the pockets shown, with the ones hidden for now (tokens turned off, say, and their extra copies)
// kept where they were
export function keepHidden(keys, old) {
  const shown = new Set(keys), after = new Map(), lead = [];
  let prev = null;
  for (const k of old || []) {
    if (shown.has(k)) { prev = k; continue; }
    if (prev == null) lead.push(k);
    else { if (!after.has(prev)) after.set(prev, []); after.get(prev).push(k); }
  }
  const out = lead.slice();
  for (const k of keys) { out.push(k); if (after.has(k)) out.push(...after.get(k)); }
  return out;
}
export const saveLayout = (list, keys, without) => {
  // (without: a pocket taken out, gone from the order whether shown or not)
  const layout = keepHidden(keys.filter(k => k !== without), (list.layout || []).filter(k => k !== without)), fit = {};
  for (const k of Object.keys(list.fit || {})) if (layout.includes(k)) fit[k] = list.fit[k];   // (a pack art taken out: its cut too)
  return put("lists", Object.assign({}, list, {layout, fit}));
};
// (each pocket's own short name: the random end of an id, so two added at once never share one)
const tag = () => uid().slice(-8);
export const newPack = id => "pack:" + id + ":" + tag();
export const newGap = () => "gap:" + tag();
export const newCopy = id => "copy:" + id + ":" + tag();
// which pockets are filled: a card's own pocket by your first copy (wherever its extra copies are), each extra copy by
// one more, in binder order. owned: product id -> how many you have
export function filled(slots, owned) {
  const copies = new Map(), out = new Map();
  for (const s of slots) {
    if (!s.card) continue;
    let need = 1;
    if (s.copy) { const n = (copies.get(s.card.id) || 0) + 1; copies.set(s.card.id, n); need = 1 + n; }
    out.set(s.key, (owned.get(s.card.id) || 0) >= need);
  }
  return out;
}

// what a pocket holds, in words: "Red-Eyes Black Dragon Exceed (EN036 Ultra)", "the pack art", "the empty spot"
export function pocketName(slot) {
  if (!slot) return "";
  if (slot.gap) return "the empty spot";
  if (slot.pack) return "the pack art";
  if (slot.copy) return "an extra copy of " + pocketName({card: slot.card});
  const p = slot.card, code = p.tag === "center" ? "" : (p.number || "").replace(/^.*-/, "");
  return cleanName(p.name) + " (" + [code, labelOf(p)].filter(Boolean).join(" ") + ")";
}

// ---------- pack art cut to fill a pocket, the way a pack is trimmed around a card ----------
const CARD = 59 / 86;        // a card, width over height
const PACK = 0.56;           // a booster pack: TCGplayer's photo shows it the photo's full height, in the middle
const CARD_OF_PACK = 0.84;   // a card is about 84% as wide as a pack
export const FIT_LIMITS = {z: [CARD_OF_PACK, 2.5]};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// where a pack's photo (W x H) sits in a pocket, as percentages of the pocket: {width, height, left, top}. fit: z zoom
// (1 a card-sized cut of the pack; less shows more of it), x and y from -1 to 1 (the cut moved left/right, up/down)
export function packCrop(W, H, fit) {
  fit = fit || {};
  const z = clamp(fit.z || 1, 0.5, 3), pw = Math.min(W, PACK * H);
  let cw = CARD_OF_PACK * pw / z, ch = cw / CARD;
  if (cw > W) { cw = W; ch = cw / CARD; }
  if (ch > H) { ch = H; cw = ch * CARD; }
  // (side to side within the pack, when the cut is narrower than it; up and down within the photo)
  const bx = cw <= pw ? (W - pw) / 2 : 0, bw = cw <= pw ? pw : W;
  const cx = bx + (bw - cw) * (1 + clamp(fit.x || 0, -1, 1)) / 2, cy = (H - ch) * (1 + clamp(fit.y || 0, -1, 1)) / 2;
  return {width: W / cw * 100, height: H / ch * 100, left: -cx / cw * 100, top: -cy / ch * 100};
}
export function PackArt({p, fit}) {
  const [dims, setDims] = useState(null);
  const [tries, setTries] = useState(0);
  const src = !p ? null : tries === 0 ? imgUrl(p, "big") : tries === 1 ? imgUrl(p) : null;
  const c = packCrop(dims ? dims[0] : 1, dims ? dims[1] : 1, fit);
  const r = n => Math.round(n * 100) / 100;
  return html`<div class="sleeve pack-art">
    ${src ? html`<img key=${src} src=${src} alt="" loading="lazy" decoding="async" style=${"width:" + r(c.width) + "%;height:" + r(c.height) + "%;left:" + r(c.left) + "%;top:" + r(c.top) + "%"}
      onLoad=${e => setDims([e.target.naturalWidth || 1, e.target.naturalHeight || 1])} onError=${() => setTries(tries + 1)}/>` : null}
    ${p && !src ? html`<span class="stand-in">${cleanName(p.name)}</span>` : null}</div>`;
}
// adjusting a pack art's cut to match the real one: zoom, side to side, up and down
export function FitSheet({list, slotKey, p, onClose}) {
  const [f, setF] = useState((list.fit && list.fit[slotKey]) || {});
  const save = next => put("lists", Object.assign({}, list, {fit: Object.assign({}, list.fit || {}, {[slotKey]: next})}));
  const slider = (k, label, lo, hi, dflt) => html`<label class="field"><span>${label}</span>
    <input type="range" min=${lo} max=${hi} step="0.01" value=${f[k] != null ? f[k] : dflt} aria-label=${label}
      onInput=${e => setF(Object.assign({}, f, {[k]: +e.target.value}))} onChange=${e => save(Object.assign({}, f, {[k]: +e.target.value}))}/></label>`;
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="fitTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="fitTitle">Fit the pack art</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div class="fit-sheet"><div class="fit-preview"><${PackArt} p=${p} fit=${f}/></div>
        <div>${slider("z", "Zoom", FIT_LIMITS.z[0], FIT_LIMITS.z[1], 1)}${slider("x", "Left and right", -1, 1, 0)}${slider("y", "Up and down", -1, 1, 0)}
          <p class="hint">Starts as a card-sized cut from the middle of the pack. Move it to match how you cut yours.</p>
          <div class="btn-row"><button class="btn btn-quiet" type="button" onClick=${() => { setF({}); save({}); }}>Reset</button>
            <button class="btn btn-ink" type="button" onClick=${onClose}>Done</button></div></div></div>
    </div>`;
}

// ---------- the binder's settings: pockets on a page, arranging, the set's own order again ----------
export function BinderSheet({list, onClose, onArrange}) {
  const per = perOf(list);
  const setPer = n => put("lists", Object.assign({}, list, {per: n}));
  const reset = () => {
    const o = Object.assign({}, list);
    delete o.layout;
    toast("Back in the set's order", put("lists", o));
    onClose();
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="binderTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="binderTitle">Binder</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div class="field"><span>Pockets on a page</span>
        <div class="seg" role="group" aria-label="Pockets on a page">${PAGE_SIZES.map(n => html`<button type="button" class="chip" aria-pressed=${per === n} onClick=${() => setPer(n)}>${n}</button>`)}</div></div>
      <button class="btn btn-ink" type="button" onClick=${onArrange}><${Icon} name="binder"/>Arrange the pockets</button>
      <p class="hint">Put the cards in your binder's order, and add pack art, extra copies of a card (a field center to decorate with, say) or an empty spot anywhere. Drag a card where it goes (on a phone, hold it first), or tap it and then its pocket.</p>
      ${list.layout ? html`<button class="btn btn-quiet" type="button" onClick=${reset}>Back to the set's order</button>
        <p class="hint">Every card in number order again, without the pack art and empty spots.</p>` : null}
    </div>`;
}

// ---------- picking a pack's art: the set's packs (and sleeved packs, whose art can differ), or any pack ----------
export function PackPicker({list, onPick, onClose}) {
  const [own, setOwn] = useState(null);
  const [text, setText] = useState("");
  const [found, setFound] = useState([]);
  useEffect(() => {
    let live = true;
    (async () => {
      let packs = [];
      if (list.kind === "set") {
        const s = (await allSets()).find(x => x.id === list.setId);
        if (s) {
          const m = await setMarket(s.i);
          packs = m.sealed.filter(p => p.sealedKind === "pack" || p.sealedKind === "sleeved");
          if (!packs.length) packs = m.sealed;
        }
      }
      if (live) setOwn(packs);
    })();
    return () => { live = false; };
  }, [list.setId]);
  useEffect(() => {
    const t = text.trim();
    if (!t) { setFound([]); return; }
    let live = true;
    const k = setTimeout(() => search(t, {limit: 60}).then(r => live && setFound(r.items.filter(p => p.kind === "sealed" && /\bpack\b|booster/i.test(p.name)).slice(0, 18))), 150);
    return () => { live = false; clearTimeout(k); };
  }, [text]);
  const tiles = ps => html`<div class="pockets pack-pick">${ps.map(p => html`<button type="button" class="pocket" key=${p.id} onClick=${() => onPick(p)}>
    <${Sleeve} p=${p}/><div class="pocket-tag"><span>${cleanName(p.name)}</span></div></button>`)}</div>`;
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="packTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="packTitle">Add pack art</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      ${own === null ? html`<p class="hint">Finding the set's packs…</p>` : own.length ? tiles(own) : null}
      <div class="search" style="margin:16px 0 14px"><${Icon} name="search"/><input class="input" type="search" placeholder="Another set's pack" value=${text} onInput=${e => setText(e.target.value)} aria-label="Find a pack"/></div>
      ${found.length ? tiles(found) : text.trim() ? html`<p class="hint">No packs match “${text.trim()}”.</p>` : null}
    </div>`;
}

// ---------- arranging: tap a pocket, then tap the pocket it goes in ----------
export function ArrangeBar({picked, placing, onAddPack, onAddGap, onAddCopy, onAdjust, onRemove, onLeave, onCancel, onUndo, onDone}) {
  if (placing) return html`<div class="arrange-bar" role="status">
    <span>Tap the pocket where the ${placing.what} goes.</span>
    <span class="arrange-actions"><button type="button" onClick=${onCancel}>Cancel</button></span></div>`;
  if (picked) return html`<div class="arrange-bar" role="status">
    <span>Moving ${pocketName(picked)}. Tap the pocket it goes in.</span>
    <span class="arrange-actions">${picked.pack ? html`<button type="button" onClick=${onAdjust}>Adjust</button>` : null}
      ${picked.card ? html`<button type="button" onClick=${onAddCopy}>Add a copy</button>` : null}
      ${picked.pack || picked.gap || picked.copy ? html`<button type="button" onClick=${onRemove}>Remove</button>` : null}
      <button type="button" onClick=${onLeave}>Leave it here</button></span></div>`;
  return html`<div class="arrange-bar" role="status">
    <span>Hold a card and drag it, or tap it then tap where it goes.</span>
    <span class="arrange-actions"><button type="button" onClick=${onAddPack}>Pack art</button><button type="button" onClick=${onAddGap}>Empty spot</button>
      ${onUndo ? html`<button type="button" onClick=${onUndo}>Undo</button>` : null}<button type="button" class="arrange-done" onClick=${onDone}>Done</button></span></div>`;
}

// ---------- dragging a pocket where it goes: hold it a moment on a phone (a quick swipe still scrolls the binder), or
// just drag with a mouse. Done straight on the page, so nothing redraws until it's dropped. ----------
const HOLD = 300, SLOP = 8, EDGE = 90;
let dragging = false;
// (while arranging: a drag doesn't scroll the page, a swipe does)
export function holdScroll() {
  const stop = e => { if (dragging) e.preventDefault(); };
  document.addEventListener("touchmove", stop, {passive: false});
  return () => document.removeEventListener("touchmove", stop);
}
export function dragPocket(e, onDrop) {
  if (e.button > 0 || e.isPrimary === false || dragging) return;
  const el = e.currentTarget, from = el.dataset.key, mouse = e.pointerType === "mouse", id = e.pointerId;
  const x0 = e.clientX, y0 = e.clientY;
  let x = x0, y = y0, live = false, ghost = null, over = null, frame = 0, w = 0, h = 0;
  const timer = mouse ? 0 : setTimeout(begin, HOLD);
  function begin() {
    const sleeve = el.querySelector(".sleeve");
    if (!sleeve) return finish();
    live = dragging = true;
    const r = sleeve.getBoundingClientRect();
    w = r.width; h = r.height;
    ghost = sleeve.cloneNode(true);
    ghost.classList.add("drag-ghost");
    ghost.style.width = w + "px";
    ghost.style.height = h + "px";
    document.body.appendChild(ghost);
    el.classList.add("dragging");
    follow();
    frame = requestAnimationFrame(edges);
  }
  function follow() {
    ghost.style.transform = "translate(" + Math.round(x - w / 2) + "px," + Math.round(y - h * 0.6) + "px) rotate(-3deg)";
    const hit = document.elementFromPoint(x, y);
    const p = hit && hit.closest ? hit.closest(".binder .pocket[data-key]") : null;
    const next = p && p !== el ? p : null;
    if (next !== over) {
      if (over) over.classList.remove("drop-here");
      over = next;
      if (over) over.classList.add("drop-here");
    }
  }
  // (held near the top or bottom of the screen, the binder scrolls along)
  function edges() {
    const head = document.querySelector("header.top"), bar = document.querySelector(".arrange-bar");
    const top = head ? head.getBoundingClientRect().bottom : 0, bottom = bar ? bar.getBoundingClientRect().top : innerHeight;
    const v = y < top + EDGE ? -Math.min(22, (top + EDGE - y) / 3) : y > bottom - EDGE ? Math.min(22, (y - bottom + EDGE) / 3) : 0;
    if (v) { scrollBy(0, v); follow(); }
    frame = requestAnimationFrame(edges);
  }
  function move(ev) {
    if (ev.pointerId !== id) return;
    x = ev.clientX; y = ev.clientY;
    if (!live) {
      if (Math.abs(x - x0) + Math.abs(y - y0) > SLOP) { if (mouse) begin(); else finish(); }
      return;
    }
    follow();
  }
  function up(ev) {
    if (ev.pointerId !== id) return;
    const was = live, to = live && over ? over.dataset.key : null;
    finish();
    if (!was) return;
    // (the tap that ends a drag isn't also a tap on the pocket)
    const eat = c => { c.stopPropagation(); c.preventDefault(); };
    addEventListener("click", eat, true);
    setTimeout(() => removeEventListener("click", eat, true), 0);
    if (to != null && to !== from) onDrop(from, to);
  }
  function finish() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", finish);
    if (ghost) ghost.remove();
    el.classList.remove("dragging");
    if (over) over.classList.remove("drop-here");
    live = dragging = false;
  }
  addEventListener("pointermove", move, {passive: false});
  addEventListener("pointerup", up);
  addEventListener("pointercancel", finish);
}
