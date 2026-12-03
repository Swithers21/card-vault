// Cards: your collection. What it's worth now and this week, your best card in its slab, then every card: in order of
// value, set, name, when you added it, how many you have, or where it's kept (by set and by place: a heading for each).
// Tap the order you're in again to turn it round.
import {html, useState, useMemo, useEffect, Icon, Sleeve, Spark, CardGrid, money, moneyBig, signed, plural, cleanName, shortRarity, today} from "../ui.js";
import {useDb, noteWorth, setSetting} from "../store.js";
import {useProducts, priceOf, copyValue, condFactor, useDataInfo, bySet, setOf, setDateOf, inSet} from "../data.js";
import {go} from "../nav.js";
import {useSync, signIn} from "../sync.js";

// [key, chip, the order in words, turned round]
export const SORTS = [
  ["value", "Value", "Highest value first", "Lowest value first"],
  ["set", "Set", "Newest set first", "Oldest set first"],
  ["name", "Name", "A to Z", "Z to A"],
  ["new", "Newest added", "Newest added first", "Oldest added first"],
  ["qty", "Quantity", "Most copies first", "Fewest copies first"],
  ["place", "Location", "Places A to Z", "Places Z to A"]
];
const NO_PLACE = "No place set";
const byName = (a, b) => cleanName(a.p?.name).localeCompare(cleanName(b.p?.name));
const byValue = (a, b) => (b.value ?? -1) - (a.value ?? -1);
// (in a place: newest set first, then each set's order)
const bySetOrder = (a, b) => setDateOf(b.p).localeCompare(setDateOf(a.p)) || setOf(a.p).localeCompare(setOf(b.p)) || inSet(a.p, b.p);
// your cards in an order: flat ({items}), or under headings ({groups: [{name, items}]}); rev turns it round
export function arrange(list, sort, rev) {
  const flip = f => rev ? (a, b) => f(b, a) : f;
  if (sort === "set" || sort === "place") {
    const ready = list.filter(o => o.p), waiting = list.filter(o => !o.p);
    let groups;
    if (sort === "set") groups = bySet(ready);
    else {
      const m = new Map();
      for (const o of ready) { const k = (o.item.place || "").trim(); if (!m.has(k)) m.set(k, []); m.get(k).push(o); }
      groups = [...m].map(([k, items]) => ({name: k || NO_PLACE, none: !k, items: items.sort(bySetOrder)}))
        .sort((a, b) => (a.none ? 1 : 0) - (b.none ? 1 : 0) || a.name.localeCompare(b.name, "en", {sensitivity: "base", numeric: true}));
    }
    if (rev) groups = sort === "place" ? groups.filter(g => !g.none).reverse().concat(groups.filter(g => g.none)) : groups.reverse();
    if (waiting.length) groups = groups.concat({name: "", items: waiting});
    return {groups};
  }
  const by = {
    value: (a, b) => byValue(a, b) || byName(a, b),
    new: (a, b) => String(b.item.added).localeCompare(String(a.item.added)),
    name: (a, b) => byName(a, b) || byValue(a, b),
    qty: (a, b) => b.item.qty - a.item.qty || byValue(a, b)
  }[sort] || byValue;
  return {items: list.slice().sort(flip(by))};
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
    <p class="hint" aria-live="polite" style="margin:0 0 16px">${rev ? words[3] : words[2]}</p>
    ${shown.items ? (shown.items.length ? html`<${CardGrid} items=${shown.items} keyOf=${o => o.item.id} renderItem=${o => html`<${Tile} o=${o}/>`}/>` : html`<p class="hint">No cards match “${find}”.</p>`)
      : shown.groups.length ? shown.groups.map(g => html`<section class="card-group" key=${g.name || "…"}>
          ${g.name ? html`<div class="group-h"><h2>${g.name}</h2><span class="hint">${plural(g.items.reduce((t, o) => t + o.item.qty, 0), "card")} · ${moneyBig(g.items.reduce((t, o) => t + o.total, 0))}</span></div>` : null}
          <${CardGrid} items=${g.items} keyOf=${o => o.item.id} renderItem=${o => html`<${Tile} o=${o}/>`}/></section>`)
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
