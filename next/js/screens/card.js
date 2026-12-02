// A card's page, as a graded slab: the label (name, code, rarity, condition), the card, its price and how it has moved,
// your copies of it, and its other printings.
import {html, useState, useEffect, Icon, Sleeve, Spark, money, signed, plural, cleanName, shortRarity, foilOf, toast, uid, tcgplayerUrl, round2, fmtDate} from "../ui.js";
import {useDb, put, remove} from "../store.js";
import {useProducts, priceOf, editionsOf, printings, condName, condFactor, CONDITIONS} from "../data.js";
import {back, go} from "../nav.js";
import {AddSheet} from "./add.js";

export function CardScreen({id, item}) {
  const db = useDb();
  const products = useProducts([id]);
  const p = products.get(id);
  const copies = db.items.filter(x => x.pid === id);
  const copy = copies.find(x => x.id === item) || copies[0] || null;
  const [ed, setEd] = useState(null);
  const [adding, setAdding] = useState(false);   // (false, "mine" or "shop")
  const [editing, setEditing] = useState(null);
  const [others, setOthers] = useState([]);
  useEffect(() => { let live = true; setOthers([]); printings(id).then(l => live && setOthers(l.filter(x => x.id !== id))); return () => { live = false; }; }, [id]);
  const head = html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("cards")} aria-label="Back"><${Icon} name="back"/></button>
    <h1>${p ? p.setName : ""}</h1></header>`;
  if (!p) return head;
  const eds = editionsOf(p), showEd = ed || (copy && copy.ed) || eds[0];
  const pr = priceOf(p, showEd);
  const foil = foilOf(p.rarity);
  const wanted = db.wants.find(w => w.pid === id);
  const change = (then) => pr && then != null && pr.m != null ? pr.m - then : null;
  // (what it was then, and how far it has come since)
  const fact = (label, then) => { const c = change(then); return html`<div class="fact"><b>${money(then)}</b><span>${label}</span>${c != null && Math.abs(c) >= 0.01 ? html`<span class=${"fact-change " + (c > 0 ? "gain" : "loss")}>${signed(c)} since</span>` : null}</div>`; };
  return html`${head}
    <div class="slab">
      <div class="slab-case">
        <div class=${"slab-label" + (foil ? " foil-" + foil : "")}>
          <div class="slab-name">${cleanName(p.name)}</div>
          <div class="slab-grade">${copy ? copy.cond : p.kind === "sealed" ? "Sealed" : "NM"}<small>${copy ? condName(copy.cond) : "Market"}</small></div>
          <div class="slab-code">${[p.number || p.setCode, p.rarity, showEd].filter(Boolean).join(" · ")}</div>
        </div>
        <${Sleeve} p=${p} size="big" eager/>
      </div>
      <div>
        <p class="price-big">${money(pr && pr.m)}</p>
        <p class="hint" style="margin:6px 0 0">${pr ? "TCGplayer market price, " + pr.ed + (copy && copy.cond !== "NM" ? ". Your " + condName(copy.cond).toLowerCase() + " copy: about " + money(pr.m * condFactor(copy.cond)) : "") : "TCGplayer has no price for this yet."}</p>
        ${eds.length > 1 ? html`<div class="seg" style="margin-top:14px">${eds.map(e => html`<button type="button" class="chip" aria-pressed=${showEd === e} onClick=${() => setEd(e)}>${e}</button>`)}</div>` : null}
        ${pr ? html`<div class="facts facts-4">
          <div class="fact"><b>${money(pr.low)}</b><span>Lowest listing</span></div>
          ${fact("Yesterday", pr.d1)}${fact("A week ago", pr.d7)}${fact("A month ago", pr.d30)}
        </div>
        <${Spark} cls="chart" points=${[pr.d30, pr.d7, pr.d1, pr.m]} label="Price over the last month"/>
        <div class="chart-ends hint"><span>A month ago</span><span>Today</span></div>` : null}
        <div class="btn-row">
          <button class="btn btn-ink" type="button" onClick=${() => setAdding("mine")}><${Icon} name="plus"/>${copies.some(c => !c.stock) ? "Add another" : "Add to collection"}</button>
          <button class="btn" type="button" onClick=${() => setAdding("shop")}>Add to shop stock</button>
          ${wanted ? html`<a class="btn" href="#/hunt">On your want list</a>`
            : html`<button class="btn" type="button" onClick=${() => toast("Added to your want list", put("wants", {id: uid(), pid: id, target: null, note: "", added: new Date().toISOString()}))}>Want it</button>`}
          <a class="btn btn-quiet" href=${tcgplayerUrl(p)} target="_blank" rel="noopener"><${Icon} name="link"/>TCGplayer</a>
        </div>
        ${copies.length ? html`<div class="section-h"><h2>Your copies</h2><span class="hint">${plural(copies.reduce((t, c) => t + c.qty, 0), "card")}</span></div>
          <div class="rows">${copies.map(c => html`<button type="button" class="row" onClick=${() => setEditing(c)}>
            <span class="code">×${c.qty}</span>
            <span><div class="row-title">${c.ed || "Any edition"}, ${condName(c.cond)}</div><div class="row-sub">${[c.stock ? "For sale in the shop" : c.place || "No place set", c.paid != null ? "paid " + money(c.paid) + " each" : ""].filter(Boolean).join(" · ")}</div></span>
            <span class="row-end num">${money(priceOf(p, c.ed) ? priceOf(p, c.ed).m * condFactor(c.cond) * c.qty : null)}</span></button>`)}</div>` : null}
      </div>
    </div>
    ${others.length ? html`<div class="section-h"><h2>Other printings</h2><span class="hint">${plural(others.length, "printing")}</span></div>
      <div class="cards" style="--cols:var(--add-cols,3)">${others.slice(0, 30).map(o => html`<a class="tile" key=${o.id} href=${"#/card/" + o.id}>
        <${Sleeve} p=${o} qty=${0}/>
        <div class="tile-meta"><div class="tile-name">${o.number || o.setCode}</div><div class="tile-sub">${shortRarity(o.rarity)}</div><div class="tile-price">${money(priceOf(o)?.m)}</div></div></a>`)}</div>` : null}
    ${adding ? html`<${AddSheet} p=${p} forShop=${adding === "shop"} onClose=${() => setAdding(false)}/>` : null}
    ${editing ? html`<${EditSheet} p=${p} c=${editing} onClose=${() => setEditing(null)}/>` : null}`;
}

// changing a copy: how many, condition, edition, place, price paid; into the shop or out of the collection
function EditSheet({p, c, onClose}) {
  const [qty, setQty] = useState(c.qty), [cond, setCond] = useState(c.cond), [ed, setEd] = useState(c.ed);
  const [place, setPlace] = useState(c.place || ""), [paid, setPaid] = useState(c.paid == null ? "" : String(c.paid)), [stock, setStock] = useState(!!c.stock);
  const eds = editionsOf(p);
  const save = () => {
    toast("Saved", put("items", Object.assign({}, c, {qty, cond, ed, place: place.trim(), paid: paid === "" ? null : round2(+paid), stock})));
    onClose();
  };
  const drop = () => { toast("Removed " + plural(c.qty, "copy", "copies") + " of " + cleanName(p.name), remove("items", c.id)); onClose(); };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="editTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="editTitle">Your copy</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      ${eds.length > 1 ? html`<div class="field"><span>Edition</span><div class="seg">${eds.map(e => html`<button type="button" class="chip" aria-pressed=${ed === e} onClick=${() => setEd(e)}>${e}</button>`)}</div></div>` : null}
      <div class="field"><span>Condition</span><div class="seg">${CONDITIONS.map(([k, l]) => html`<button type="button" class="chip" aria-pressed=${cond === k} title=${l} onClick=${() => setCond(k)}>${k}</button>`)}</div></div>
      <div style="display:grid;grid-template-columns:auto minmax(0,1fr);gap:16px;align-items:end">
        <div class="field"><span>How many</span><div class="stepper"><button type="button" aria-label="One fewer" onClick=${() => setQty(Math.max(1, qty - 1))}>−</button><output>${qty}</output><button type="button" aria-label="One more" onClick=${() => setQty(qty + 1)}>+</button></div></div>
        <label class="field"><span>Paid each</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$" value=${paid} onInput=${e => setPaid(e.target.value)}/></label>
      </div>
      <label class="field"><span>Where it's kept</span><input class="input" value=${place} onInput=${e => setPlace(e.target.value)}/></label>
      <div class="field"><span>Whose</span><div class="seg"><button type="button" class="chip" aria-pressed=${!stock} onClick=${() => setStock(false)}>My collection</button><button type="button" class="chip" aria-pressed=${stock} onClick=${() => setStock(true)}>For sale in the shop</button></div></div>
      <div class="btn-row"><button class="btn btn-ink" type="button" onClick=${save}>Save</button><button class="btn btn-quiet" type="button" onClick=${drop}><${Icon} name="trash"/>Remove</button></div>
    </div>`;
}
