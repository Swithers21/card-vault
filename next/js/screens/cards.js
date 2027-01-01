// Cards: your collection. What it's worth now and this week, your best card in its slab, then every card: in order of
// value, set, name, when you added it, how many you have, where it's kept, rarity (the rarest first) or language. By
// set, by how many, by rarity and by language, under headings that fold away. Tap the order you're in again to turn it
// round. Filters narrow down what's shown, whatever the order (filters.js). Move cards: tap the ones to move, how many
// of each on the card, then where they all go.
import {html, useState, useMemo, useEffect, Icon, Sleeve, Spark, CardGrid, money, moneyBig, signed, plural, cleanName, shortRarity, tileSub, today, toast} from "../ui.js";
import {db as store, useDb, noteWorth, setSetting} from "../store.js";
import {moveCopies, placeKey} from "./card.js";
import {PlacePicker} from "./add.js";
import {WrappedBanner} from "./wrapped.js";
import {NewsNote} from "../news.js";
import {offerList} from "../swipe.js";
import {useProducts, priceOf, copyValue, condFactor, useDataInfo, bySet, setOf, setDateOf, inSet, rarityRank} from "../data.js";
import {go} from "../nav.js";
import {FilterSheet, applyFilters, activeChips, filterCount, langOf, LANGUAGES} from "./filters.js";
import {useSync, signIn} from "../sync.js";

