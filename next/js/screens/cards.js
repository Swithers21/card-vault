// Cards: your collection. What it's worth now and this week, your best card in its slab, then every card: in order of
// value, set, name, when you added it, how many you have, where it's kept, or rarity (the rarest first), under headings
// (price bands, sets, letters, months, how many, places, rarities) that fold away. Tap the order you're in again to
// turn it round.
import {html, useState, useMemo, useEffect, Icon, Sleeve, Spark, CardGrid, money, moneyBig, signed, plural, cleanName, shortRarity, today} from "../ui.js";
import {useDb, noteWorth, setSetting} from "../store.js";
import {useProducts, priceOf, copyValue, condFactor, useDataInfo, bySet, setOf, setDateOf, inSet, rarityRank} from "../data.js";
import {go} from "../nav.js";
import {useSync, signIn} from "../sync.js";

// [key, chip, the order in words, turned round]
export const SORTS = [
  ["value", "Value", "Highest value first", "Lowest value first"],
  ["set", "Set", "Newest set first", "Oldest set first"],
  ["name", "Name", "A to Z", "Z to A"],
  ["new", "Newest added", "Newest added first", "Oldest added first"],
  ["qty", "Quantity", "Most copies first", "Fewest copies first"],
  ["place", "Location", "Places A to Z", "Places Z to A"],
  ["rarity", "Rarity", "Rarest first", "Most common first"]
];
const NO_PLACE = "No place set";
const byName = (a, b) => cleanName(a.p?.name).localeCompare(cleanName(b.p?.name));
const byValue = (a, b) => (b.value ?? -1) - (a.value ?? -1);
// (in a place: newest set first, then each set's order)
const bySetOrder = (a, b) => setDateOf(b.p).localeCompare(setDateOf(a.p)) || setOf(a.p).localeCompare(setOf(b.p)) || inSet(a.p, b.p);
// headings for the orders that have none of their own: price bands, first letters, months added, how many copies
const BANDS = [[100, "$100 and up"], [50, "$50 to $100"], [20, "$20 to $50"], [5, "$5 to $20"], [1, "$1 to $5"], [0, "Under $1"]];
const bandOf = v => v == null ? "No price yet" : BANDS.find(b => v >= b[0])[1];
const letterOf = o => { const c = cleanName(o.p?.name).trim().charAt(0).toUpperCase(); return /[A-Z]/.test(c) ? c : "#"; };
const monthOf = o => { const d = new Date(String(o.item.added || "")); return isNaN(d) ? "Earlier" : d.toLocaleDateString("en-US", {month: "long", year: "numeric", timeZone: "UTC"}); };
const countOf = o => o.item.qty >= 4 ? "4 or more copies" : o.item.qty === 1 ? "1 copy" : o.item.qty + " copies";
// your cards in an order, under headings: {groups: [{key, name, items}]} (a copy whose printing hasn't arrived yet
// waits at the end, under no heading); rev turns it round
export function arrange(list, sort, rev) {
  const flip = f => rev ? (a, b) => f(b, a) : f;
  const ready = list.filter(o => o.p), waiting = list.filter(o => !o.p);
  let groups;
  if (sort === "set" || sort === "place" || sort === "rarity") {
    if (sort === "set") groups = bySet(ready);
    else if (sort === "place") {
      const m = new Map();
      for (const o of ready) { const k = (o.item.place || "").trim(); if (!m.has(k)) m.set(k, []); m.get(k).push(o); }
      groups = [...m].map(([k, items]) => ({name: k || NO_PLACE, none: !k, items: items.sort(bySetOrder)}))
        .sort((a, b) => (a.none ? 1 : 0) - (b.none ? 1 : 0) || a.name.localeCompare(b.name, "en", {sensitivity: "base", numeric: true}));
    } else {
      // (the rarest first; in a rarity, the dearest first)
      const m = new Map();
      for (const o of ready) { const k = o.p.rarity || ""; if (!m.has(k)) m.set(k, []); m.get(k).push(o); }
      groups = [...m].map(([k, items]) => ({name: k || "No rarity", none: !k, items: items.sort((a, b) => byValue(a, b) || byName(a, b))}))
        .sort((a, b) => rarityRank(a.none ? "" : a.name) - rarityRank(b.none ? "" : b.name));
    }
    if (rev) groups = sort === "set" ? groups.reverse() : groups.filter(g => !g.none).reverse().concat(groups.filter(g => g.none));
  } else {
    const by = {
      value: (a, b) => byValue(a, b) || byName(a, b),
      new: (a, b) => String(b.item.added).localeCompare(String(a.item.added)),
      name: (a, b) => byName(a, b) || byValue(a, b),
      qty: (a, b) => b.item.qty - a.item.qty || byValue(a, b)
    }[sort] || byValue;
    const head = {value: o => bandOf(o.value), name: letterOf, new: monthOf, qty: countOf}[sort] || (o => bandOf(o.value));
    // (in order, then a heading each time it changes: the headings come in the same order as the cards)
    const m = new Map();
    for (const o of ready.slice().sort(flip(by))) { const k = head(o); if (!m.has(k)) m.set(k, []); m.get(k).push(o); }
    groups = [...m].map(([k, items]) => ({name: k, items}));
    // (no price yet: last either way)
    if (sort === "value") groups = groups.filter(g => g.name !== "No price yet").concat(groups.filter(g => g.name === "No price yet"));
  }
  groups = groups.map(g => Object.assign(g, {key: sort + "|" + g.name}));
  if (waiting.length) groups = groups.concat({key: sort + "|", name: "", items: waiting});
  return {groups};
}
// the headings you've folded away (on this device): {"set|Chaos Origins": 1}
const FOLD_KEY = "cvn.cardsFolded";
function useFolded() {
  const [folded, setFolded] = useState(() => { try { return JSON.parse(localStorage.getItem(FOLD_KEY) || "{}") || {}; } catch (e) { return {}; } });
  const set = (keys, on) => setFolded(f => {
    const n = Object.assign({}, f);
    for (const k of [].concat(keys)) { if (on) n[k] = 1; else delete n[k]; }
    try { localStorage.setItem(FOLD_KEY, JSON.stringify(n)); } catch (e) { /* (storage off: for this visit) */ }
    return n;
  });
  return [folded, set];
}

