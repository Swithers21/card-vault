// The hunt: is this a good price (at a show, online)? Your want list. Everything still missing from your master sets,
// cheapest first, each with its TCGplayer page.
import {html, useState, useEffect, useMemo, Icon, Sleeve, money, moneyBig, plural, cleanName, shortRarity, toast, uid, round2, tcgplayerUrl} from "../ui.js";
import {db, useDb, put, remove} from "../store.js";
import {search, priceOf, useProducts, CONDITIONS, condFactor, editionsOf} from "../data.js";
import {useChecklist} from "./sets.js";

// how an asking price compares: under 85% of the market price is good, up to 105% fair, more is high
export function verdict(ask, market, low) {
  if (!(ask > 0)) return null;
  if (market == null) return {k: "none", t: "TCGplayer has no market price to compare with" + (low != null ? "; its lowest listing is " + money(low) : "") + "."};
  const r = ask / market, pct = Math.round(Math.abs(1 - r) * 100);
  const k = r <= .85 ? "good" : r <= 1.05 ? "fair" : "high";
  const t = (k === "good" ? "Good deal: " : k === "fair" ? "Fair: " : "High: ") + (pct === 0 ? "right at" : pct + "% " + (r < 1 ? "under" : "over")) + " the market price of " + money(market) + "." +
    (low != null && ask < low ? " That's less than any TCGplayer listing." : "");
  return {k, t};
}

export function HuntScreen() {
  const store = useDb();
  const [checking, setChecking] = useState(null);
  const [text, setText] = useState("");
  const [res, setRes] = useState([]);
  useEffect(() => { const t = text.trim(); if (!t) { setRes([]); return; } let live = true; const k = setTimeout(() => search(t, {limit: 24}).then(r => live && setRes(r.items)), 120); return () => { live = false; clearTimeout(k); }; }, [text]);
  const wants = store.wants;
  const wp = useProducts(wants.map(w => w.pid));
  return html`<header class="top"><h1>The hunt</h1></header>
    <section class="section-h" style="margin-top:4px"><h2>Is this a good price?</h2></section>
    <div class="search" style="margin:0 0 12px"><${Icon} name="search"/><input class="input" type="search" placeholder="Card name or code at the show" value=${text} onInput=${e => setText(e.target.value)} aria-label="Card to price-check"/></div>
    ${res.length ? html`<div class="rows" style="margin-bottom:8px">${res.map(p => html`<button type="button" class="row" key=${p.id} onClick=${() => { setChecking(p); }}>
      <span style="width:40px"><${Sleeve} p=${p}/></span><span><div class="row-title">${cleanName(p.name)}</div><div class="row-sub">${p.number || p.setCode} · ${shortRarity(p.rarity)}</div></span>
      <span class="row-end num">${money(priceOf(p)?.m)}</span></button>`)}</div>` : null}
    <section class="section-h"><h2>Want list</h2><span class="hint">${wants.length ? plural(wants.length, "card") : ""}</span></section>
    ${wants.length ? html`<div class="rows">${wants.map(w => { const p = wp.get(w.pid); const pr = p && priceOf(p); return html`<div class="row" key=${w.id}>
      <a href=${"#/card/" + w.pid} style="width:44px;display:block"><${Sleeve} p=${p}/></a>
      <a href=${"#/card/" + w.pid} style="text-decoration:none;min-width:0"><div class="row-title">${p ? cleanName(p.name) : "…"}</div><div class="row-sub">${p ? p.number + " · " + shortRarity(p.rarity) : ""}</div></a>
      <span class="row-end"><div class="num">${money(pr && pr.m)}</div>${p ? html`<a class="hint" href=${tcgplayerUrl(p)} target="_blank" rel="noopener">Buy</a>` : null}
        <button class="hint" type="button" style="border:0;background:none;padding:4px 0 0 10px;text-decoration:underline" onClick=${() => toast("Taken off your want list", remove("wants", w.id))}>Remove</button></span></div>`; })}</div>`
      : html`<p class="hint">Add cards from their page with “Want it”.</p>`}
    <${MissingFromSets}/>
    ${checking ? html`<${DealSheet} p=${checking} onClose=${() => setChecking(null)}/>` : null}`;
}