// [key, chip, the order in words, turned round]
export const SORTS = [
  ["value", "Value", "Highest value first", "Lowest value first"],
  ["set", "Set", "Newest set first", "Oldest set first"],
  ["name", "Name", "A to Z", "Z to A"],
  ["new", "Newest added", "Newest added first", "Oldest added first"],
  ["qty", "Quantity", "Most copies first", "Fewest copies first"],
  ["place", "Location", "Places A to Z", "Places Z to A"],
  ["rarity", "Rarity", "Rarest first", "Most common first"],
  ["lang", "Language", "English, then Japanese, then Korean", "Korean, then Japanese, then English"]
];
const byName = (a, b) => cleanName(a.p?.name).localeCompare(cleanName(b.p?.name));
const byValue = (a, b) => (b.value ?? -1) - (a.value ?? -1);
// (in a place: newest set first, then each set's order)
const bySetOrder = (a, b) => setDateOf(b.p).localeCompare(setDateOf(a.p)) || setOf(a.p).localeCompare(setOf(b.p)) || inSet(a.p, b.p);
const countOf = o => o.item.qty >= 4 ? "4 or more copies" : o.item.qty === 1 ? "1 copy" : o.item.qty + " copies";
const placeOf = o => (o.item.place || "").trim();
// Your cards in an order: by set, quantity or rarity under headings that fold away ({groups: [{key, name, items}]}); by
// value, name, newest added or location in one list (a single group, with no heading). A copy whose printing hasn't
// arrived yet waits at the end. rev turns it round.
export function arrange(list, sort, rev) {
  const flip = f => rev ? (a, b) => f(b, a) : f;
  const ready = list.filter(o => o.p), waiting = list.filter(o => !o.p);
  let groups;
  if (sort === "set") groups = bySet(ready);
  else if (sort === "rarity") {
    // (the rarest first; in a rarity, the dearest first)
    const m = new Map();
    for (const o of ready) { const k = o.p.rarity || ""; if (!m.has(k)) m.set(k, []); m.get(k).push(o); }
    groups = [...m].map(([k, items]) => ({name: k || "No rarity", none: !k, items: items.sort((a, b) => byValue(a, b) || byName(a, b))}))
      .sort((a, b) => rarityRank(a.none ? "" : a.name) - rarityRank(b.none ? "" : b.name));
  } else if (sort === "lang") {
    // (English, Japanese, Korean; in each, the dearest first)
    const m = new Map(LANGUAGES.map(l => [l, []]));
    for (const o of ready) m.get(langOf(o.p)).push(o);
    groups = [...m].filter(([, items]) => items.length).map(([k, items]) => ({name: k, items: items.sort((a, b) => byValue(a, b) || byName(a, b))}));
    if (rev) groups.reverse();
  } else if (sort === "qty") {
    // (in order, then a heading each time the count changes)
    const m = new Map();
    for (const o of ready.slice().sort(flip((a, b) => b.item.qty - a.item.qty || byValue(a, b)))) { const k = countOf(o); if (!m.has(k)) m.set(k, []); m.get(k).push(o); }
    groups = [...m].map(([k, items]) => ({name: k, items}));
  } else {
    // one list: places A to Z whatever the capitals (no place last, either way round; in a place, newest set first)
    const byPlace = (a, b) => {
      const x = placeOf(a), y = placeOf(b);
      if (!x !== !y) return x ? -1 : 1;
      const c = x.localeCompare(y, "en", {sensitivity: "base", numeric: true});
      return (rev ? -c : c) || bySetOrder(a, b);
    };
    const by = {
      value: flip((a, b) => byValue(a, b) || byName(a, b)),
      new: flip((a, b) => String(b.item.added).localeCompare(String(a.item.added))),
      name: flip((a, b) => byName(a, b) || byValue(a, b)),
      place: byPlace
    }[sort] || flip(byValue);
    return {groups: [{key: sort + "|", name: "", items: ready.sort(by).concat(waiting)}]};
  }
  if (rev && sort !== "qty" && sort !== "lang") groups = sort === "set" ? groups.reverse() : groups.filter(g => !g.none).reverse().concat(groups.filter(g => g.none));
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
  // (an order, and which end of it first)
  const pick = (k, r) => { if (k !== sort) setSetting("cardsSort", k); if (!!r !== rev) setSetting("cardsRev", !!r); };
  const [find, setFind] = useState(null);
  const [filtering, setFiltering] = useState(false);
  const [sorting, setSorting] = useState(false);
  // (moving cards: the ones picked, {copy id: how many}, or null when not picking; then where to, in a sheet)
  const [picked, setPicked] = useState(null);
  const [sending, setSending] = useState(false);
  const filter = db.settings.cardsFilter || {}, nFilters = filterCount(filter), setFilter = v => setSetting("cardsFilter", filterCount(v) ? v : null);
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
  const filtered = useMemo(() => applyFilters(owned, filter), [owned, filter]);
  const shown = useMemo(() => {
    let list = filtered;
    if (find) {
      const q = find.toLowerCase();
      list = list.filter(o => o.p && (o.p.name.toLowerCase().includes(q) || o.p.number.toLowerCase().includes(q) || (o.item.print || "").toLowerCase().includes(q) || (o.item.place || "").toLowerCase().includes(q)));
    }
    return arrange(list, sort, rev);
  }, [filtered, sort, rev, find]);
  const words = SORTS.find(s => s[0] === sort);
  const [folded, setFolded] = useFolded();
  const named = shown.groups.filter(g => g.name), allFolded = named.length > 0 && named.every(g => folded[g.key]);
  // (a card opened from here swipes through the cards shown, in this order; not the ones folded away)
  offerList(shown.groups.filter(g => !(g.name && folded[g.key])).flatMap(g => g.items).filter(o => o.p).map(o => "#/card/" + o.p.id + "?copy=" + o.item.id));
  // (the ones that can move: not away at a grading company)
  const movable = useMemo(() => shown.groups.flatMap(g => g.items).filter(o => o.p && !o.item.grading), [shown]);
  const allPicked = !!picked && movable.length > 0 && movable.every(o => picked[o.item.id]);
  const nPicked = picked ? owned.reduce((t, o) => t + (picked[o.item.id] ? Math.min(picked[o.item.id], o.item.qty) : 0), 0) : 0;
  const pickAll = on => setPicked(Object.assign({}, picked, Object.fromEntries(movable.map(o => [o.item.id, on ? o.item.qty : 0]))));
  const tile = o => picked ? html`<${PickTile} o=${o} n=${picked[o.item.id] || 0} onPick=${n => setPicked(Object.assign({}, picked, {[o.item.id]: n}))}/>` : html`<${Tile} o=${o}/>`;

  const sync = useSync();
  const head = html`<header class="top"><h1>Collection</h1>
    ${sync.state === "paused" ? html`<button class="chip" type="button" onClick=${() => signIn()} title="Sync is paused: sign in to Google again">Sync paused</button>` : null}
    ${owned.length ? html`<a class="icon-btn" href="#/insights" aria-label="Insights: value over time, movers and grading"><${Icon} name="chart"/></a>` : null}
    ${owned.length ? html`<button class="icon-btn" type="button" aria-label="Find in your cards" aria-pressed=${find != null} onClick=${() => setFind(find == null ? "" : null)}><${Icon} name="search"/></button>` : null}
    ${owned.length ? html`<a class="icon-btn roomy-only" href="#/scans" aria-label="Add photos from scans"><${Icon} name="camera"/></a>` : null}
    <a class="icon-btn" href="#/add" aria-label="Add cards"><${Icon} name="plus"/></a>
    <a class="icon-btn" href="#/settings" aria-label="Settings"><${Icon} name="gear"/></a></header>`;
  if (!owned.length) return html`${head}<${EmptyCollection}/>`;
  const best = worth.best;
  return html`${head}
    <section class="worth" aria-label="What your collection is worth">
      <div class="worth-value">${moneyBig(worth.now)}</div>
      <a class="spark-link" href="#/insights/value" aria-label="Your collection's value over time"><${Spark} points=${history} label="Your collection's value over time"/></a>
      <div class="worth-sub">${plural(worth.copies, "card")}${worth.change != null && Math.abs(worth.change) >= 0.01 ? html` · <b class=${worth.change > 0 ? "gain" : "loss"}>${signed(worth.change)}</b> this week` : null}</div>
    </section>
    <${WrappedBanner}/>
    <${NewsNote}/>
    ${best && best.p ? html`<a class="trophy" href=${"#/card/" + best.p.id + "?copy=" + best.item.id} data-hold=${best.p.id + ":" + best.item.id}>
      <${Sleeve} p=${best.p} eager/>
      <div><div class="trophy-label">Your best card</div><div class="trophy-name">${cleanName(best.p.name)}</div>
        <div class="hint">${best.p.number} · ${shortRarity(best.p.rarity)}</div><div class="trophy-value">${money(best.value)}</div></div></a>` : null}
    ${find != null ? html`<div class="search" style="margin:0 0 14px"><${Icon} name="search"/><input class="input" type="search" placeholder="Name, card number or place" value=${find}
      onInput=${e => setFind(e.target.value)} autofocus aria-label="Find in your cards"/></div>` : null}
    <div class="filter-line">
      <button type="button" class="chip sort-btn" aria-haspopup="dialog" onClick=${() => setSorting(true)}
        aria-label=${"Sort: " + words[1] + ", " + (rev ? words[3] : words[2]).toLowerCase()}><${Icon} name="sort"/>Sort: ${words[1]}</button>
      <button type="button" class="chip filter-btn" aria-pressed=${nFilters > 0} aria-haspopup="dialog" onClick=${() => setFiltering(true)}><${Icon} name="filter"/>Filter${nFilters ? html`<span class="chip-n">${nFilters}</span>` : null}</button>
      <button type="button" class="chip move-btn" aria-pressed=${!!picked} onClick=${() => setPicked(picked ? null : {})}><${Icon} name="move"/>Move cards</button>
      ${activeChips(filter).map(([label, without]) => html`<button type="button" class="chip chip-off" key=${label} onClick=${() => setFilter(without)} aria-label=${"Stop filtering by " + label}>${label}<${Icon} name="close"/></button>`)}
      ${nFilters > 1 ? html`<button class="link" type="button" onClick=${() => setFilter(null)}>Clear filters</button>` : null}
    </div>
    ${nFilters ? html`<p class="hint filter-sum" aria-live="polite">Showing ${plural(filtered.reduce((t, o) => t + o.item.qty, 0), "card")} of ${plural(worth.copies, "card")}, worth ${moneyBig(filtered.reduce((t, o) => t + o.total, 0))}</p>` : null}
    ${picked ? html`<div class="pick-line"><p class="hint">Tap the cards to move. Set how many of each on the card, then choose where they go.</p>
      ${movable.length ? html`<button class="link" type="button" onClick=${() => pickAll(!allPicked)}>${allPicked ? "Unpick all" : "Pick all " + (find || nFilters ? "shown" : "")}</button>` : null}</div>` : null}
    <div class="order-line"><p class="hint" aria-live="polite">${rev ? words[3] : words[2]}</p>
      ${named.length > 1 ? html`<button class="link" type="button" onClick=${() => setFolded(named.map(g => g.key), !allFolded)}>${allFolded ? "Open all" : "Fold all"}</button>` : null}</div>
    ${shown.groups.length ? shown.groups.map(g => { const shut = g.name && folded[g.key]; return html`<section class="card-group" key=${g.key}>
          ${g.name ? html`<button type="button" class="group-h group-toggle" aria-expanded=${!shut} onClick=${() => setFolded(g.key, !shut)}>
            <h2>${g.name}</h2><span class="hint">${plural(g.items.reduce((t, o) => t + o.item.qty, 0), "card")} · ${moneyBig(g.items.reduce((t, o) => t + o.total, 0))}</span><${Icon} name="chevron"/></button>` : null}
          ${shut ? null : html`<${CardGrid} items=${g.items} keyOf=${o => o.item.id} renderItem=${tile}/>`}</section>`; })
      : html`<p class="hint">${find ? "No cards match “" + find + "”" + (nFilters ? " with these filters." : ".") : "No cards match these filters."}</p>`}
    ${filtering ? html`<${FilterSheet} list=${owned} value=${filter} onChange=${setFilter} onClose=${() => setFiltering(false)}/>` : null}
    ${sorting ? html`<${SortSheet} sort=${sort} rev=${rev} onPick=${pick} onClose=${() => setSorting(false)}/>` : null}
    ${picked ? html`<div class="pick-room"></div><div class="pick-bar" role="region" aria-label="Moving cards">
        <p aria-live="polite">${nPicked ? plural(nPicked, "card") + " picked" : "Tap the cards to move"}</p>
        <button class="btn btn-quiet" type="button" onClick=${() => setPicked(null)}>Cancel</button>
        <button class="btn btn-ink" type="button" disabled=${!nPicked} onClick=${() => setSending(true)}>Choose where they go</button></div>` : null}
    ${sending && picked ? html`<${MoveManySheet} owned=${owned} picked=${picked} onClose=${() => setSending(false)} onMoved=${() => { setSending(false); setPicked(null); }}/>` : null}`;
}

