// Trade mode: swapping cards with someone (at a show, at locals). Your side: cards picked from your collection (or the
// shop's stock), how many of each. Their side: cards found by name or code (or the camera), each one's edition,
// condition and how many. Cash either way, if any. As you go, what each side is worth at today's prices and whether the
// trade is fair. Made: your cards go out of your collection, theirs come in (into the collection or the shop's stock,
// where you say), each of theirs marked as costing its share of what you gave (your cards at their value, plus cash),
// and the trade is kept (#/trades) with what both sides were worth that day. Undone in one tap. The trade in progress
// is kept on this device until then.
import {html, useState, useEffect, useRef, useMemo, Icon, Sleeve, money, moneyBig, plural, cleanName, labelOf, toast, uid, round2, today, fmtDate, signed} from "../ui.js";
import {db, useDb, put, remove} from "../store.js";
import {search, useProducts, useDataInfo, priceOf, editionsOf, condFactor, copyValue, condName, CONDITIONS} from "../data.js";
import {PlacePicker} from "./add.js";
import {back} from "../nav.js";
import {CameraSheet} from "./camera.js";
import {marketOf, shareOut} from "./show.js";

const KEY = "cvn.trade";
const blank = () => ({give: [], get: [], cashOut: "", cashIn: ""});
const readTrade = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); return v && Array.isArray(v.give) && Array.isArray(v.get) ? Object.assign(blank(), v) : blank(); } catch (e) { return blank(); } };
const keepTrade = t => { try { localStorage.setItem(KEY, JSON.stringify(t)); } catch (e) { /* (storage off: this visit only) */ } };
const cash = v => Math.max(0, round2(+v || 0));
// a copy of yours onto your side of the trade in progress (from a card's quick actions): one more of it, up to all you have
export function addToTrade(c) {
  const t = readTrade(), at = t.give.find(l => l.item === c.id);
  keepTrade(Object.assign({}, t, {give: at ? t.give.map(l => l === at ? Object.assign({}, l, {qty: Math.min(c.qty, l.qty + 1)}) : l) : t.give.concat({k: uid(), item: c.id, qty: 1})}));
}
// how fair it is: within a dollar, or 2%, is even
export function verdict(give, get) {
  const d = round2(get - give), base = Math.max(give, get);
  if (Math.abs(d) < 1 || (base && Math.abs(d) / base < 0.02)) return {d, word: "An even trade", cls: ""};
  const pct = base ? Math.round(100 * Math.abs(d) / Math.min(give || base, get || base)) : 0;
  return d > 0 ? {d, word: "You're up " + money(d) + (give ? " (" + pct + "% more)" : ""), cls: "gain"}
    : {d, word: "You're giving " + money(-d) + " more", cls: "loss"};
}

