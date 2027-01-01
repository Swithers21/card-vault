// One search for everything, from the Search tab: what you type is looked for in your collection (names, card numbers,
// the code on the card, places), the shop's stock, your master sets and checklists, your want list, every set (names
// and codes) and every card there is. Each result opens where it lives. What you searched stays in the address
// (#/search?q=), so Back comes back to it; your last few searches are kept on this device to tap again.
import {html, useState, useEffect, useMemo, useRef, Icon, Sleeve, money, plural, cleanName, shortRarity, labelOf} from "../ui.js";
import {useDb} from "../store.js";
import {search, sets as allSets, useProducts, priceOf, copyValue} from "../data.js";
import {offerList} from "../swipe.js";

const RECENT = "cvn.searches";
const recentNow = () => { try { return JSON.parse(localStorage.getItem(RECENT) || "[]").filter(x => typeof x === "string").slice(0, 8); } catch (e) { return []; } };
const keepRecent = q => { try { localStorage.setItem(RECENT, JSON.stringify([q].concat(recentNow().filter(x => x.toLowerCase() !== q.toLowerCase())).slice(0, 8))); } catch (e) { /* (off) */ } };
const SHOW = 6;   // (each kind: the first few, then "Show all")

// a copy matches when every word is in its name, card number, the code on the card or its place
const words = q => q.toLowerCase().split(/\s+/).filter(Boolean);
const matches = (ws, ...fields) => { const t = fields.filter(Boolean).join(" ").toLowerCase(); return ws.every(w => t.includes(w)); };