// a card while picking ones to move: tap it to pick all its copies (or to unpick it); how many on top of it
function PickTile({o, n, onPick}) {
  const {item, p, value} = o;
  const away = !!item.grading, on = n > 0;
  const name = p ? cleanName(p.name) : "…";
  return html`<div class="tile pick-tile" data-picked=${on}>
    <button type="button" class="pick-hit" aria-pressed=${on} disabled=${away || !p} onClick=${() => onPick(on ? 0 : item.qty)}
      aria-label=${(on ? "Unpick " : "Pick ") + name + (item.place ? ", in " + item.place : "") + (away ? ", away being graded" : "")}>
      <${Sleeve} p=${p} qty=${on ? 0 : item.qty}/>
      <div class="tile-meta"><div class="tile-name">${name}</div>
        <div class="tile-sub">${away ? "Away being graded" : item.place || "No place"}</div><div class="tile-price">${value != null ? money(value) : ""}</div></div>
      <span class="pick-tick" aria-hidden="true">${on ? "✓" : ""}</span></button>
    ${on && item.qty > 1 ? html`<div class="pick-count"><div class="stepper stepper-s">
        <button type="button" aria-label=${"One fewer " + name} disabled=${n <= 1} onClick=${() => onPick(n - 1)}>−</button>
        <output aria-live="polite" aria-label=${"Moving " + n + " of " + item.qty + " " + name}>${n}<small>/${item.qty}</small></output>
        <button type="button" aria-label=${"One more " + name} disabled=${n >= item.qty} onClick=${() => onPick(n + 1)}>+</button></div></div>` : null}
  </div>`;
}

