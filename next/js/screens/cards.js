// Cards: your collection. What it's worth now and this week, your best card in its slab, then every card.
import {html, useState, useMemo, useEffect, Icon, Sleeve, Spark, CardGrid, money, moneyBig, signed, plural, cleanName, shortRarity, today} from "../ui.js";
import {useDb, noteWorth} from "../store.js";
import {useProducts, priceOf, copyValue, condFactor, useDataInfo} from "../data.js";
import {go} from "../nav.js";
import {useSync, signIn} from "../sync.js";

const SORTS = [["value", "Value"], ["new", "Newest"], ["name", "Name"], ["set", "Set"]];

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
  const [sort, setSort] = useState(() => db.settings.cardsSort || "value");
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
      list = list.filter(o => o.p && (o.p.name.toLowerCase().includes(q) || o.p.number.toLowerCase().includes(q) || (o.item.place || "").toLowerCase().includes(q)));
    }
    const by = {
      value: (a, b) => (b.value ?? -1) - (a.value ?? -1),
      new: (a, b) => String(b.item.added).localeCompare(String(a.item.added)),
      name: (a, b) => cleanName(a.p?.name).localeCompare(cleanName(b.p?.name)),
      set: (a, b) => (a.p?.set ?? 1e9) - (b.p?.set ?? 1e9) || String(a.p?.number).localeCompare(String(b.p?.number), undefined, {numeric: true})
    }[sort];
    return list.slice().sort(by);
  }, [owned, sort, find]);

  const sync = useSync();
  const head = html`<header class="top"><h1>Collection</h1>
    ${sync.state === "paused" ? html`<button class="chip" type="button" onClick=${() => signIn()} title="Sync is paused: sign in to Google again">Sync paused</button>` : null}
    ${owned.length ? html`<a class="icon-btn" href="#/insights" aria-label="Insights: movers and grading"><${Icon} name="chart"/></a>` : null}
    ${owned.length ? html`<button class="icon-btn" type="button" aria-label="Find in your cards" aria-pressed=${find != null} onClick=${() => setFind(find == null ? "" : null)}><${Icon} name="search"/></button>` : null}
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
    <div class="seg" role="group" aria-label="Sort" style="margin:0 0 16px">
      ${SORTS.map(([k, l]) => html`<button type="button" class="chip" aria-pressed=${sort === k} onClick=${() => setSort(k)}>${l}</button>`)}
    </div>
    ${shown.length ? html`<${CardGrid} items=${shown} keyOf=${o => o.item.id} renderItem=${o => html`<${Tile} o=${o}/>`}/>`
      : html`<p class="hint">No cards match “${find}”.</p>`}`;
}

export function Tile({o}) {
  const {item, p, value} = o;
  return html`<a class="tile" href=${p ? "#/card/" + p.id + "?copy=" + item.id : null}>
    <${Sleeve} p=${p} qty=${item.qty}/>
    <div class="tile-meta"><div class="tile-name">${p ? cleanName(p.name) : "…"}</div>
      <div class="tile-sub">${p ? p.number + " · " + shortRarity(p.rarity) : ""}</div><div class="tile-price">${value != null ? money(value) : ""}</div></div></a>`;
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