export function TradeScreen() {
  const store = useDb();
  const info = useDataInfo();
  const [t, setT] = useState(readTrade);
  const [picking, setPicking] = useState(false);
  const [text, setText] = useState("");
  const [res, setRes] = useState([]);
  const [cam, setCam] = useState(false);
  const [making, setMaking] = useState(false);
  const input = useRef(null);
  const save = n => { setT(n); keepTrade(n); };
  useEffect(() => {
    const q = text.trim();
    if (!q) { setRes([]); return; }
    let live = true;
    const k = setTimeout(() => search(q, {limit: 8}).then(r => { if (live) setRes(r.items); }), 120);
    return () => { live = false; clearTimeout(k); };
  }, [text, info.ready]);
  // your side: each line a copy of yours (as it is now; one gone since is dropped)
  const copies = new Map(store.items.map(x => [x.id, x]));
  const prods = useProducts(t.give.map(l => (copies.get(l.item) || {}).pid).filter(Boolean).concat(t.get.map(l => l.pid)));
  const give = t.give.map(l => { const c = copies.get(l.item), p = c ? prods.get(c.pid) || null : null, each = c && p ? copyValue(c, p) : null;
    return c ? Object.assign({}, l, {c, p, qty: Math.min(l.qty, c.qty), each}) : null; }).filter(Boolean);
  const get = t.get.map(l => { const p = prods.get(l.pid) || null; return Object.assign({}, l, {p, each: marketOf(p, l)}); });
  const gave = round2(give.reduce((s, l) => s + (l.each || 0) * l.qty, 0) + cash(t.cashOut));
  const got = round2(get.reduce((s, l) => s + (l.each || 0) * l.qty, 0) + cash(t.cashIn));
  const v = verdict(gave, got);
  const unpriced = give.filter(l => l.p && l.each == null).length + get.filter(l => l.p && l.each == null).length;
  const addMine = c => {
    const at = t.give.find(l => l.item === c.id);
    save(Object.assign({}, t, {give: at ? t.give.map(l => l === at ? Object.assign({}, l, {qty: Math.min(c.qty, l.qty + 1)}) : l) : t.give.concat({k: uid(), item: c.id, qty: 1})}));
  };
  const addTheirs = (p, quiet) => {
    const ed = editionsOf(p)[0] || "", same = t.get.find(l => l.pid === p.id && l.ed === ed && l.cond === "NM");
    save(Object.assign({}, t, {get: same ? t.get.map(l => l === same ? Object.assign({}, l, {qty: l.qty + 1}) : l) : t.get.concat({k: uid(), pid: p.id, ed, cond: "NM", qty: 1})}));
    if (quiet) return;
    toast("Their side: " + cleanName(p.name));
    setText("");
    if (input.current) input.current.focus();
  };
  const changeGive = (k, ch) => save(Object.assign({}, t, {give: t.give.map(l => l.k === k ? Object.assign({}, l, ch) : l)}));
  const dropGive = k => save(Object.assign({}, t, {give: t.give.filter(l => l.k !== k)}));
  const changeGet = (k, ch) => save(Object.assign({}, t, {get: t.get.map(l => l.k === k ? Object.assign({}, l, ch) : l)}));
  const dropGet = k => save(Object.assign({}, t, {get: t.get.filter(l => l.k !== k)}));
  const nGive = give.reduce((s, l) => s + l.qty, 0), nGet = get.reduce((s, l) => s + l.qty, 0);
  const clear = () => { const was = t; save(blank()); toast("Trade cleared", () => save(was)); };
  return html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("shop")} aria-label="Back"><${Icon} name="back"/></button><h1>Trade</h1>
      <a class="icon-btn" href="#/trades" aria-label="Your trades"><${Icon} name="list"/></a></header>
    <div class="trade-sides">
      <section class="trade-side" aria-label="You give">
        <div class="section-h"><h2>You give</h2><span class="hint">${nGive ? plural(nGive, "card") + " · " + money(round2(gave - cash(t.cashOut))) : "From your cards"}</span></div>
        ${give.length ? html`<div class="rows">${give.map(l => html`<${GiveLine} key=${l.k} l=${l} onChange=${ch => changeGive(l.k, ch)} onDrop=${() => dropGive(l.k)}/>`)}</div>` : null}
        <button class="btn trade-add" type="button" onClick=${() => setPicking(true)}><${Icon} name="plus"/>Add from your cards</button>
        <label class="field trade-cash"><span>Cash you add ($)</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0" aria-label="Cash you add"
          value=${t.cashOut} onInput=${e => save(Object.assign({}, t, {cashOut: e.target.value}))}/></label>
      </section>
      <section class="trade-side" aria-label="You get">
        <div class="section-h"><h2>You get</h2><span class="hint">${nGet ? plural(nGet, "card") + " · " + money(round2(got - cash(t.cashIn))) : "Their cards"}</span></div>
        ${get.length ? html`<div class="rows">${get.map(l => html`<${GetLine} key=${l.k} l=${l} onChange=${ch => changeGet(l.k, ch)} onDrop=${() => dropGet(l.k)}/>`)}</div>` : null}
        <div class="search search-with-cam trade-search"><${Icon} name="search"/>
          <input ref=${input} class="input" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false"
            placeholder="Their card's name or code" aria-label="Find their card" value=${text} onInput=${e => setText(e.target.value)}/>
          <button class="icon-btn search-cam" type="button" aria-label="Read their card's code with the camera" onClick=${() => setCam(true)}><${Icon} name="camera"/></button></div>
        ${text.trim() ? html`<div class="rows show-results">${res.length ? res.map(p => { const pr = priceOf(p); return html`<button type="button" class="row show-result" key=${p.id} onClick=${() => addTheirs(p)}>
            <span class="show-thumb"><${Sleeve} p=${p}/></span>
            <span><div class="row-title">${cleanName(p.name)}</div><div class="row-sub">${[p.number || p.setCode, labelOf(p)].filter(Boolean).join(" · ")}</div></span>
            <span class="row-end"><div class="num">${pr ? money(pr.m) : "–"}</div></span></button>`; })
          : html`<p class="hint" style="padding:12px 14px">${info.ready ? "Nothing matches yet." : "Loading the card list…"}</p>`}</div>` : null}
        <label class="field trade-cash"><span>Cash they add ($)</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0" aria-label="Cash they add"
          value=${t.cashIn} onInput=${e => save(Object.assign({}, t, {cashIn: e.target.value}))}/></label>
      </section>
    </div>
    ${nGive || nGet || cash(t.cashOut) || cash(t.cashIn) ? html`<div class="trade-total" aria-live="polite">
      <div><span class="hint">You give</span><b class="num">${moneyBig(gave)}</b></div>
      <div class="trade-scale" aria-hidden="true"><i style=${"width:" + (gave + got ? 100 * gave / (gave + got) : 50) + "%"}></i></div>
      <div style="text-align:right"><span class="hint">You get</span><b class="num">${moneyBig(got)}</b></div>
      <p class=${"trade-verdict " + v.cls}>${v.word}</p>
      ${unpriced ? html`<p class="hint trade-unpriced">${plural(unpriced, "card")} with no price yet: not counted.</p>` : null}
      <div class="btn-row"><button class="btn btn-ink" type="button" disabled=${!nGive && !nGet} onClick=${() => setMaking(true)}>Make the trade</button>
        <button class="btn btn-quiet" type="button" onClick=${clear}>Clear</button></div></div>`
    : html`<p class="hint">Add the cards you're giving from your collection, and find the ones you're getting. Card Vault adds up both sides at today's prices as you go.</p>`}
    ${picking ? html`<${PickMine} chosen=${t.give} onPick=${addMine} onClose=${() => setPicking(false)}/>` : null}
    ${cam ? html`<${CameraSheet} title="Their side" keepOpen onPick=${p => addTheirs(p, true)} onClose=${() => setCam(false)}/>` : null}
    ${making ? html`<${MakeSheet} give=${give} get=${get} cashOut=${cash(t.cashOut)} cashIn=${cash(t.cashIn)} gave=${gave} got=${got}
      onClose=${() => setMaking(false)} onDone=${() => { save(blank()); setMaking(false); }}/>` : null}`;
}

const copyWords = c => c.grade ? c.grade.co + " " + c.grade.g : [(c.ed || ""), condName(c.cond)].filter(Boolean).join(", ");
function GiveLine({l, onChange, onDrop}) {
  return html`<div class="row show-line">
    <span class="show-thumb">${l.p ? html`<${Sleeve} p=${l.p}/>` : html`<div class="sleeve"></div>`}</span>
    <span class="show-line-main"><div class="row-title">${l.p ? cleanName(l.p.name) : "…"}</div>
      <div class="row-sub">${[l.c.print || (l.p && l.p.number), copyWords(l.c), l.c.stock ? "from the shop" : l.c.place].filter(Boolean).join(" · ")}</div>
      ${l.c.qty > 1 ? html`<div class="show-line-controls"><div class="stepper stepper-s">
        <button type="button" aria-label="One fewer" onClick=${() => l.qty > 1 ? onChange({qty: l.qty - 1}) : onDrop()}>−</button><output aria-live="polite">${l.qty}</output>
        <button type="button" aria-label="One more" disabled=${l.qty >= l.c.qty} onClick=${() => onChange({qty: l.qty + 1})}>+</button></div><span class="hint">of ${l.c.qty}</span></div>` : null}</span>
    <span class="row-end"><div class="num">${l.each == null ? "–" : money(l.each * l.qty)}</div>
      <button class="icon-btn show-drop" type="button" aria-label=${"Take " + (l.p ? cleanName(l.p.name) : "it") + " off your side"} onClick=${onDrop}><${Icon} name="close"/></button></span></div>`;
}
function GetLine({l, onChange, onDrop}) {
  const eds = l.p ? editionsOf(l.p) : [];
  return html`<div class="row show-line">
    <span class="show-thumb">${l.p ? html`<${Sleeve} p=${l.p}/>` : html`<div class="sleeve"></div>`}</span>
    <span class="show-line-main"><div class="row-title">${l.p ? cleanName(l.p.name) : "…"}</div>
      <div class="row-sub">${l.p ? [l.p.number || l.p.setCode, labelOf(l.p)].filter(Boolean).join(" · ") : ""}</div>
      <div class="show-line-controls">
        ${eds.length > 1 ? html`<select class="input input-s" aria-label="Edition" value=${l.ed} onChange=${e => onChange({ed: e.target.value})}>${eds.map(e => html`<option value=${e}>${e}</option>`)}</select>` : null}
        <select class="input input-s" aria-label="Condition" value=${l.cond} onChange=${e => onChange({cond: e.target.value})}>${CONDITIONS.map(([k]) => html`<option value=${k}>${k}</option>`)}</select>
        <div class="stepper stepper-s"><button type="button" aria-label="One fewer" onClick=${() => l.qty > 1 ? onChange({qty: l.qty - 1}) : onDrop()}>−</button><output aria-live="polite">${l.qty}</output>
          <button type="button" aria-label="One more" onClick=${() => onChange({qty: l.qty + 1})}>+</button></div></div></span>
    <span class="row-end"><div class="num">${l.each == null ? "–" : money(l.each * l.qty)}</div>
      <button class="icon-btn show-drop" type="button" aria-label=${"Take " + (l.p ? cleanName(l.p.name) : "it") + " off their side"} onClick=${onDrop}><${Icon} name="close"/></button></span></div>`;
}

// your cards to trade: find one by name, number or place; tap it to put a copy on your side (again for another)
function PickMine({chosen, onPick, onClose}) {
  const store = useDb();
  const [q, setQ] = useState("");
  useEffect(() => { const k = e => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  const mine = store.items.filter(x => !x.grading && x.qty > 0);
  const prods = useProducts(mine.map(x => x.pid));
  const ws = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = mine.map(c => ({c, p: prods.get(c.pid)})).filter(({c, p}) => p && ws.every(w => [cleanName(p.name), p.number, c.print, c.place, c.stock ? "shop" : ""].join(" ").toLowerCase().includes(w)))
    .map(x => Object.assign(x, {v: copyValue(x.c, x.p)})).sort((a, b) => (b.v ?? -1) - (a.v ?? -1)).slice(0, 80);
  const inTrade = new Map(chosen.map(l => [l.item, l.qty]));
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet trade-pick" role="dialog" aria-modal="true" aria-labelledby="pickMineTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="pickMineTitle">Your cards</h2><button class="btn btn-ink" type="button" onClick=${onClose}>Done</button></div>
      <div class="search" style="margin:0 0 12px"><${Icon} name="search"/><input class="input" type="search" autocomplete="off" spellcheck="false" placeholder="Name, card number or place"
        aria-label="Find in your cards" value=${q} onInput=${e => setQ(e.target.value)}/></div>
      ${list.length ? html`<div class="rows">${list.map(({c, p, v}) => { const n = inTrade.get(c.id) || 0; return html`<button type="button" class="row show-result" key=${c.id} disabled=${n >= c.qty} onClick=${() => onPick(c)}
          aria-label=${"Trade " + cleanName(p.name) + (c.place ? ", in " + c.place : "") + (n ? ", " + n + " on your side" : "")}>
        <span class="show-thumb"><${Sleeve} p=${p} qty=${c.qty}/></span>
        <span><div class="row-title">${cleanName(p.name)}</div><div class="row-sub">${[c.print || p.number, copyWords(c), c.stock ? "in the shop" : c.place || "no place"].filter(Boolean).join(" · ")}</div></span>
        <span class="row-end"><div class="num">${money(v)}</div>${n ? html`<div class="hint trade-in">${n} of ${c.qty} on your side</div>` : null}</span></button>`; })}</div>`
        : html`<p class="hint">${mine.length ? "None of your cards match." : "You don't have any cards to trade yet."}</p>`}
    </div>`;
}