// where the picked cards go: one place for all of them; any already there stay put. Undone in one tap.
function MoveManySheet({owned, picked, onClose, onMoved}) {
  const [to, setTo] = useState("");
  const list = owned.filter(o => picked[o.item.id] && !o.item.grading).map(o => ({o, n: Math.min(picked[o.item.id], o.item.qty)}));
  const total = list.reduce((t, x) => t + x.n, 0);
  const from = new Map();
  for (const x of list) { const k = (x.o.item.place || "").trim() || "No place"; from.set(k, (from.get(k) || 0) + x.n); }
  const key = placeKey(to);
  const there = key ? list.filter(x => placeKey(x.o.item.place) === key).reduce((t, x) => t + x.n, 0) : 0;
  const going = total - there;
  const ok = !!key && going > 0;
  const move = () => {
    if (!ok) return;
    const undos = [];
    for (const x of list) {
      // (as it is now: a card moved before it may have joined it)
      const c = store.items.find(i => i.id === x.o.item.id);
      if (!c || c.grading || placeKey(c.place) === key) continue;
      undos.push(moveCopies(c, Math.min(x.n, c.qty), to));
    }
    toast("Moved " + plural(going, "card") + " to " + to.trim(), () => undos.reverse().forEach(u => u()));
    onMoved();
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet move-sheet" role="dialog" aria-modal="true" aria-labelledby="moveManyTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="moveManyTitle">Move ${plural(total, "card")}</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <p class="hint" style="margin-top:0">From ${[...from].map(([k, n]) => k + " (" + n + ")").join(", ")}</p>
      <${PlacePicker} value=${to} onChange=${setTo} label="Move to" placeholder="Like Deck box"/>
      ${there ? html`<p class="hint">${going ? plural(there, "card") + (there === 1 ? " is" : " are") + " already in " + to.trim() + (there === 1 ? ", so it stays put." : ", so they stay put.") : "They're all in " + to.trim() + " already."}</p>` : null}
      <button class="btn btn-ink btn-block" type="button" disabled=${!ok} onClick=${move}>${ok ? "Move " + plural(going, "card") + " to " + to.trim() : key ? "They're already there" : "Choose where they go"}</button>
    </div>`;
}

// the orders to choose from, in a sheet like the filters': each with what it shows first; then which end first
function SortSheet({sort, rev, onPick, onClose}) {
  const words = SORTS.find(s => s[0] === sort);
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet sort-sheet" role="dialog" aria-modal="true" aria-labelledby="sortTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="sortTitle">Sort your cards</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div class="field filter-field"><span>Sort by</span><div class="rows">
        ${SORTS.map(([k, l, first]) => html`<button type="button" class="row sort-row" key=${k} aria-pressed=${k === sort} onClick=${() => onPick(k, k === sort ? rev : false)}>
          <span class="filter-tick" aria-hidden="true">${k === sort ? "✓" : ""}</span><span><div class="row-title">${l}</div><div class="row-sub">${first}</div></span></button>`)}</div></div>
      <div class="field filter-field"><span>Order</span><div class="seg sort-order" role="group" aria-label="Order">
        <button type="button" class="chip" aria-pressed=${!rev} onClick=${() => onPick(sort, false)}><${Icon} name="down"/>${words[2]}</button>
        <button type="button" class="chip" aria-pressed=${rev} onClick=${() => onPick(sort, true)}><${Icon} name="up"/>${words[3]}</button></div></div>
      <div class="btn-row filter-foot"><button class="btn btn-ink" type="button" onClick=${onClose}>Done</button></div>
    </div>`;
}

export function Tile({o}) {
  const {item, p, value} = o;
  return html`<a class="tile" href=${p ? "#/card/" + p.id + "?copy=" + item.id : null} data-hold=${p ? p.id + ":" + item.id : null}>
    <${Sleeve} p=${p} qty=${item.qty}/>
    <div class="tile-meta"><div class="tile-name">${p ? cleanName(p.name) : "…"}</div>
      <div class="tile-sub">${p ? tileSub(p, item.print) : ""}</div><div class="tile-price">${value != null ? money(value) : ""}</div></div></a>`;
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