// your copies, with their printing and value: [{item, p, value (each), total}]
export function useOwned(filter) {
  const db = useDb();
  const items = db.items.filter(filter || (x => !x.stock));
  const products = useProducts(items.map(x => x.pid));
  return items.map(item => {
    const p = products.get(item.pid);
    const v = p ? copyValue(item, p) : null;
    return {item, p, value: v, total: v == null ? 0 : v * item.qty};
  });
}

export function CardsScreen() {
  const db = useDb();
  useDataInfo();
  const owned = useOwned();
  const sort = SORTS.some(s => s[0] === db.settings.cardsSort) ? db.settings.cardsSort : "value", rev = !!db.settings.cardsRev;
  // (another order: from its usual end; the same one again: turned round)
  const pick = k => { if (k === sort) setSetting("cardsRev", !rev); else { setSetting("cardsSort", k); setSetting("cardsRev", false); } };
  const [find, setFind] = useState(null);
  const worth = useMemo(() => {
    let now = 0, week = 0, weekKnown = 0, copies = 0, best = null;
    for (const o of owned) {
      copies += o.item.qty;
      now += o.total;
      const pr = o.p ? priceOf(o.p, o.item.ed) : null;
      if (pr && pr.d7 != null) { week += pr.d7 * condFactor(o.item.cond) * o.item.qty; weekKnown += o.total; }
      if (o.value != null && (!best || o.value > best.value)) best = o;
    }
    return {now, change: weekKnown ? weekKnown - week : null, copies, best};
  }, [owned]);
  // (today's value, for the line under the total; once every card's price is here)
  const allIn = owned.length && owned.every(o => o.p);
  useEffect(() => { if (allIn) noteWorth(today(), Math.round(worth.now * 100) / 100); }, [allIn, worth.now]);
  const history = Object.keys(db.worth).sort().slice(-60).map(d => db.worth[d]);
  const shown = useMemo(() => {
    let list = owned;
    if (find) {
      const q = find.toLowerCase();
      list = list.filter(o => o.p && (o.p.name.toLowerCase().includes(q) || o.p.number.toLowerCase().includes(q) || (o.item.print || "").toLowerCase().includes(q) || (o.item.place || "").toLowerCase().includes(q)));
    }
    return arrange(list, sort, rev);
  }, [owned, sort, rev, find]);
  const words = SORTS.find(s => s[0] === sort);
  const [folded, setFolded] = useFolded();
  const named = shown.groups.filter(g => g.name), allFolded = named.length > 0 && named.every(g => folded[g.key]);

  const sync = useSync();
  const head = html`<header class="top"><h1>Collection</h1>
    ${sync.state === "paused" ? html`<button class="chip" type="button" onClick=${() => signIn()} title="Sync is paused: sign in to Google again">Sync paused</button>` : null}
    ${owned.length ? html`<a class="icon-btn" href="#/insights" aria-label="Insights: movers and grading"><${Icon} name="chart"/></a>` : null}
    ${owned.length ? html`<button class="icon-btn" type="button" aria-label="Find in your cards" aria-pressed=${find != null} onClick=${() => setFind(find == null ? "" : null)}><${Icon} name="search"/></button>` : null}
    ${owned.length ? html`<a class="icon-btn roomy-only" href="#/scans" aria-label="Add photos from scans"><${Icon} name="camera"/></a>` : null}
    <a class="icon-btn" href="#/add" aria-label="Add cards"><${Icon} name="plus"/></a>
    <a class="icon-btn" href="#/settings" aria-label="Settings"><${Icon} name="gear"/></a></header>`;
  if (!owned.length) return html`${head}<${EmptyCollection}/>`;
  const best = worth.best;
  return html`${head}
    <section class="worth" aria-label="What your collection is worth">
      <div class="worth-value">${moneyBig(worth.now)}</div>
      <${Spark} points=${history} label="Your collection's value over time"/>
      <div class="worth-sub">${plural(worth.copies, "card")}${worth.change != null && Math.abs(worth.change) >= 0.01 ? html` · <b class=${worth.change > 0 ? "gain" : "loss"}>${signed(worth.change)}</b> this week` : null}</div>
    </section>
    ${best && best.p ? html`<a class="trophy" href=${"#/card/" + best.p.id + "?copy=" + best.item.id}>
      <${Sleeve} p=${best.p} eager/>
      <div><div class="trophy-label">Your best card</div><div class="trophy-name">${cleanName(best.p.name)}</div>
        <div class="hint">${best.p.number} · ${shortRarity(best.p.rarity)}</div><div class="trophy-value">${money(best.value)}</div></div></a>` : null}
    ${find != null ? html`<div class="search" style="margin:0 0 14px"><${Icon} name="search"/><input class="input" type="search" placeholder="Name, card number or place" value=${find}
      onInput=${e => setFind(e.target.value)} autofocus aria-label="Find in your cards"/></div>` : null}
    <div class="seg" role="group" aria-label="Order" style="margin:0 0 6px">
      ${SORTS.map(([k, l]) => html`<button type="button" class="chip sort-chip" aria-pressed=${sort === k} onClick=${() => pick(k)}
        title=${sort === k ? "Tap again to turn the order round" : null}>${l}${sort === k ? html`<${Icon} name=${rev ? "up" : "down"}/>` : null}</button>`)}
    </div>
    <div class="order-line"><p class="hint" aria-live="polite">${rev ? words[3] : words[2]}</p>
      ${named.length > 1 ? html`<button class="link" type="button" onClick=${() => setFolded(named.map(g => g.key), !allFolded)}>${allFolded ? "Open all" : "Fold all"}</button>` : null}</div>
    ${shown.groups.length ? shown.groups.map(g => { const shut = g.name && folded[g.key]; return html`<section class="card-group" key=${g.key}>
          ${g.name ? html`<button type="button" class="group-h group-toggle" aria-expanded=${!shut} onClick=${() => setFolded(g.key, !shut)}>
            <h2>${g.name}</h2><span class="hint">${plural(g.items.reduce((t, o) => t + o.item.qty, 0), "card")} · ${moneyBig(g.items.reduce((t, o) => t + o.total, 0))}</span><${Icon} name="chevron"/></button>` : null}
          ${shut ? null : html`<${CardGrid} items=${g.items} keyOf=${o => o.item.id} renderItem=${o => html`<${Tile} o=${o}/>`}/>`}</section>`; })
      : html`<p class="hint">No cards match “${find}”.</p>`}`;
}

