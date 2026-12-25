// Opening sealed product: a box you have (or a tin, or a few loose packs), opened for its cards. Say how many packs are
// in it, then put in what you pulled: pack by pack, or all together (and how many packs you opened). Each card goes into
// your collection as you put it in, and when you're done the packs you didn't open go back in as sealed packs, with
// their share of what you paid. It shows what you pulled is worth at today's prices against what you paid (or, with
// nothing written down, against what the box sold for when you opened it). Kept as a "break" (store.js), and synced.
import {pageTo} from "../scroll.js";
import {html, useState, useEffect, useRef, Icon, Sleeve, money, moneyBig, signed, plural, cleanName, shortRarity, toast, uid, round2, fmtDate} from "../ui.js";
import {db, useDb, put, remove, setSetting} from "../store.js";
import {useProducts, priceOf, editionsOf, setMarket, setCards, search, inSet, packInfo} from "../data.js";
import {back, go} from "../nav.js";
import {PlacePicker} from "./add.js";
import {CameraSheet} from "./camera.js";

// ---------- what's in it ----------
// what a sealed product is (pack, box, case, other: a tin, a tuck box...) and the single pack of its set, for the
// packs you don't open: {kind, pack}
async function whatsInside(p) {
  const m = await setMarket(p.set);
  const me = m.sealed.find(x => x.id === p.id);
  const kind = me ? me.sealedKind : /\bcase\b/i.test(p.name) ? "case" : /\bpack\b/i.test(p.name) ? "pack" : /box|display/i.test(p.name) ? "box" : "other";
  if (kind === "pack" || kind === "sleeved") return {kind, pack: p};
  const first = /1st/i.test(p.name), packs = m.sealed.filter(x => x.sealedKind === "pack");
  return {kind, pack: packs.find(x => /1st/i.test(x.name) === first) || packs[0] || null};
}
// the edition of the cards in it, from its name ("[1st Edition]")
const edOfName = name => /1st edition/i.test(name) ? "1st Edition" : /unlimited/i.test(name) ? "Unlimited" : /\blimited\b/i.test(name) ? "Limited" : "";
// a pulled card's edition: the opening's, if the card comes in it
const edFor = (b, p) => { const eds = editionsOf(p); return eds.includes(b.ed) ? b.ed : eds[0] || ""; };
const loose = kind => kind === "pack" || kind === "sleeved";
// (a product of decks: a Structure Deck, a Starter Deck, Legendary Decks; one with a promo pack: a Special Edition)
const DECKY = /\b(structure|starter|legendary|speed duel)\b.*\bdecks?\b|\bdecks?\b.*\b(structure|starter)\b|\bdeck\s*(box|set)?$|\bdecks\b/i;
const PROMO_NAME = /\b(special|super)\s+edition\b/i;

// ---------- an opening's parts: its decks ("d1", "d2"...), its packs (1, 2...), its promo pack ("promo") ----------
export const unitName = u => typeof u === "number" ? "Pack " + u : u === "promo" ? "Promo pack" : "Deck " + String(u).slice(1);
const unitSize = (b, u) => { const z = b.size || {}; return (typeof u === "number" ? z.pack : u === "promo" ? z.promo : z.deck) || null; };
// the next part after u, in order (the decks, then the packs, then the promo pack); null: it was the last
function nextUnit(b, u) {
  const d = b.decksIn || 0;
  if (typeof u === "string" && u[0] === "d") { const k = +u.slice(1); return k < d ? "d" + (k + 1) : b.packsIn > 0 ? 1 : b.promoIn ? "promo" : null; }
  if (typeof u === "number") return u < b.packsIn ? u + 1 : b.promoIn ? "promo" : null;
  return null;
}
// where to carry on: the first deck not full, else the newest pack, else the promo pack
function startUnit(b) {
  const filled = u => b.pulls.filter(x => x.pack === u).reduce((t, x) => t + x.qty, 0);
  for (let k = 1; k <= (b.decksIn || 0); k++) { const z = unitSize(b, "d" + k), f = filled("d" + k); if (z ? f < z : !f) return "d" + k; }
  if (b.packsIn > 0) return Math.max(1, b.opened);
  return b.promoIn ? "promo" : (b.decksIn ? "d1" : 1);
}
// what was in it, in words: "24 packs", "1 deck and a promo pack"
export function contentsOf(b, packs) {
  const n = packs == null ? b.packsIn : packs, parts = [];
  if (n || (!b.decksIn && !b.promoIn)) parts.push(plural(n, "pack"));
  if (b.decksIn) parts.push(plural(b.decksIn, "deck"));
  if (b.promoIn) parts.push("a promo pack");
  return parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0];
}

// ---------- what it came to ----------
// what was pulled, at today's prices: {value, cards}; and each pack's ({pack: value})
export function pulledValue(b, prods) {
  let value = 0, cards = 0;
  const packs = {};
  for (const x of b.pulls) {
    const p = prods.get(x.pid), pr = p && priceOf(p, x.ed), v = pr && pr.m != null ? pr.m * x.qty : 0;
    value += v; cards += x.qty;
    packs[x.pack] = (packs[x.pack] || 0) + v;
  }
  return {value: round2(value), cards, packs};
}
// what the packs opened cost: their share of what you paid
export const paidFor = b => b.paid == null ? null : round2(b.paid * Math.min(b.opened, b.packsIn) / b.packsIn);
// what it's set against: what you paid, else what it sold for when you opened it (the packs opened's share)
export function against(b) {
  const paid = paidFor(b);
  if (paid != null) return {v: paid, words: "paid"};
  return b.market != null ? {v: round2(b.market * Math.min(b.opened, b.packsIn) / b.packsIn), words: "its price"} : null;
}
const productsOf = b => [b.pid].concat(b.pulls.map(x => x.pid), b.pack ? [b.pack] : []);