// everything your master sets still need, cheapest first
function MissingFromSets() {
  const store = useDb();
  const lists = store.lists;
  return lists.length ? html`<section class="section-h"><h2>Missing from your master sets</h2></section>${lists.map(l => html`<${MissingOne} key=${l.id} list=${l}/>`)}` : null;
}
function MissingOne({list}) {
  const store = useDb();
  const cards = useChecklist(list);
  const owned = useMemo(() => new Set(store.items.filter(x => !x.stock).map(x => x.pid)), [store.items]);
  const [open, setOpen] = useState(false);
  if (!cards) return null;
  const need = cards.filter(p => !owned.has(p.id)).map(p => ({p, pr: priceOf(p)})).sort((a, b) => (a.pr?.m ?? 1e9) - (b.pr?.m ?? 1e9));
  if (!need.length) return null;
  const total = need.reduce((t, x) => t + (x.pr?.m || 0), 0);
  const shown = open ? need : need.slice(0, 5);
  return html`<div style="margin:0 0 18px"><div class="hint" style="margin:0 0 8px"><b style="color:var(--ink)">${list.name}</b>: ${plural(need.length, "card")}, about ${moneyBig(total)}</div>
    <div class="rows">${shown.map(({p, pr}) => html`<div class="row" key=${p.id}>
      <a href=${"#/card/" + p.id} style="width:40px;display:block"><${Sleeve} p=${p}/></a>
      <a href=${"#/card/" + p.id} style="text-decoration:none;min-width:0"><div class="row-title">${cleanName(p.name)}</div><div class="row-sub">${p.number} · ${shortRarity(p.rarity)}</div></a>
      <span class="row-end"><div class="num">${money(pr && pr.m)}</div><a class="hint" href=${tcgplayerUrl(p)} target="_blank" rel="noopener">Buy</a></span></div>`)}</div>
    ${need.length > 5 ? html`<button class="btn btn-quiet" style="margin-top:8px" type="button" onClick=${() => setOpen(!open)}>${open ? "Show fewer" : "Show all " + need.length}</button>` : null}</div>`;
}

// at a show: their price against TCGplayer's, for the edition and condition in front of you; bought it? straight in
function DealSheet({p, onClose}) {
  const eds = editionsOf(p);
  const [ed, setEd] = useState(eds[0] || "");
  const [cond, setCond] = useState("NM");
  const [ask, setAsk] = useState("");
  const pr = priceOf(p, ed), f = condFactor(cond);
  const v = verdict(+ask, pr ? round2(pr.m * f) : null, pr && pr.low != null ? round2(pr.low * f) : null);
  const bought = () => {
    const undo = put("items", {id: uid(), pid: p.id, ed, cond, qty: 1, paid: +ask > 0 ? round2(+ask) : null, place: "", stock: false, note: "", added: new Date().toISOString()});
    const w = db.wants.find(x => x.pid === p.id);
    const undo2 = w ? remove("wants", w.id) : null;
    toast("Added " + cleanName(p.name) + (+ask > 0 ? " at " + money(+ask) : ""), () => { undo(); if (undo2) undo2(); });
    onClose();
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="dealTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="dealTitle">${cleanName(p.name)}</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div style="display:grid;grid-template-columns:88px minmax(0,1fr);gap:16px;align-items:center;margin-bottom:16px">
        <${Sleeve} p=${p} eager/><div><div class="num">${p.number}</div><div class="hint">${p.rarity}</div>
        <div class="num" style="font:800 1.7rem/1 var(--cond);margin-top:8px">${money(pr ? pr.m * f : null)}</div><div class="hint">Market for ${cond === "NM" ? "near mint" : "this condition"}</div></div></div>
      ${eds.length > 1 ? html`<div class="field"><span>Edition</span><div class="seg">${eds.map(e => html`<button type="button" class="chip" aria-pressed=${ed === e} onClick=${() => setEd(e)}>${e}</button>`)}</div></div>` : null}
      <div class="field"><span>Condition</span><div class="seg">${CONDITIONS.map(([k, l]) => html`<button type="button" class="chip" title=${l} aria-pressed=${cond === k} onClick=${() => setCond(k)}>${k}</button>`)}</div></div>
      <label class="field"><span>Their price</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$" value=${ask} onInput=${e => setAsk(e.target.value)} autofocus/></label>
      ${v ? html`<p class=${"verdict verdict-" + v.k} role="status">${v.t}</p>` : null}
      <button class="btn btn-ink btn-block" type="button" onClick=${bought}>I bought it${+ask > 0 ? " for " + money(+ask) : ""}</button>
    </div>`;
}