export function SearchScreen({q}) {
  const store = useDb();
  const [text, setText] = useState(q || "");
  const [found, setFound] = useState({cards: [], sets: [], busy: false});
  const [open, setOpen] = useState({});
  const [recent, setRecent] = useState(recentNow);
  const input = useRef(null);
  const t = text.trim(), ws = useMemo(() => words(t), [t]);
  // (the address follows what's typed, a moment after, so Back comes back to it)
  useEffect(() => {
    const k = setTimeout(() => {
      const want = "#/search" + (t ? "?q=" + encodeURIComponent(t) : "");
      if (/^#\/search(\?|$)/.test(location.hash) && location.hash !== want) location.replace(want);   // (not once a result is open)
    }, 350);
    return () => clearTimeout(k);
  }, [t]);
  useEffect(() => { if (!q && input.current) input.current.focus(); }, []);
  // every card there is, and every set, from the card data
  useEffect(() => {
    if (!t) { setFound({cards: [], sets: [], busy: false}); return; }
    let live = true;
    setFound(f => Object.assign({}, f, {busy: true}));
    const k = setTimeout(() => Promise.all([search(t, {limit: 40}), allSets()]).then(([r, all]) => {
      if (!live) return;
      const byCode = new Set(r.sets.map(s => s.id));
      const named = all.filter(s => !byCode.has(s.id) && matches(ws, s.name, s.code));
      setFound({cards: r.items, sets: r.sets.concat(named).slice(0, 40), busy: false});
    }), 160);
    return () => { live = false; clearTimeout(k); };
  }, [t]);
  // yours: copies, stock, lists and wants (their printings' names come from the card data)
  const prods = useProducts([...new Set(store.items.map(x => x.pid).concat(store.wants.map(w => w.pid)))]);
  const mine = [], stock = [];
  if (ws.length) for (const it of store.items) {
    const p = prods.get(it.pid);
    if (!p || !matches(ws, cleanName(p.name), p.name, p.number, it.print, it.stock ? "" : it.place)) continue;
    (it.stock ? stock : mine).push({it, p});
  }
  const byValue = (a, b) => (copyValue(b.it, b.p) ?? -1) - (copyValue(a.it, a.p) ?? -1);
  mine.sort(byValue); stock.sort(byValue);
  const lists = ws.length ? store.lists.filter(l => matches(ws, l.name, l.code)) : [];
  const wants = ws.length ? store.wants.map(w => ({w, p: prods.get(w.pid)})).filter(x => x.p && matches(ws, cleanName(x.p.name), x.p.number)) : [];
  const cards = found.cards;
  // (a card opened from here swipes through the cards found, yours first)
  offerList(mine.map(x => "#/card/" + x.p.id + "?copy=" + x.it.id).concat(cards.map(p => "#/card/" + p.id)));
  const none = t && !found.busy && !mine.length && !stock.length && !lists.length && !wants.length && !found.sets.length && !cards.length;
  const remember = () => { if (t) { keepRecent(t); setRecent(recentNow()); } };
  const part = (key, title, list, row) => {
    if (!list.length) return null;
    const all = open[key] || list.length <= SHOW + 1;
    return html`<section class="search-part" key=${key} aria-label=${title}>
      <div class="section-h"><h2>${title}</h2><span class="hint">${list.length >= 40 && key === "cards" ? "The first 40" : list.length}</span></div>
      <div class="rows" onClick=${remember}>${(all ? list : list.slice(0, SHOW)).map(row)}</div>
      ${all ? null : html`<button class="link search-more" type="button" onClick=${() => setOpen(Object.assign({}, open, {[key]: true}))}>Show all ${list.length}</button>`}</section>`;
  };
  const cardRow = (p, href, sub, end, hold) => html`<a class="row search-row" key=${href} href=${href} data-hold=${hold}>
    <span class="search-pic"><${Sleeve} p=${p}/></span>
    <span><div class="row-title">${cleanName(p.name)}</div><div class="row-sub">${sub}</div></span>
    <span class="row-end num">${end}</span></a>`;
  return html`<header class="top"><h1>Search</h1></header>
    <div class="search search-big"><${Icon} name="search"/><input ref=${input} class="input" type="search" enterkeyhint="search" autocomplete="off" spellcheck="false"
      placeholder="Cards, codes, sets, places…" aria-label="Search everything" value=${text} onInput=${e => setText(e.target.value)}
      onKeyDown=${e => { if (e.key === "Enter") { remember(); e.target.blur(); } }}/>
      ${text ? html`<button class="icon-btn search-clear" type="button" aria-label="Clear the search" onClick=${() => { setText(""); input.current && input.current.focus(); }}><${Icon} name="close"/></button>` : null}</div>
    ${!t ? html`${recent.length ? html`<div class="section-h"><h2>Recent searches</h2>
        <button class="link" type="button" onClick=${() => { try { localStorage.removeItem(RECENT); } catch (e) { /* (off) */ } setRecent([]); }}>Clear</button></div>
        <div class="seg search-recent">${recent.map(r => html`<button type="button" class="chip" key=${r} onClick=${() => setText(r)}>${r}</button>`)}</div>` : null}
      <p class="hint">Look for a card by its name or the code under its picture (CORI-EN001), a set by its name or code, or a place you keep cards, like Binder 2. Your collection, the shop, your master sets and want list, and every card there is, all at once.</p>`
    : html`
      ${part("mine", "Your cards", mine, ({it, p}) => cardRow(p, "#/card/" + p.id + "?copy=" + it.id, [it.print || p.number, shortRarity(p.rarity), it.place || "No place"].filter(Boolean).join(" · "),
        html`${it.qty > 1 ? html`<small>×${it.qty} </small>` : null}${money(copyValue(it, p))}`, p.id + ":" + it.id))}
      ${part("stock", "In the shop", stock, ({it, p}) => cardRow(p, "#/card/" + p.id + "?copy=" + it.id, [p.number, it.cond, "for sale"].filter(Boolean).join(" · "),
        html`${it.qty > 1 ? html`<small>×${it.qty} </small>` : null}${money(copyValue(it, p))}`, p.id + ":" + it.id))}
      ${part("lists", "Your master sets and checklists", lists, l => html`<a class="row" key=${l.id} href=${"#/set/" + l.id}>
        <span class="code">${l.kind === "set" ? l.code || "Set" : html`<${Icon} name="list"/>`}</span><span><div class="row-title">${l.name}</div></span><${Icon} name="chevron"/></a>`)}
      ${part("wants", "On your want list", wants, ({w, p}) => cardRow(p, "#/card/" + p.id, [p.number, labelOf(p), w.target != null ? "your price " + money(w.target) : ""].filter(Boolean).join(" · "), money(priceOf(p)?.m), p.id))}
      ${part("sets", "Sets", found.sets, s => html`<a class="row" key=${s.id} href=${"#/market/" + s.id}>
        <span class="code">${s.code || "Set"}</span><span><div class="row-title">${s.name}</div><div class="row-sub">${[s.date ? s.date.slice(0, 4) : "", s.lang !== "English" ? s.lang : "", s.cards ? plural(s.cards, "card") : ""].filter(Boolean).join(" · ")}</div></span><${Icon} name="chevron"/></a>`)}
      ${part("cards", "Every card", cards, p => cardRow(p, "#/card/" + p.id, [p.number || p.setCode, p.kind === "sealed" ? labelOf(p) : shortRarity(p.rarity), p.setName].filter(Boolean).join(" · "), money(priceOf(p)?.m), p.id))}
      ${found.busy && !cards.length ? html`<p class="hint" role="status">Looking…</p>` : null}
      ${none ? html`<p class="hint" role="status">Nothing found for “${t}”. Try fewer words, or the code under the card's picture.</p>` : null}`}`;
}