export function Tile({o}) {
  const {item, p, value} = o;
  return html`<a class="tile" href=${p ? "#/card/" + p.id + "?copy=" + item.id : null}>
    <${Sleeve} p=${p} qty=${item.qty}/>
    <div class="tile-meta"><div class="tile-name">${p ? cleanName(p.name) : "…"}</div>
      <div class="tile-sub">${p ? (item.print || p.number) + " · " + shortRarity(p.rarity) : ""}</div><div class="tile-price">${value != null ? money(value) : ""}</div></div></a>`;
}

function EmptyCollection() {
  return html`<div class="empty">
    <div class="empty-fan" aria-hidden="true">
      <div class="sleeve foil foil-silver" style="transform:translateX(-50%) rotate(-12deg) translateX(-34px)"></div>
      <div class="sleeve foil foil-gold" style="transform:translateX(-50%) rotate(12deg) translateX(34px)"></div>
      <div class="sleeve foil foil-rainbow" style="transform:translateX(-50%)"></div>
    </div>
    <h2>Start your collection</h2>
    <p>Add a card by its name or by the code printed under its picture, like CORI-EN001. Card Vault keeps its price up to date every day.</p>
    <a class="btn btn-ink" href="#/add"><${Icon} name="plus"/>Add your first card</a>
  </div>`;
}