// ---------- opening it: on a sealed product's page ----------
export function OpenSheet({p, copy, onClose}) {
  const store = useDb();
  const [inside, setInside] = useState(null);
  const before = store.breaks.filter(b => b.pid === p.id && !b.loose).sort((a, b) => String(b.started).localeCompare(String(a.started)))[0];
  const [count, setCount] = useState("");
  const [decks, setDecks] = useState(0);
  const [promo, setPromo] = useState(false);
  const [sizes, setSizes] = useState({pack: "", deck: "", promo: ""});
  const [known, setKnown] = useState({});       // (where each size came from: "yugipedia", "you", "set")
  const [paid, setPaid] = useState(copy.paid == null ? "" : String(copy.paid));
  const [ed, setEd] = useState(edOfName(p.name) || copy.ed || "1st Edition");
  const [place, setPlace] = useState((store.settings.lastAdd || {}).place || "");
  const [mode, setMode] = useState(store.settings.openMode === "all" ? "all" : "packs");
  useEffect(() => {
    let live = true;
    Promise.all([whatsInside(p), packInfo(p.set).catch(() => null)]).then(([x, info]) => {
      if (!live) return;
      setInside(x);
      info = info || {};
      const was = (store.settings.opened || {})[p.id] || {}, mine = (store.settings.packSizes || {})[p.setName] || {};
      const isDeck = !loose(x.kind) && DECKY.test(p.name) && !/booster|\bpacks?\b/i.test(p.name);
      // (a box: how many packs it had last time, else its set's, else the usual 24; loose packs: one, to start; a deck
      // product: its decks, and no packs; a Special Edition: a promo pack)
      const packs = loose(x.kind) ? 1 : before ? before.packsIn : (store.settings.packsIn || {})[p.id] ?? (isDeck ? 0 : x.kind === "box" ? info.box || 24 : "");
      setCount(String(packs));
      setDecks(loose(x.kind) ? 0 : before ? before.decksIn || 0 : was.decks ?? (isDeck ? info.decks || (/\bdecks\b/i.test(p.name) ? 3 : 1) : 0));
      setPromo(loose(x.kind) ? false : before ? !!before.promoIn : was.promo ?? PROMO_NAME.test(p.name));
      const from = (k, mineV, infoV, setV) => mineV ? [String(mineV), "you"] : infoV ? [String(infoV), "yugipedia"] : setV ? [String(setV), "set"] : ["", ""];
      const pk = from("pack", mine.pack, info.pack), dk = from("deck", mine.deck, info.deck, info.cards), pr = from("promo", mine.promo);
      setSizes({pack: pk[0], deck: dk[0], promo: pr[0]});
      setKnown({pack: pk[1], deck: dk[1], promo: pr[1]});
    });
    return () => { live = false; };
  }, [p.id]);
  const isLoose = inside && loose(inside.kind);
  const n = Math.max(0, Math.floor(+count || 0)), units = n + decks + (promo ? 1 : 0);
  const ok = inside && inside.kind !== "case" && units >= 1 && (!isLoose || (n >= 1 && n <= copy.qty));
  const size = k => { const v = Math.floor(+sizes[k] || 0); return v >= 1 && v <= 99 ? v : null; };
  const open = () => {
    if (!ok) return;
    const bought = isLoose ? n : 1, each = paid === "" ? null : round2(Math.max(0, +paid)), pr = priceOf(p, copy.ed);
    const sz = {pack: n ? size("pack") : null, deck: decks ? size("deck") : null, promo: promo ? size("promo") : null};
    const b = {id: uid(), pid: p.id, name: cleanName(p.name), loose: !!isLoose, packsIn: n, decksIn: decks, promoIn: promo ? 1 : 0, size: sz,
      opened: mode === "all" ? n : n ? 1 : 0, paid: each == null ? null : round2(each * bought),
      mode, ed: ed || "", place: place.trim(), pack: inside.pack ? inside.pack.id : null, market: pr && pr.m != null ? round2(pr.m * bought) : null,
      from: Object.assign({}, copy, {qty: bought}), started: new Date().toISOString(), done: null, pulls: []};
    put("breaks", b);
    if (copy.qty > bought) put("items", Object.assign({}, copy, {qty: copy.qty - bought})); else remove("items", copy.id);
    setSetting("openMode", mode);
    if (!isLoose) {
      setSetting("packsIn", Object.assign({}, store.settings.packsIn || {}, {[p.id]: n}));
      setSetting("opened", Object.assign({}, store.settings.opened || {}, {[p.id]: {decks, promo}}));
    }
    // (the sizes you put in, for this set next time, on all your devices; the ones you left as they came: not kept)
    const keep = Object.assign({}, (store.settings.packSizes || {})[p.setName] || {});
    let changed = false;
    for (const k of ["pack", "deck", "promo"]) if (sz[k] && (known[k] === "you" || known[k] === "" || String(sz[k]) !== String(initial.current[k]))) { keep[k] = sz[k]; changed = true; }
    if (changed && p.setName) setSetting("packSizes", Object.assign({}, store.settings.packSizes || {}, {[p.setName]: keep}));
    setSetting("lastAdd", Object.assign({}, store.settings.lastAdd || {}, {place: place.trim()}));
    onClose();
    go("open/" + b.id);
  };
  // (the sizes as they came, to tell the ones you changed)
  const initial = useRef({});
  useEffect(() => { if (inside && !initial.current.set) initial.current = Object.assign({set: true}, sizes); }, [inside, sizes]);
  const sizeField = (k, label) => html`<label class="field open-size"><span>${label}</span>
    <input class="input" type="number" min="1" max="99" step="1" inputmode="numeric" placeholder="?" value=${sizes[k]} aria-label=${label}
      onInput=${e => setSizes(Object.assign({}, sizes, {[k]: e.target.value}))}/></label>`;
  const whence = Object.entries(known).filter(([k, v]) => v && sizes[k] !== "" && ((k === "pack" && n) || (k === "deck" && decks) || (k === "promo" && promo)));
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet open-sheet" role="dialog" aria-modal="true" aria-labelledby="openTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="openTitle">Open ${isLoose ? "packs" : "it"}</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <p class="hint" style="margin-top:0">${cleanName(p.name)}</p>
      ${!inside ? html`<p class="hint">One moment…</p>`
      : inside.kind === "case" ? html`<p class="hint">A case holds boxes, not packs. Add its boxes to your collection, then open them one at a time.</p>`
      : html`
        ${isLoose ? html`<div class="field"><span>How many packs are you opening?</span><div class="stepper">
            <button type="button" aria-label="One fewer" onClick=${() => setCount(String(Math.max(1, n - 1)))}>−</button><output aria-live="polite">${n}</output>
            <button type="button" aria-label="One more" disabled=${n >= copy.qty} onClick=${() => setCount(String(Math.min(copy.qty, n + 1)))}>+</button></div>
            <span class="hint">You have ${copy.qty}.</span></div>`
          : html`<div class="field"><span>What's in it</span><div class="open-inside">
            <label class="open-count"><span>Packs</span><input class="input" type="number" min="0" max="500" step="1" inputmode="numeric" value=${count}
              onInput=${e => setCount(e.target.value)} aria-label="Packs in it"/></label>
            <div class="open-count"><span>Decks</span><div class="stepper stepper-s">
              <button type="button" aria-label="One fewer deck" disabled=${decks <= 0} onClick=${() => setDecks(Math.max(0, decks - 1))}>−</button><output aria-live="polite">${decks}</output>
              <button type="button" aria-label="One more deck" disabled=${decks >= 6} onClick=${() => setDecks(Math.min(6, decks + 1))}>+</button></div></div>
            <div class="open-count"><span>Promo pack</span><div class="seg" role="group" aria-label="Promo pack">
              <button type="button" class="chip" aria-pressed=${!promo} onClick=${() => setPromo(false)}>No</button>
              <button type="button" class="chip" aria-pressed=${promo} onClick=${() => setPromo(true)}>Yes</button></div></div></div></div>`}
        <div class="field"><span>Putting in what you pulled</span><div class="seg" role="group" aria-label="Putting in what you pulled">
          <button type="button" class="chip" aria-pressed=${mode === "packs"} onClick=${() => setMode("packs")}>One at a time</button>
          <button type="button" class="chip" aria-pressed=${mode === "all"} onClick=${() => setMode("all")}>All together</button></div>
          <span class="hint">${mode === "all" ? "Every card in one list, and how many packs you opened." : "Each pack and deck on its own, so you see what every one was worth. It moves on to the next by itself once one's full."}</span></div>
        ${mode === "packs" && units ? html`<div class="open-sizes">
            ${n ? sizeField("pack", "Cards in a pack") : null}${decks ? sizeField("deck", "Cards in a deck") : null}${promo ? sizeField("promo", "Cards in the promo pack") : null}</div>
          <p class="hint open-whence">${whence.length ? whence.map(([k, v]) => (k === "pack" ? "Pack" : k === "deck" ? "Deck" : "Promo pack") + ": " + (v === "you" ? "as you set it last time" : v === "yugipedia" ? "from Yugipedia" : "counted from the set's cards")).join(" · ") + ". " : ""}Leave one empty and use Next yourself.</p>` : null}
        <label class="field"><span>${isLoose ? "What you paid a pack" : "What you paid for it"} (optional)</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$"
          value=${paid} onInput=${e => setPaid(e.target.value)} style="max-width:12rem"/></label>
        <div class="field"><span>Edition of the cards</span><div class="seg">${["1st Edition", "Unlimited"].concat(ed && !["1st Edition", "Unlimited"].includes(ed) ? [ed] : []).map(e => html`<button type="button" class="chip" aria-pressed=${ed === e} onClick=${() => setEd(e)}>${e}</button>`)}</div></div>
        <${PlacePicker} value=${place} onChange=${setPlace} label="Where the cards you pull go (optional)" placeholder="Like BLMM binder"/>
        <button class="btn btn-ink btn-block" type="button" disabled=${!ok} onClick=${open}>Open ${isLoose ? "packs" : "it"}</button>
        <p class="hint">${isLoose ? "The packs come out of your collection; any you don't open go back in when you're done." : "It comes out of your collection; packs you don't open go back in as sealed packs when you're done."}</p>`}
    </div>`;
}

// ---------- finding the card you pulled: the set's cards, by name, number ("45" for BLMM-EN045) or rarity ----------
const bare = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export function findIn(list, text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hit = p => words.every(w => {
    if (/^\d+$/.test(w)) { const m = /(\d+)\D*$/.exec(p.number || ""); return !!m && +m[1] === +w; }
    return cleanName(p.name).toLowerCase().includes(w) || bare(p.number).includes(bare(w)) || String(p.rarity || "").toLowerCase().includes(w);
  });
  return list.filter(hit).sort(inSet);
}

// ---------- one more (or fewer) of a pulled card: in the opening, and in your collection (the copy it went into, or a
// near mint one of yours just like it, where the pulls go) ----------
function changePull(id, key, delta) {
  const b = db.breaks.find(x => x.id === id);
  if (!b) return null;
  const pulls = b.pulls.slice(), i = pulls.findIndex(x => x.pid === key.pid && x.ed === key.ed && x.pack === key.pack);
  const pull = i >= 0 ? pulls[i] : {id: uid(), pid: key.pid, ed: key.ed, pack: key.pack, qty: 0, item: null};
  const qty = pull.qty + delta;
  if (qty < 0) return null;
  let item = pull.item ? db.items.find(x => x.id === pull.item) : null;
  if (!item && delta > 0) item = db.items.find(x => x.pid === key.pid && x.ed === key.ed && x.cond === "NM" && (x.place || "") === (b.place || "") && !x.stock &&
    x.paid == null && !x.print && !x.grade && !x.grading) || null;
  const undos = [];
  if (item) {
    const n = item.qty + delta;
    undos.push(n > 0 ? put("items", Object.assign({}, item, {qty: n})) : remove("items", item.id));
  } else if (delta > 0) {
    item = {id: uid(), pid: key.pid, ed: key.ed, cond: "NM", qty: delta, paid: null, place: b.place || "", stock: false, note: "", added: new Date().toISOString()};
    undos.push(put("items", item));
  }
  const next = Object.assign({}, pull, {qty, item: item ? item.id : pull.item});
  if (i >= 0) { if (qty > 0) pulls[i] = next; else pulls.splice(i, 1); } else if (qty > 0) pulls.push(next);
  undos.push(put("breaks", Object.assign({}, b, {pulls})));
  return () => undos.reverse().forEach(u => u());
}

// ---------- the opening: putting in what you pulled ----------
export function OpeningScreen({id}) {
  const store = useDb();
  const b = store.breaks.find(x => x.id === id);
  const prods = useProducts(b ? productsOf(b) : []);
  const box = b ? prods.get(b.pid) : null;
  const [at, setAt] = useState(null);           // (pack by pack: the pack being filled; the newest one unless chosen)
  const [text, setText] = useState("");
  const [everywhere, setEverywhere] = useState(false);
  const [missed, setMissed] = useState(false);  // (done: putting in a card you missed)
  const [setList, setSetList] = useState(null);
  const [found, setFound] = useState([]);
  const [cam, setCam] = useState(false);
  const input = useRef(null);
  useEffect(() => { if (b && b.mode === "packs" && at == null && startUnit(b) === "promo") setEverywhere(true); }, [b && b.id]);
  useEffect(() => {
    if (!box) return;
    let live = true;
    setCards(box.set).then(l => live && setSetList(l.filter(x => x.kind !== "sealed")));
    return () => { live = false; };
  }, [box && box.set]);
  useEffect(() => {
    const t = text.trim();
    if (!t) { setFound([]); return; }
    if (!everywhere) { setFound(setList ? findIn(setList, t).slice(0, 40) : []); return; }
    let live = true;
    const k = setTimeout(() => search(t, {limit: 40, cards: true}).then(r => live && setFound(r.items)), 150);
    return () => { live = false; clearTimeout(k); };
  }, [text, everywhere, setList]);
  const head = html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back(b ? "card/" + b.pid : "insights/openings")} aria-label="Back"><${Icon} name="back"/></button>
    <h1>${b && b.done ? "Opened" : "Opening"}</h1></header>`;
  if (!b) return html`${head}<p class="hint">This opening was removed.</p>`;
  const byPack = b.mode === "packs";
  // (one at a time: the part being filled, chosen, or where to carry on)
  let cur = 0;
  if (byPack) {
    const want = at != null ? at : startUnit(b);
    cur = typeof want === "number" ? (b.packsIn ? Math.max(1, Math.min(want, b.opened)) : startUnit(b)) : want;
  }
  const sum = pulledValue(b, prods), vs = against(b), diff = vs ? round2(sum.value - vs.v) : null;
  // (while opening, the newest first: the card just put in is at the top; once done, the dearest first)
  const mine = b.pulls.filter(x => !byPack || x.pack === cur);
  const shown = b.done ? mine.sort((x, y) => (valueOf(y, prods) - valueOf(x, prods)) || x.pid - y.pid) : mine.reverse();
  const save = changes => put("breaks", Object.assign({}, db.breaks.find(x => x.id === b.id), changes));
  // (to another part: a pack not reached yet counts as opened; the promo pack's cards come from any set)
  const goTo = u => { if (typeof u === "number" && u > b.opened) save({opened: u}); setAt(u); setEverywhere(u === "promo"); };
  const add = (p, quiet) => {
    const undo = changePull(b.id, {pid: p.id, ed: edFor(b, p), pack: cur}, 1);
    // (a part full, by its size: on to the next by itself)
    let moved = "";
    const z = byPack ? unitSize(b, cur) : null;
    if (z) {
      const now = (db.breaks.find(x => x.id === b.id) || b).pulls.filter(x => x.pack === cur).reduce((t, x) => t + x.qty, 0);
      if (now >= z) {
        const nx = nextUnit(b, cur);
        if (nx != null) { goTo(nx); moved = ". " + unitName(cur) + " is done: on to " + unitName(nx).toLowerCase(); }
        else moved = ". That was the last one";
      }
    }
    if (quiet) return;                                  // (from the camera: it says so itself, and stays open)
    toast("Added " + cleanName(p.name) + (byPack ? " to " + unitName(cur).toLowerCase() : "") + moved, undo);
    setText("");
    if (input.current) input.current.focus();
  };
  const step = (x, d) => changePull(b.id, {pid: x.pid, ed: x.ed, pack: x.pack}, d);
  const nx = byPack ? nextUnit(b, cur) : null;
  const nextOne = () => { if (nx != null) goTo(nx); };
  const curEmpty = byPack && !b.pulls.some(x => x.pack === cur);
  // done: the packs not opened go back in, as sealed packs, with their share of what you paid
  const finish = () => {
    const left = Math.max(0, b.packsIn - b.opened), undos = [];
    let leftOver = left ? {pid: b.pack, qty: left, item: null} : null;
    const packP = b.pack ? prods.get(b.pack) : null;
    if (left && b.pack) {
      const f = b.from || {}, each = b.paid != null ? round2(b.paid / b.packsIn) : null;
      const eds = packP ? editionsOf(packP) : [], ed = b.loose ? f.ed || "" : eds.includes(b.ed) ? b.ed : eds[0] || f.ed || "";
      const same = db.items.find(x => x.pid === b.pack && (x.ed || "") === ed && x.cond === (f.cond || "NM") && (x.place || "") === (f.place || "") && !!x.stock === !!f.stock && x.paid === each);
      const rec = same ? Object.assign({}, same, {qty: same.qty + left})
        : {id: uid(), pid: b.pack, ed, cond: f.cond || "NM", qty: left, paid: each, place: f.place || "", stock: !!f.stock, note: "", added: new Date().toISOString()};
      undos.push(put("items", rec));
      leftOver.item = rec.id;
    }
    undos.push(put("breaks", Object.assign({}, b, {done: new Date().toISOString(), left: leftOver, value: sum.value})));
    toast("Done" + (left ? ": " + plural(left, "unopened pack") + (b.pack ? " back in your collection" : "") : ""), () => undos.reverse().forEach(u => u()));
    pageTo(0);
  };
  // (opened by mistake: back in your collection, as it was)
  const putBack = () => {
    const f = b.from, there = db.items.find(x => x.id === f.id);
    const u1 = there ? put("items", Object.assign({}, there, {qty: there.qty + f.qty})) : put("items", f);
    const u2 = remove("breaks", b.id);
    toast("Put back unopened", () => { u2(); u1(); });
    go("card/" + b.pid);
  };
  const forget = () => { toast("Opening removed. The cards stay in your collection.", remove("breaks", b.id)); go("insights/openings"); };
  const top = b.done ? b.pulls.slice().sort((x, y) => valueOf(y, prods) - valueOf(x, prods)).slice(0, 5) : [];
  const best = byPack && b.opened > 1 ? Object.entries(sum.packs).filter(([k]) => /^\d+$/.test(k)).sort((x, y) => y[1] - x[1])[0] : null;
  const filled = byPack ? b.pulls.filter(x => x.pack === cur).reduce((t, x) => t + x.qty, 0) : 0, size = byPack ? unitSize(b, cur) : null;
  const chip = (u, label) => html`<button type="button" class=${"pack-chip" + (typeof u === "number" ? "" : " unit-chip")} key=${u} aria-pressed=${u === cur}
    aria-label=${unitName(u)} onClick=${() => goTo(u)}><b>${label}</b><small class="num">${sum.packs[u] ? money(sum.packs[u]) : "–"}</small></button>`;
  return html`${head}
    <a class="open-what" href=${"#/card/" + b.pid}>${box ? html`<${Sleeve} p=${box}/>` : html`<span></span>`}
      <span><b>${b.name}</b><span class="hint">${b.loose ? plural(b.packsIn, "pack") : contentsOf(b) + " in it"} · opened ${fmtDate(b.started)}${b.done && b.done.slice(0, 10) !== b.started.slice(0, 10) ? ", done " + fmtDate(b.done) : ""}</span></span></a>
    <section class="worth open-worth" aria-label="What you pulled is worth">
      <div class="worth-value">${moneyBig(sum.value)}</div>
      <div class="worth-sub">${plural(sum.cards, "card")} pulled from ${contentsOf(b, Math.min(b.opened, b.packsIn))}, at today's prices</div>
      ${vs ? html`<div class="worth-sub">${money(vs.v)} ${vs.words === "paid" ? "paid" + (b.opened < b.packsIn ? " for those packs" : "") : "is what it sold for then"} ·
        <b class=${diff > 0 ? "gain" : diff < 0 ? "loss" : ""}>${signed(diff) || "even"}</b>${vs.v > 0 ? html` <span class="num">(${Math.round(100 * sum.value / vs.v)}%)</span>` : null}</div>`
        : html`<div class="worth-sub">Write down what you paid for the next one to see how it came out.</div>`}
      ${b.paid != null && b.packsIn > 1 && !b.decksIn && !b.promoIn ? html`<div class="worth-sub">${money(b.paid / b.packsIn)} a pack${best ? html` · best pack ${best[0]}: <b>${money(best[1])}</b>` : null}</div>`
        : best ? html`<div class="worth-sub">Best pack ${best[0]}: <b>${money(best[1])}</b></div>` : null}
    </section>
    ${top.length && top.some(x => valueOf(x, prods) > 0) ? html`<div class="section-h"><h2>Best pulls</h2></div>
      <div class="cards best-pulls">${top.filter(x => prods.get(x.pid)).map(x => { const p = prods.get(x.pid); return html`<a class="tile" key=${x.id} href=${"#/card/" + p.id}>
        <${Sleeve} p=${p} qty=${x.qty}/><div class="tile-meta"><div class="tile-name">${cleanName(p.name)}</div><div class="tile-sub">${p.number} · ${shortRarity(p.rarity)}</div>
        <div class="tile-price">${money(valueOf(x, prods))}</div></div></a>`; })}</div>` : null}
    ${byPack ? html`<div class="pack-chips" role="group" aria-label="Packs and decks">
        ${Array.from({length: b.decksIn || 0}, (_, i) => chip("d" + (i + 1), (b.decksIn > 1 ? "Deck " + (i + 1) : "Deck")))}
        ${b.packsIn ? Array.from({length: b.opened}, (_, i) => chip(i + 1, i + 1)) : null}
        ${b.promoIn ? chip("promo", "Promo") : null}</div>
      <div class="pack-now"><h2>${unitName(cur)}<span class="hint">${typeof cur === "number" ? " of " + (b.done ? b.opened + " opened" : b.packsIn) : cur !== "promo" && b.decksIn > 1 ? " of " + b.decksIn : ""}${size ? " · " + filled + " of " + size + " cards" : ""}</span></h2>
        ${!b.done ? html`<span class="pack-now-btns">${typeof cur === "number" && curEmpty && cur === b.opened && b.opened > 1 ? html`<button class="btn btn-quiet" type="button" onClick=${() => { save({opened: b.opened - 1}); setAt(b.opened - 1); }}>Didn't open it</button>` : null}
          <button class="btn" type="button" disabled=${nx == null} onClick=${nextOne}>${nx == null || typeof nx === "number" ? "Next pack" : nx === "promo" ? "Promo pack" : "Next deck"}<${Icon} name="chevron"/></button></span>` : null}</div>`
    : !b.done ? html`<div class="field"><span>Packs you opened</span><div class="stepper">
        <button type="button" aria-label="One fewer pack" onClick=${() => save({opened: Math.max(1, b.opened - 1)})}>−</button><output aria-live="polite">${b.opened}</output>
        <button type="button" aria-label="One more pack" disabled=${b.opened >= b.packsIn} onClick=${() => save({opened: Math.min(b.packsIn, b.opened + 1)})}>+</button></div>
        <span class="hint">of ${b.packsIn}${b.packsIn - b.opened ? "; the other " + plural(b.packsIn - b.opened, "pack") + " go back in your collection when you're done" : ""}</span></div>` : null}
    ${b.done && !missed ? html`<p class="hint" style="margin:14px 0 0"><button class="link" type="button" onClick=${() => setMissed(true)}>Put in a card you missed</button></p>` : html`
    <div class="search search-with-cam" style="margin:14px 0 10px"><${Icon} name="search"/><input class="input" type="search" ref=${input} enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false"
      autofocus=${missed} placeholder=${everywhere ? "Any card: name or code" : "Card name or number, like 45"} aria-label="Find a card you pulled" value=${text} onInput=${e => setText(e.target.value)}/>
      <button class="icon-btn search-cam" type="button" aria-label="Read a pulled card's code with the camera" onClick=${() => setCam(true)}><${Icon} name="camera"/></button></div>
    <p class="hint" style="margin:0 0 10px">${everywhere ? html`Searching every set. <button class="link" type="button" onClick=${() => setEverywhere(false)}>Just ${box ? box.setName : "this set"}</button>`
      : html`Searching ${box ? box.setName : "this set"}. <button class="link" type="button" onClick=${() => setEverywhere(true)}>Search every set</button>`}</p>`}
    ${found.length ? html`<div class="rows pull-found">${found.map(p => html`<button type="button" class="row" key=${p.id} onClick=${() => add(p)} aria-label=${"Add " + cleanName(p.name) + " " + (p.number || "") + " " + (p.rarity || "")}>
        <span class="pull-pic"><${Sleeve} p=${p}/></span><span><div class="row-title">${cleanName(p.name)}</div><div class="row-sub">${p.number} · ${shortRarity(p.rarity)}</div></span>
        <span class="row-end num">${money((priceOf(p, edFor(b, p)) || {}).m)}<${Icon} name="plus"/></span></button>`)}</div>`
      : text.trim() ? html`<p class="hint">${!everywhere && !setList ? "Loading the set's cards…" : "Nothing matches “" + text.trim() + "”."}</p>` : null}
    <div class="section-h"><h2>${byPack ? "In " + unitName(cur).toLowerCase() : "What you pulled"}</h2><span class="hint">${plural(shown.reduce((t, x) => t + x.qty, 0), "card")} · ${money(shown.reduce((t, x) => t + valueOf(x, prods), 0))}</span></div>
    ${shown.length ? html`<div class="rows">${shown.map(x => { const p = prods.get(x.pid); return html`<div class="row pull-row" key=${x.id}>
        <a class="pull-pic" href=${p ? "#/card/" + p.id : null}>${p ? html`<${Sleeve} p=${p}/>` : null}</a>
        <span><div class="row-title">${p ? cleanName(p.name) : "…"}</div><div class="row-sub">${p ? p.number + " · " + shortRarity(p.rarity) + " · " : ""}<span class="num">${money(valueOf(x, prods))}</span></div></span>
        <div class="stepper stepper-s"><button type="button" aria-label=${"One fewer " + (p ? cleanName(p.name) : "")} onClick=${() => step(x, -1)}>−</button><output>${x.qty}</output>
          <button type="button" aria-label=${"One more " + (p ? cleanName(p.name) : "")} onClick=${() => step(x, 1)}>+</button></div></div>`; })}</div>`
      : html`<p class="hint">${byPack ? "Find each card from this " + (typeof cur === "number" ? "pack" : cur === "promo" ? "promo pack" : "deck") + " above, and tap it." + (size ? " After " + plural(size, "card") + " it moves on by itself." : "") : "Find each card you pulled above, and tap it. Two of the same: tap it again, or use +."}</p>`}
    ${!b.done ? html`<p class="hint">Each card goes into your collection${b.place ? " (" + b.place + ")" : ""} as you put it in.</p>` : null}
    <div class="btn-row" style="margin-top:22px">
      ${!b.done ? html`<button class="btn btn-ink" type="button" onClick=${finish}>Done opening</button>` : null}
      ${!b.done && !b.pulls.length ? html`<button class="btn btn-quiet" type="button" onClick=${putBack}>Put it back unopened</button>` : null}
      ${b.done ? html`<button class="btn btn-quiet" type="button" onClick=${forget}><${Icon} name="trash"/>Remove this opening</button>` : null}
    </div>
    ${b.done && b.left && b.left.qty ? html`<p class="hint">${plural(b.left.qty, "pack")} left unopened${b.left.item ? ", back in your collection" : " (Card Vault has no single pack of this set to put back)"}.</p>` : null}
    ${cam ? html`<${CameraSheet} title=${byPack ? unitName(cur) + ": what you pulled" : "What you pulled"} keepOpen onPick=${p => add(p, true)} onClose=${() => setCam(false)}/>` : null}`;
}
const valueOf = (x, prods) => { const p = prods.get(x.pid), pr = p && priceOf(p, x.ed); return pr && pr.m != null ? round2(pr.m * x.qty) : 0; };

// ---------- every opening: in Insights ----------
export function OpeningsView() {
  const store = useDb();
  const list = store.breaks.slice().sort((a, b) => String(b.started).localeCompare(String(a.started)));
  const prods = useProducts([...new Set(list.flatMap(productsOf))]);
  if (!list.length) return html`<div class="empty" style="padding-top:12px"><h2>No openings yet</h2>
    <p>Bought a box to open? Find it in your collection, tap it, then <b>Open it</b>. Put in what you pull (pack by pack, or all together) and see what it was worth against what you paid.</p></div>`;
  const sums = list.map(b => ({b, s: pulledValue(b, prods), vs: against(b)}));
  const paidOnes = sums.filter(x => x.b.paid != null), paid = round2(paidOnes.reduce((t, x) => t + paidFor(x.b), 0)), got = round2(paidOnes.reduce((t, x) => t + x.s.value, 0));
  return html`${paidOnes.length ? html`<section class="worth" aria-label="All your openings">
      <div class="worth-value">${moneyBig(got)}</div>
      <div class="worth-sub">pulled from ${plural(paidOnes.length, "opening")} you paid ${money(paid)} for · <b class=${got > paid ? "gain" : got < paid ? "loss" : ""}>${signed(round2(got - paid)) || "even"}</b></div></section>` : null}
    <div class="rows">${sums.map(({b, s, vs}) => { const d = vs ? round2(s.value - vs.v) : null; return html`<a class="row" key=${b.id} href=${"#/open/" + b.id}>
      <span class="code">${counted(b)}</span>
      <span><div class="row-title">${b.name}</div><div class="row-sub">${fmtDate(b.started)} · ${b.done ? plural(s.cards, "card") : "Still opening"}</div></span>
      <span class="row-end"><div class="num">${money(s.value)}</div>${d != null ? html`<div class=${"num " + (d > 0 ? "gain" : d < 0 ? "loss" : "")} style="font-size:.85rem">${signed(d) || "even"}</div>` : null}</span></a>`; })}</div>`;
}

// (in a list of openings: packs opened of how many; or, a product of decks, its decks)
const counted = b => b.packsIn ? html`${Math.min(b.opened, b.packsIn)}<small>/${b.packsIn}</small>` : html`${b.decksIn || 0}<small>${b.decksIn === 1 ? " deck" : " decks"}</small>`;

// ---------- on a sealed product's page: opening it (a copy you have), and its openings ----------
export function OpenButton({p, copy}) {
  const [open, setOpen] = useState(false);
  if (!copy || !(copy.qty > 0)) return null;
  return html`<button class="btn btn-ink" type="button" onClick=${() => setOpen(true)}><${Icon} name="open"/>Open it</button>
    ${open ? html`<${OpenSheet} p=${p} copy=${copy} onClose=${() => setOpen(false)}/>` : null}`;
}
export function OpeningsOf({p}) {
  const store = useDb();
  const mine = store.breaks.filter(b => b.pid === p.id).sort((a, b) => String(b.started).localeCompare(String(a.started)));
  const prods = useProducts([...new Set(mine.flatMap(productsOf))]);
  if (!mine.length) return null;
  return html`<div class="section-h"><h2>Your openings</h2><span class="hint">${plural(mine.length, "time")}</span></div>
    <div class="rows">${mine.map(b => { const s = pulledValue(b, prods); return html`<a class="row" key=${b.id} href=${"#/open/" + b.id}>
      <span class="code">${counted(b)}</span>
      <span><div class="row-title">${fmtDate(b.started)}</div><div class="row-sub">${b.done ? plural(s.cards, "card") + " pulled" : "Still opening: tap to carry on"}</div></span>
      <span class="row-end num">${money(s.value)}</span></a>`; })}</div>`;
}

// ---------- open or sell sealed: what your finished openings of a set have pulled, a pack (at today's prices) ----------
// {packs, value, perPack, openings} from these openings; null: none
export function setPulls(breaks, prods) {
  let packs = 0, value = 0;
  for (const b of breaks) {
    const v = pulledValue(b, prods);
    if (b.decksIn || b.promoIn) {
      if (b.mode !== "packs") continue;                 // (all together: the packs' cards can't be told from the rest)
      packs += Math.min(b.opened, b.packsIn); value += Object.entries(v.packs).filter(([k]) => /^\d+$/.test(k)).reduce((t, [, x]) => t + x, 0);
    } else { packs += Math.min(b.opened, b.packsIn); value += v.value; }
  }
  return packs ? {packs, value: round2(value), perPack: value / packs, openings: breaks.length} : null;
}
// your finished openings of a set (its index): {s: setPulls, ...} or null, with the products they need
function useSetPulls(set) {
  const store = useDb();
  const done = store.breaks.filter(b => b.done);
  const prods = useProducts([...new Set(done.flatMap(productsOf))]);
  const mine = done.filter(b => { const x = prods.get(b.pid); return x && x.set === set; });
  return mine.length ? {s: setPulls(mine, prods), mine} : null;
}
// on a sealed product's page: opening it, going by what this set has pulled for you, against selling it sealed
export function OpenOrSell({p}) {
  const store = useDb();
  const got = useSetPulls(p.set);
  const [inside, setInside] = useState(null);
  useEffect(() => { let live = true; whatsInside(p).then(x => live && setInside(x)); return () => { live = false; }; }, [p.id]);
  if (!got || !got.s || !inside) return null;
  const {s, mine} = got, pr = priceOf(p), sealed = pr && pr.m != null ? pr.m : null;
  const last = mine.filter(b => b.pid === p.id && !b.loose).sort((a, b) => String(b.started).localeCompare(String(a.started)))[0];
  const packs = loose(inside.kind) ? 1 : inside.kind === "case" ? null : (last && last.packsIn) || (store.settings.packsIn || {})[p.id] || (inside.kind === "box" ? 24 : null);
  const opened = packs ? round2(s.perPack * packs) : null, diff = opened != null && sealed != null ? round2(opened - sealed) : null;
  return html`<div class="section-h"><h2>Open or sell?</h2></div>
    <p class="open-sell">Opened, a pack of this set has pulled <b>${money(s.perPack)}</b> for you, at today's prices: ${plural(s.packs, "pack")} from ${plural(s.openings, "opening")}.</p>
    ${opened != null && sealed != null ? html`<div class="facts open-sell-facts">
        <div class="fact"><b>${money(opened)}</b><span>Opened${packs > 1 ? ", " + packs + " packs" : ""}</span></div>
        <div class="fact"><b>${money(sealed)}</b><span>Sealed</span></div></div>
      <p class="open-sell"><b class=${diff > 0 ? "gain" : ""}>${diff > 0 ? "Opening it has come out " + money(diff) + " ahead" : diff < 0 ? "Selling it sealed comes out " + money(-diff) + " ahead" : "About even either way"}</b>.</p>` : null}
    <p class="hint">Prices only: fees, and the work of selling singles, aren't counted. The more packs you put in, the better the guess.</p>`;
}
// on a set's market page: what a pack has pulled for you, against the pack's price
export function SetPullsNote({set, pack}) {
  const got = useSetPulls(set);
  if (!got || !got.s) return null;
  const pr = pack ? priceOf(pack) : null;
  return html`<p class="hint set-pulls">Your openings: <b>${money(got.s.perPack)}</b> a pack pulled (${plural(got.s.packs, "pack")}, at today's prices)${pr && pr.m != null ? ", against " + money(pr.m) + " for a pack" : ""}.</p>`;
}
