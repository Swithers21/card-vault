// Press and hold a card (anywhere it's drawn with data-hold="printing" or "printing:copy": your collection, a set's
// pockets, the shop's stock, your want list) for quick actions without leaving the list: add a copy, move copies, send
// some to the shop, want it (or not), get it graded, or open its page. On the PC, a right-click (or the keyboard's menu
// key) does the same. The tap that ends a hold doesn't also open the card.
import {html, useState, useEffect, Icon, Sleeve, money, plural, cleanName, shortRarity, toast, uid} from "./ui.js";
import {db, useDb, put, remove, setSetting} from "./store.js";
import {useProducts, priceOf, condName} from "./data.js";
import {go} from "./nav.js";
import {AddSheet} from "./screens/add.js";
import {MoveSheet} from "./screens/card.js";
import {toShop} from "./screens/spares.js";
import {addToTrade} from "./screens/trade.js";

const HOLD_MS = 450, SLOP = 10;
let show = null, shown = false;   // (the host's setter; whether the actions are up)
export const quickFor = (pid, copy) => { if (show && isFinite(+pid)) show({pid: +pid, copy: copy || null, k: Math.random()}); };
const holdOf = el => { const [pid, copy] = String(el.dataset.hold || "").split(":"); return [pid, copy]; };

let started = false;
export function startHold() {
  if (started) return;
  started = true;
  let timer = 0, soft = 0, el = null, x = 0, y = 0, fired = false;
  const clear = () => { clearTimeout(timer); clearTimeout(soft); if (el) el.classList.remove("holding"); el = null; };
  addEventListener("pointerdown", e => {
    fired = false;
    clear();
    if (e.button !== 0 || e.pointerType === "mouse" || !e.isPrimary) return;   // (the mouse: a right-click instead)
    const h = e.target.closest && e.target.closest("[data-hold]");
    if (!h) return;
    el = h; x = e.clientX; y = e.clientY;
    soft = setTimeout(() => el && el.classList.add("holding"), 120);
    timer = setTimeout(() => {
      if (!el) return;
      const [pid, copy] = holdOf(el);
      clear();
      fired = true;
      quickFor(pid, copy);
    }, HOLD_MS);
  }, {passive: true});
  addEventListener("pointermove", e => { if (el && Math.hypot(e.clientX - x, e.clientY - y) > SLOP) clear(); }, {passive: true});
  addEventListener("pointerup", clear, {passive: true});
  addEventListener("pointercancel", clear, {passive: true});
  addEventListener("scroll", clear, {passive: true, capture: true});
  addEventListener("click", e => { if (fired) { fired = false; e.preventDefault(); e.stopPropagation(); } }, true);
  // (Escape closes the actions; a sheet they opened closes itself)
  addEventListener("keydown", e => { if (e.key === "Escape" && shown && show) show(null); });
  addEventListener("contextmenu", e => {
    const h = e.target.closest && e.target.closest("[data-hold]");
    if (!h) return;
    e.preventDefault();
    if (fired) return;   // (a touch hold opened it already)
    clear();
    const [pid, copy] = holdOf(h);
    quickFor(pid, copy);
  });
}