// making it: where theirs go; each of theirs costs its share of what you gave
function MakeSheet({give, get, cashOut, cashIn, gave, got, onClose, onDone}) {
  const store = useDb();
  const [shop, setShop] = useState(false);
  const [place, setPlace] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => { const k = e => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  const theirs = get.filter(l => l.p), cost = Math.max(0, round2(gave - cashIn));
  const each = useMemo(() => theirs.length ? shareOut(theirs.map(l => ({m: l.each || 0, qty: l.qty})), cost) : [], [get, cost]);
  const make = () => {
    const undos = [], now = new Date().toISOString(), day = today();
    // (yours out: each copy as it is now)
    for (const l of give) {
      const c = db.items.find(x => x.id === l.c.id);
      if (!c) continue;
      const n = Math.min(l.qty, c.qty);
      undos.push(n >= c.qty ? remove("items", c.id) : put("items", Object.assign({}, c, {qty: c.qty - n})));
    }
    // (theirs in)
    const recs = theirs.map((l, i) => ({id: uid(), pid: l.pid, ed: l.ed, cond: l.cond, qty: l.qty, paid: each[i], place: place.trim(), stock: shop, note: "Traded for, " + fmtDate(day), added: now}));
    if (recs.length) undos.push(put("items", recs));
    const rec = {id: uid(), date: day, note: note.trim(), cashOut, cashIn, gave, got,
      give: give.map(l => ({pid: l.c.pid, name: l.p ? cleanName(l.p.name) : "", ed: l.c.ed || "", cond: l.c.cond, qty: l.qty, value: l.each, paid: l.c.paid ?? null, place: l.c.stock ? "the shop" : l.c.place || ""})),
      get: theirs.map((l, i) => ({pid: l.pid, name: cleanName(l.p.name), ed: l.ed, cond: l.cond, qty: l.qty, value: l.each, cost: each[i], item: recs[i].id}))};
    undos.push(put("trades", rec));
    toast("Trade made: " + plural(give.reduce((s, l) => s + l.qty, 0), "card") + " out, " + plural(theirs.reduce((s, l) => s + l.qty, 0), "card") + " in", () => undos.reverse().forEach(u => u()));
    onDone();
  };
  const v = verdict(gave, got);
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="makeTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="makeTitle">Make the trade</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <p class="hint" style="margin-top:0">You give ${moneyBig(gave)}, you get ${moneyBig(got)}. <b class=${v.cls}>${v.word}.</b></p>
      ${theirs.length ? html`<div class="field"><span>Their cards go into</span><div class="seg" role="group" aria-label="Their cards go into">
          <button type="button" class="chip" aria-pressed=${!shop} onClick=${() => setShop(false)}>Your collection</button>
          <button type="button" class="chip" aria-pressed=${shop} onClick=${() => setShop(true)}>The shop's stock</button></div></div>
        <${PlacePicker} value=${place} onChange=${setPlace} label="Where they're kept (optional)" placeholder="Like Trade binder"/>
        <div class="rows show-shares">${theirs.map((l, i) => html`<div class="row" key=${l.k}><span><div class="row-title">${cleanName(l.p.name)}${l.qty > 1 ? " ×" + l.qty : ""}</div>
          <div class="row-sub">${[l.p.number, l.ed, l.cond].filter(Boolean).join(" · ")}</div></span><span class="row-end"><div class="num">${money(each[i])}</div><div class="hint">cost each</div></span></div>`)}</div>
        <p class="hint" style="margin:-6px 0 14px">Each of their cards is marked as costing its share of what you gave (your cards at today's value${cashOut ? ", plus your cash" : ""}${cashIn ? ", less their cash" : ""}).</p>` : null}
      <label class="field"><span>A note (optional)</span><input class="input" type="text" placeholder="Like: at locals" aria-label="A note about the trade" value=${note} onInput=${e => setNote(e.target.value)}/></label>
      <button class="btn btn-ink btn-block" type="button" onClick=${make}>Make the trade</button>
    </div>`;
}

// ---------- your trades, newest first: what went each way and what both sides were worth that day ----------
export function TradesScreen() {
  const store = useDb();
  const [open, setOpen] = useState(null);
  const list = store.trades.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.mod || 0) - (a.mod || 0));
  const net = round2(list.reduce((s, x) => s + (x.got || 0) - (x.gave || 0), 0));
  const count = side => (side || []).reduce((s, l) => s + l.qty, 0);
  const shown = list.find(x => x.id === open);
  return html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("trade")} aria-label="Back"><${Icon} name="back"/></button><h1>Your trades</h1></header>
    ${list.length ? html`<div class="facts" style="margin-top:4px">
        <div class="fact"><b>${list.length}</b><span>${list.length === 1 ? "Trade" : "Trades"}</span></div>
        <div class="fact"><b class=${net > 0 ? "gain" : net < 0 ? "loss" : ""}>${net ? signed(net) : money(0)}</b><span>Up or down, by that day's prices</span></div></div>
      <div class="rows">${list.map(x => { const v = verdict(x.gave || 0, x.got || 0); return html`<button type="button" class="row" key=${x.id} onClick=${() => setOpen(x.id)}>
        <span class="code">${fmtDate(x.date)}</span>
        <span><div class="row-title">Gave ${plural(count(x.give), "card")}${x.cashOut ? " and " + money(x.cashOut) : ""}, got ${plural(count(x.get), "card")}${x.cashIn ? " and " + money(x.cashIn) : ""}</div>
          <div class="row-sub">${[money(x.gave) + " for " + money(x.got), x.note].filter(Boolean).join(" · ")}</div></span>
        <span class=${"row-end num " + v.cls}>${Math.abs(v.d) >= 0.01 ? signed(v.d) : "Even"}</span></button>`; })}</div>`
    : html`<div class="empty" style="padding:24px 8px"><p>Trades you make are kept here, with what both sides were worth that day.</p><a class="btn btn-ink" href="#/trade"><${Icon} name="trade"/>Start a trade</a></div>`}
    ${shown ? html`<${TradeSheet} x=${shown} onClose=${() => setOpen(null)}/>` : null}`;
}
function TradeSheet({x, onClose}) {
  useEffect(() => { const k = e => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  const prods = useProducts((x.give || []).concat(x.get || []).map(l => l.pid));
  const side = (title, lines, money_, key) => html`<div class="section-h"><h2>${title}</h2><span class="hint">${money(money_)}</span></div>
    <div class="rows">${(lines || []).map((l, i) => { const p = prods.get(l.pid); return html`<a class="row show-result" key=${key + i} href=${"#/card/" + l.pid}>
      <span class="show-thumb"><${Sleeve} p=${p || null}/></span>
      <span><div class="row-title">${l.name || (p ? cleanName(p.name) : "A card")}${l.qty > 1 ? " ×" + l.qty : ""}</div><div class="row-sub">${[p && p.number, l.ed, l.cond].filter(Boolean).join(" · ")}</div></span>
      <span class="row-end num">${l.value == null ? "–" : money(l.value * l.qty)}</span></a>`; })}</div>`;
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="tradeTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="tradeTitle">Trade, ${fmtDate(x.date)}</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      ${x.note ? html`<p class="hint" style="margin-top:0">${x.note}</p>` : null}
      ${side("You gave", x.give, x.gave, "g")}${x.cashOut ? html`<p class="hint">Plus ${money(x.cashOut)} in cash.</p>` : null}
      ${side("You got", x.get, x.got, "t")}${x.cashIn ? html`<p class="hint">Plus ${money(x.cashIn)} in cash.</p>` : null}
    </div>`;
}