export function QuickHost() {
  const [q, setQ] = useState(null);
  show = setQ;
  shown = !!q;
  useEffect(() => { const f = () => setQ(null); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return q ? html`<${QuickSheet} key=${q.k} pid=${q.pid} copy=${q.copy} onClose=${() => setQ(null)}/>` : null;
}

const copyWords = c => c.grade ? c.grade.co + " " + c.grade.g : (c.ed || "Any edition") + ", " + condName(c.cond);
function QuickSheet({pid, copy, onClose}) {
  const store = useDb();
  const p = useProducts([pid]).get(pid);
  const [mode, setMode] = useState(null);   // null (the actions), "add", "move" or "send"
  if (!p) return null;
  const copies = store.items.filter(x => x.pid === pid);
  const start = copies.find(c => c.id === copy) || null;
  const movable = copies.filter(c => !c.grading), sendable = copies.filter(c => !c.stock && !c.grading);
  if (mode === "add") return html`<${AddSheet} p=${p} forShop=${false} onClose=${onClose}/>`;
  if (mode === "move" && movable.length) return html`<${MoveSheet} p=${p} copies=${movable} start=${start} onClose=${onClose}/>`;
  if (mode === "send" && sendable.length) return html`<${SendSheet} p=${p} copies=${sendable} start=${start} onClose=${onClose}/>`;
  const wanted = store.wants.find(w => w.pid === pid);
  const raw = p.kind === "card" ? copies.find(c => (!start || c.id === start.id) && !c.grade && !c.grading && c.cond === "NM") || copies.find(c => !c.grade && !c.grading && c.cond === "NM") : null;
  const pr = priceOf(p, start ? start.ed : undefined);
  const mine = copies.filter(c => !c.stock).reduce((t, c) => t + c.qty, 0), forSale = copies.filter(c => c.stock).reduce((t, c) => t + c.qty, 0);
  const places = [...new Set(movable.map(c => c.stock ? "the shop" : (c.place || "").trim() || "no place"))];
  const name = cleanName(p.name);
  const want = () => { toast("Added " + name + " to your want list", put("wants", {id: uid(), pid, target: null, note: "", added: new Date().toISOString()})); onClose(); };
  const unwant = () => { toast("Took " + name + " off your want list", remove("wants", wanted.id)); onClose(); };
  const grade = () => { setSetting("gradingPlan", [...new Set((db.settings.gradingPlan || []).concat(raw.id))]); onClose(); go("insights/grading"); };
  const act = (icon, title, sub, onClick, cls) => html`<button type="button" class=${"row quick-act" + (cls ? " " + cls : "")} onClick=${onClick}>
    <${Icon} name=${icon}/><span><div class="row-title">${title}</div>${sub ? html`<div class="row-sub">${sub}</div>` : null}</span></button>`;
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet quick-sheet" role="dialog" aria-modal="true" aria-labelledby="quickTitle">
      <div class="grabber"></div>
      <div class="quick-head">
        <a class="quick-pic" href=${"#/card/" + pid + (start ? "?copy=" + start.id : "")} aria-label=${"Open " + name}><${Sleeve} p=${p}/></a>
        <div class="quick-words"><h2 id="quickTitle">${name}</h2>
          <div class="hint">${[p.number, shortRarity(p.rarity)].filter(Boolean).join(" · ")}</div>
          <div class="quick-price num">${money(pr && pr.m)}</div>
          <div class="hint">${mine || forSale ? [mine ? "You have " + mine : "", forSale ? plural(forSale, "copy", "copies") + " in the shop" : ""].filter(Boolean).join(", ") : "You don't have this one yet"}</div></div>
        <button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div class="rows quick-acts">
        ${act("plus", mine ? "Add another copy" : "Add to your collection", null, () => setMode("add"))}
        ${movable.length ? act("move", "Move", "Now in " + places.join(", "), () => setMode("move")) : null}
        ${sendable.length ? act("shop", "Send to the shop", "Into the shop's stock, to sell", () => setMode("send")) : null}
        ${movable.length ? act("trade", "Trade it", "Onto your side of a trade", () => { addToTrade(start && !start.grading ? start : movable[0]); onClose(); go("trade"); }) : null}
        ${wanted ? act("star", "Take off your want list", wanted.target != null ? "Your price " + money(wanted.target) : null, unwant)
          : act("star", "Want it", "Add it to your want list", want)}
        ${raw ? act("slab", "Get it graded", "Add it to your grading plan", grade) : null}
        <a class="row quick-act" href=${"#/card/" + pid + (start ? "?copy=" + start.id : "")}><${Icon} name="cards"/><span><div class="row-title">Open the card's page</div></span><${Icon} name="chevron"/></a>
      </div>
    </div>`;
}

// some of your copies into the shop's stock: which ones (if there's more than one kind) and how many
function SendSheet({p, copies, start, onClose}) {
  const [from, setFrom] = useState((copies.find(c => start && c.id === start.id) || copies[0]).id);
  const c = copies.find(x => x.id === from) || copies[0];
  const [n, setN] = useState(1);
  const pick = x => { setFrom(x.id); setN(Math.min(n, x.qty)); };
  const send = () => { toast("Sent " + plural(n, "copy", "copies") + " of " + cleanName(p.name) + " to the shop", toShop([{item: c, qty: n}])); onClose(); };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet send-sheet" role="dialog" aria-modal="true" aria-labelledby="sendTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="sendTitle">Send to the shop</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <p class="hint" style="margin-top:0">${cleanName(p.name)}${p.number ? " · " + p.number : ""}</p>
      ${copies.length > 1 ? html`<div class="field"><span>Which copies</span><div class="rows">${copies.map(x => html`<button type="button" class="row" key=${x.id} aria-pressed=${x.id === c.id} onClick=${() => pick(x)}>
          <span class="filter-tick" aria-hidden="true">${x.id === c.id ? "✓" : ""}</span>
          <span><div class="row-title">×${x.qty} · ${copyWords(x)}</div><div class="row-sub">${x.place || "No place set"}</div></span></button>`)}</div></div>`
        : html`<p class="hint">×${c.qty} · ${copyWords(c)} · in ${c.place || "no place"}</p>`}
      ${c.qty > 1 ? html`<div class="field"><span>How many to send</span><div class="stepper">
          <button type="button" aria-label="One fewer" disabled=${n <= 1} onClick=${() => setN(Math.max(1, n - 1))}>−</button><output aria-live="polite">${n}</output>
          <button type="button" aria-label="One more" disabled=${n >= c.qty} onClick=${() => setN(Math.min(c.qty, n + 1))}>+</button></div>
          <span class="hint">of ${c.qty}${n < c.qty ? "; " + plural(c.qty - n, "stays", "stay") + " in your collection" : ""}</span></div>` : null}
      <button class="btn btn-ink btn-block" type="button" onClick=${send}>Send ${plural(n, "copy", "copies")} to the shop</button>
    </div>`;
}
