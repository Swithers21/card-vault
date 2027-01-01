// Card Vault: the frame. Seven tabs (your cards, master sets, decks, the market, the hunt, the shop, and search) and the screens
// they open, by the address after # (so the phone's back gesture works): #/cards, #/card/123, #/add, #/sets, #/set/abc, #/hunt,
// #/shop, #/search. On a wide screen (the Duo unfolded, the PC) a card opened from a list shows beside it, the list still there.
import {html, render, useState, useEffect, useRef, Icon, Toasts, plural} from "./ui.js";
import {load, db, useDb, setSetting} from "./store.js";
import {useDataInfo} from "./data.js";
import {back} from "./nav.js";
import {pageTo, keepPageStill, trackSpots, arrived, takeSpot, returnTo} from "./scroll.js";
import {readLook, setLook, startLook} from "./looks.js";
import {AppearanceScreen, lookName} from "./screens/appearance.js";
import {startSync, signIn, turnOff, syncNow, useSync, autoSignIn, setAutoSignIn, turnedDown} from "./sync.js";
import {startPhotos} from "./photos.js";
import {CardsScreen} from "./screens/cards.js";
import {AddScreen} from "./screens/add.js";
import {CardScreen} from "./screens/card.js";
import {SetsScreen, SetScreen, NewSetScreen, useNewSets} from "./screens/sets.js";
import {HuntScreen, useDeals} from "./screens/hunt.js";
import {ShopScreen} from "./screens/shop.js";
import {MarketScreen, SetMarketScreen} from "./screens/market.js";
import {InsightsScreen} from "./screens/insights.js";
import {ScansScreen} from "./screens/scans.js";
import {OpeningScreen} from "./screens/opening.js";
import {SparesScreen} from "./screens/spares.js";
import {DecksScreen, DeckScreen} from "./screens/decks.js";
import {BuiltScreen, cents} from "./screens/builder.js";
import {aiKeyNow, looksLikeKey, setAiKey, dropAiKey, aiCredit, setAiCredit, aiBudget, aiModel, MODELS} from "./ai.js";
import {PrintScreen} from "./screens/placeholders.js";
import {ShowScreen} from "./screens/show.js";
import {WrappedScreen, wrappedYears} from "./screens/wrapped.js";
import {NEWS, NewsScreen} from "./news.js";
import {QuickHost, startHold} from "./quick.js";
import {SearchScreen} from "./screens/search.js";
import {TradeScreen, TradesScreen} from "./screens/trade.js";
import {ExportButton, exportAs, setExportAs, collectionFile, stockFile, wantsFile, tradesFile} from "./export.js";
import {syncOn} from "./sync.js";
import {AlertsSection, startAlerts} from "./alerts.js";
import {setBeside} from "./swipe.js";
import {pcKeyNow, setPcKey, pcSearch} from "./pricecharting.js";
import {COMPANIES} from "./grading.js";

const TABS = [["cards", "Cards"], ["sets", "Sets"], ["decks", "Decks"], ["market", "Market"], ["hunt", "Hunt"], ["shop", "Shop"], ["search", "Search"]];
const parse = (hash = location.hash) => {
  const [path, query] = String(hash || "").replace(/^#\/?/, "").split("?");
  const [page, a, b] = (path || "cards").split("/").map(decodeURIComponent);
  return {page, a, b, q: new URLSearchParams(query || "")};
};
// which tab a screen belongs to
const TAB_OF = {cards: "cards", card: "cards", add: "cards", settings: "cards", appearance: "cards", scans: "cards", insights: "cards", open: "cards", spares: "shop", sets: "sets", set: "sets", "new-set": "sets", hunt: "hunt", shop: "shop", market: "market", decks: "decks", deck: "decks", built: "decks", print: "sets", show: "shop", wrapped: "cards", news: "cards", search: "search", trade: "shop", trades: "shop"};

// ---------- a card beside its list (a wide screen) ----------
// The list a card was opened from (its address), while cards are opened from it; what opens beside it (on a wide screen)
// is any screen of cards. Cards opened from the list beside take the one on show's place, so Back closes it.
const BESIDE = new Set(["cards", "set", "hunt", "shop", "market", "search", "spares", "insights", "sets"]);
const isCard = h => /^#?\/?card\//.test(String(h || ""));
let from = null;
addEventListener("hashchange", e => {
  const was = "#" + ((e.oldURL || "").split("#")[1] || "");
  if (!isCard(location.hash)) from = null;
  else if (!isCard(was)) from = was;
});
const WIDE = "(min-width: 900px)";
function useWide() {
  const [w, setW] = useState(() => typeof matchMedia === "function" && matchMedia(WIDE).matches);
  useEffect(() => { if (typeof matchMedia !== "function") return; const q = matchMedia(WIDE), f = () => setW(q.matches); q.addEventListener("change", f); return () => q.removeEventListener("change", f); }, []);
  return w;
}
let besideNow = false;
// (Escape closes a card beside its list, when nothing's open over it)
addEventListener("keydown", e => { if (e.key === "Escape" && besideNow && !e.defaultPrevented && !document.querySelector(".sheet")) back("cards"); });
const listOf = r => { if (r.page !== "card" || !from) return null; const b = parse(from); return BESIDE.has(b.page || "cards") || !b.page ? b : null; };

function useRoute() {
  const [r, setR] = useState(parse);
  useEffect(() => {
    const f = () => { arrived(); setR(parse()); try { sessionStorage.setItem("cvn.nav", "1"); } catch (e) { /* (off) */ } };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  // (a new screen starts at its top; going back (or forward) returns to where you were on it: scroll.js)
  useEffect(() => {
    // (a card beside its list: the list stays where it was; the card starts at its top)
    if (besideNow) { const c = document.querySelector(".pane-card"); if (c) c.scrollTop = 0; return; }
    const y = takeSpot();
    if (y != null) returnTo(y); else pageTo(0);
  }, [r.page, r.a]);
  return r;
}

function Screen({r}) {
  switch (r.page) {
    case "card": return html`<${CardScreen} id=${+r.a} item=${r.q.get("copy")}/>`;
    case "search": return html`<${SearchScreen} q=${r.q.get("q") || ""}/>`;
    case "add": return html`<${AddScreen} q=${r.q}/>`;
    case "sets": return html`<${SetsScreen}/>`;
    case "set": return html`<${SetScreen} id=${r.a}/>`;
    case "new-set": return html`<${NewSetScreen} kind=${r.a}/>`;
    case "hunt": return html`<${HuntScreen} view=${r.a}/>`;
    case "shop": return html`<${ShopScreen} view=${r.a}/>`;
    case "market": return r.a ? html`<${SetMarketScreen} id=${r.a}/>` : html`<${MarketScreen}/>`;
    case "settings": return html`<${SettingsScreen}/>`;
    case "appearance": return html`<${AppearanceScreen}/>`;
    case "scans": return html`<${ScansScreen}/>`;
    case "insights": return html`<${InsightsScreen} view=${r.a}/>`;
    case "open": return html`<${OpeningScreen} id=${r.a}/>`;
    case "spares": return html`<${SparesScreen}/>`;
    case "decks": return html`<${DecksScreen} view=${r.a}/>`;
    case "deck": return html`<${DeckScreen} id=${r.a}/>`;
    case "built": return html`<${BuiltScreen} id=${r.a} type=${r.q.get("type")}/>`;
    case "print": return html`<${PrintScreen} id=${r.a}/>`;
    case "show": return html`<${ShowScreen}/>`;
    case "wrapped": return html`<${WrappedScreen} year=${r.a}/>`;
    case "news": return html`<${NewsScreen}/>`;
    case "trade": return html`<${TradeScreen}/>`;
    case "trades": return html`<${TradesScreen}/>`;
    default: return html`<${CardsScreen}/>`;
  }
}

// (a card tapped in the list beside: shown in place of the one there, so Back closes it rather than stepping back)
const inPlace = e => {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest && e.target.closest('a[href^="#/card/"]');
  if (!a || a.target) return;
  e.preventDefault();
  if (a.getAttribute("href") !== location.hash) location.replace(a.getAttribute("href"));
};
function App() {
  const r = useRoute();
  const store = useDb();
  const wide = useWide();
  const list = wide ? listOf(r) : null;
  besideNow = !!list;
  setBeside(besideNow);
  const tab = TAB_OF[(list || r).page] || "cards";
  const deals = useDeals();   // (wants at your price: counted on the Hunt tab)
  const fresh = useNewSets();  // (sets TCGplayer has added since you looked: counted on the Sets tab)
  if (!store.loaded) return html`<div class="boot"></div>`;
  return html`<div class=${"shell" + (list ? " two" : "")}>
    <main class="screen" id="main" onClickCapture=${list ? inPlace : null}><${Screen} r=${list || r}/></main>
    ${list ? html`<aside class="pane-card" aria-label="The card" onClickCapture=${inPlace}><div class="pane-in"><${CardScreen} id=${+r.a} item=${r.q.get("copy")} beside/></div></aside>` : null}
    <nav class="tabbar" aria-label="Sections">
      ${TABS.map(([k, label]) => html`<a class="tab" href=${"#/" + k} aria-current=${tab === k ? "page" : null}><${Icon} name=${k}/>${label}${k === "hunt" && deals.length
        ? html`<span class="tab-badge" aria-label=${plural(deals.length, "want") + " at your price"}>${deals.length}</span>` : null}${k === "sets" && fresh.length
        ? html`<span class="tab-badge" aria-label=${plural(fresh.length, "new set")}>${fresh.length}</span>` : null}</a>`)}
    </nav>
    <${QuickHost}/>
    <${Toasts}/>
  </div>`;
}

// ---------- Settings ----------
const TEXT = [["smaller", "Smaller"], ["normal", "Normal"], ["larger", "Larger"], ["largest", "Largest"]];
const MODE_NAME = {light: "Light", dark: "Dark"};
export function SettingsScreen() {
  const [look, setL] = useState(readLook);
  const data = useDataInfo();
  const store = useDb();
  const pick = (k, v) => { setLook({[k]: v}); setL(readLook()); };
  const fees = store.settings.fees || {pct: 13.25, flat: 0.3};
  return html`
    <header class="top"><button class="icon-btn back" type="button" onClick=${() => back("cards")} aria-label="Back"><${Icon} name="back"/></button><h1>Settings</h1></header>
    <section class="section-h"><h2>Appearance</h2></section>
    <div class="rows"><a class="row" href="#/appearance"><${Icon} name="palette"/><span><div class="row-title">Themes, colours and your background</div>
      <div class="row-sub">${lookName(look) + " · " + (MODE_NAME[look.theme] || "Matching your phone")}</div></span><${Icon} name="chevron"/></a></div>
    <section class="section-h"><h2>What's new</h2></section>
    <div class="rows"><a class="row" href="#/news"><${Icon} name="sparkle"/><span><div class="row-title">What's new in Card Vault</div>
      <div class="row-sub">Latest: ${NEWS[0].title}</div></span><${Icon} name="chevron"/></a></div>
    <section class="section-h"><h2>Text size</h2></section>
    <div class="seg" role="group" aria-label="Text size">${TEXT.map(([k, l]) => html`<button type="button" class="chip" aria-pressed=${(look.text || "normal") === k} onClick=${() => pick("text", k)}>${l}</button>`)}</div>
    <p class="hint">Your appearance and text size are kept on this device only.</p>
    <section class="section-h"><h2>Card Vault Wrapped</h2></section>
    <div class="btn-row">${wrappedYears(store.items).map(y => html`<a class="btn" href=${"#/wrapped/" + y}>Your ${y} in cards</a>`)}</div>
    <${SyncSection}/>
    <${SheetsSection}/>
    <${AlertsSection}/>
    <${PcSection}/>
    <${ClaudeSection}/>
    <${GradingSection}/>
    <section class="section-h"><h2>Selling fees</h2><span class="hint">for the shop's profit</span></section>
    <div class="facts" style="grid-template-columns:1fr 1fr">
      <label class="fact"><span>Percent of each sale</span><input class="input" type="number" min="0" max="50" step="0.01" inputmode="decimal" value=${fees.pct}
        onChange=${e => setSetting("fees", Object.assign({}, fees, {pct: +e.target.value || 0}))}/></label>
      <label class="fact"><span>Plus, per order ($)</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" value=${fees.flat}
        onChange=${e => setSetting("fees", Object.assign({}, fees, {flat: +e.target.value || 0}))}/></label>
    </div>
    <section class="section-h"><h2>Card data</h2></section>
    <p class="hint">${data.ready ? "TCGplayer prices from " + new Date(data.generated).toLocaleString("en-US", {dateStyle: "medium", timeStyle: "short"}) + ", " + data.printings.toLocaleString() + " printings in " + data.sets.toLocaleString() + " sets. New prices arrive every evening."
      : data.error ? "The card data couldn't load: " + data.error + ". It loads again when you reopen Card Vault online." : "Loading the card data…"}</p>`;
}

// sync between your devices: what it's doing, and the buttons
function SyncSection() {
  const st = useSync();
  const when = st.last ? new Date(st.last).toLocaleString("en-US", {dateStyle: "medium", timeStyle: "short"}) : "";
  const auto = autoSignIn(), down = auto && turnedDown();
  const words = {
    off: "Keep your cards, master sets, wants, sales and your own card photos the same on the Duo and the PC, through your Google Drive. Card Vault can only see the files it makes there.",
    syncing: "Syncing…",
    on: "On. Last synced " + when + ". Changes go across a few seconds after you make them, and come in when you open Card Vault." + (auto ? " Google's sign-in lasts an hour; Card Vault renews it by itself." : ""),
    paused: down ? "Paused: Google wants you to sign in again yourself this time. Nothing is lost meanwhile; it catches up."
      : auto ? "Paused: Google's sign-in ran out (it lasts an hour). Card Vault signs back in by itself when you open it, come back to it, or leave it a minute; or sign in again now. Nothing is lost meanwhile."
      : "Paused: Google's sign-in lasts an hour, so sign in again to carry on. Nothing is lost meanwhile; it catches up.",
    trouble: "Couldn't sync just now (" + (st.error || "no connection") + "). It tries again by itself."
  }[st.state];
  return html`<section class="section-h"><h2>Sync between your devices</h2></section>
    <p class="hint" style="margin-top:0" role="status">${words}</p>
    <div class="btn-row" style="margin-top:8px">
      ${st.state === "off" ? html`<button class="btn btn-ink" type="button" onClick=${() => signIn()}>Turn on sync with Google Drive</button>`
        : st.state === "paused" ? html`<button class="btn btn-ink" type="button" onClick=${() => signIn()}>Sign in again</button>`
        : html`<button class="btn" type="button" disabled=${st.state === "syncing"} onClick=${() => syncNow()}>Sync now</button>`}
      ${st.state !== "off" ? html`<button class="btn btn-quiet" type="button" onClick=${turnOff}>Turn off sync</button>` : null}
    </div>
    ${st.state !== "off" ? html`<label class="check" style="margin-top:12px"><input type="checkbox" checked=${auto} onChange=${e => setAutoSignIn(e.target.checked)}/>
      <span>Sign back in to Google by itself<br/><small class="hint">When the hour-long sign-in runs out: a quick trip to Google and back, with nothing to tap</small></span></label>` : null}`;
}

// spreadsheets of what you keep (export.js): as a file, or a Google Sheet in your Drive when sync is on
function SheetsSection() {
  const store = useDb();
  const [as, setAs] = useState(exportAs);
  const pick = v => { setExportAs(v); setAs(exportAs()); };
  const n = list => list.reduce((t, x) => t + (x.qty || 0), 0);
  const mine = store.items.filter(x => !x.stock), stock = store.items.filter(x => x.stock);
  return html`<section class="section-h"><h2>Spreadsheets</h2></section>
    <p class="hint" style="margin-top:0">What you keep, as a spreadsheet: a backup of your own, or to open in Excel, Numbers or Google Sheets. Values are today's prices. A master set's checklist downloads from the bottom of its page.</p>
    ${syncOn() ? html`<div class="seg" role="group" aria-label="Make spreadsheets as" style="margin:0 0 12px">
      <button type="button" class="chip" aria-pressed=${as === "file"} onClick=${() => pick("file")}>A file</button>
      <button type="button" class="chip" aria-pressed=${as === "sheet"} onClick=${() => pick("sheet")}>A Google Sheet in your Drive</button></div>` : null}
    <div class="export-list" key=${as}>
      <div><${ExportButton} label=${"Your collection (" + n(mine).toLocaleString() + ")"} what="collection" make=${collectionFile}/></div>
      ${stock.length ? html`<div><${ExportButton} label=${"The shop's stock (" + n(stock).toLocaleString() + ")"} what="shop stock" make=${stockFile}/></div>` : null}
      ${store.wants.length ? html`<div><${ExportButton} label=${"Your want list (" + store.wants.length + ")"} what="want list" make=${wantsFile}/></div>` : null}
      ${store.trades.length ? html`<div><${ExportButton} label=${"Your trades (" + store.trades.length + ")"} what="trades" make=${() => tradesFile()}/></div>` : null}
    </div>`;
}

// your PriceCharting key: kept on this device only
function PcSection() {
  const [key, setKey] = useState(pcKeyNow());
  const [show, setShow] = useState(false);
  const [check, setCheck] = useState("");
  const saved = pcKeyNow();
  const test = async () => {
    setPcKey(key); setCheck("Checking…");
    try { const l = await pcSearch("Dark Magician LOB-005"); setCheck("PriceCharting accepted the key" + (l.length ? "." : ", but found nothing for a test card.")); }
    catch (e) { setCheck(e.badKey ? "PriceCharting didn't accept that key. Check it on your PriceCharting account page." : e.noKey ? "Type your key first." : "Couldn't reach PriceCharting just now. Try again."); }
  };
  return html`<section class="section-h"><h2>Graded prices (PriceCharting)</h2></section>
    <p class="hint" style="margin-top:0">With your PriceCharting API key, Card Vault shows what graded copies of your cards sell for (PSA 10, 9, BGS, CGC and SGC 10s, from eBay sales) and uses them for what's worth grading. The key is kept on this device only; type it on each of your devices.</p>
    <div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center">
      <input class="input" type=${show ? "text" : "password"} autocomplete="off" spellcheck="false" placeholder="Your PriceCharting API key" aria-label="PriceCharting API key" value=${key} onInput=${e => setKey(e.target.value)}/>
      <button class="btn btn-quiet" type="button" onClick=${() => setShow(!show)}>${show ? "Hide" : "Show"}</button></div>
    <div class="btn-row" style="margin-top:10px"><button class="btn btn-ink" type="button" disabled=${!key.trim()} onClick=${test}>${saved && saved === key.trim() ? "Check the key" : "Save and check"}</button>
      ${saved ? html`<button class="btn btn-quiet" type="button" onClick=${() => { setPcKey(""); setKey(""); setCheck("Key removed from this device."); }}>Remove the key</button>` : null}</div>
    ${check ? html`<p class="hint" role="status">${check}</p>` : null}`;
}
// the deck builder's Claude: your Anthropic API key and your Console credit, kept on this device only; about how many
// decks are left, counted down from the credit you typed by what each deck cost (no extra requests to Anthropic)
function ClaudeSection() {
  const [key, setKey] = useState("");
  const [show, setShow] = useState(false);
  const [saved, setSaved] = useState(aiKeyNow);
  const [credit, setCredit] = useState(() => { const c = aiCredit(); return c ? String(c.amount) : ""; });
  const [note, setNote] = useState("");
  const [, redraw] = useState(0);
  const model = aiModel(), b = aiBudget(model), name = (MODELS.find(m => m[0] === model) || MODELS[0])[1];
  const save = () => { setAiKey(key); setSaved(aiKeyNow()); setKey(""); setNote("Key saved on this device."); };
  const drop = () => { dropAiKey(); setSaved(""); setNote("Key removed from this device."); };
  const keepCredit = () => { setAiCredit(+credit || 0); redraw(n => n + 1); setNote(+credit > 0 ? "Credit saved: it counts down as you build decks." : "Credit cleared."); };
  const c = aiCredit();
  return html`<section class="section-h"><h2>Deck builder (Claude)</h2></section>
    <p class="hint" style="margin-top:0">With your own Anthropic API key, Decks > Deck builder can ask Claude to build the best deck from your cards. The key is kept on this device only (it isn't synced) and is sent only to Anthropic when you build. Each deck is charged to your Anthropic account. You can make a key at console.anthropic.com.</p>
    ${saved ? html`<p class="hint" role="status">A key is saved on this device (ending ${saved.slice(-4)}).</p>
        <div class="btn-row"><button class="btn btn-quiet" type="button" onClick=${drop}>Remove the key</button></div>`
      : html`<div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center">
          <input class="input" type=${show ? "text" : "password"} autocomplete="off" spellcheck="false" placeholder="sk-ant-…" aria-label="Your Anthropic API key" value=${key} onInput=${e => setKey(e.target.value)}/>
          <button class="btn btn-quiet" type="button" onClick=${() => setShow(!show)}>${show ? "Hide" : "Show"}</button></div>
        <div class="btn-row" style="margin-top:10px"><button class="btn btn-ink" type="button" disabled=${!looksLikeKey(key)} onClick=${save}>Save the key on this device</button></div>`}
    <label class="field" style="margin-top:14px"><span>Your Console credit ($, optional)</span>
      <div style="display:grid;grid-template-columns:minmax(0,9rem) auto;justify-content:start;gap:8px;align-items:center">
        <input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Like 5.00" aria-label="Your Console credit" value=${credit} onInput=${e => setCredit(e.target.value)}/>
        <button class="btn" type="button" onClick=${keepCredit}>Save</button></div></label>
    <p class="hint ai-left" role="status">${b.decks != null ? "About " + plural(b.decks, "deck") + " left with " + name + ": " + cents(b.left) + " of the " + cents(c.amount) + " you put in on " + new Date(c.at).toLocaleDateString("en-US", {dateStyle: "medium"}) + "."
      : "Anthropic doesn't share your balance with apps, so type it here when you top up; Card Vault counts it down by what each deck costs and shows about how many are left."}
      ${b.last ? " Your last deck cost about " + cents(b.last.cost) + "." : ""}</p>
    ${note ? html`<p class="hint" role="status">${note}</p>` : null}`;
}
// grading: the company you usually use, shipping, and how much a grade must gain to be worth it
function GradingSection() {
  const store = useDb();
  const co = store.settings.gradeCo || "PSA";
  return html`<section class="section-h"><h2>Grading</h2></section>
    <div class="field"><span>The company you usually use (for Worth grading)</span><div class="seg">${COMPANIES.map(c => html`<button type="button" class="chip" aria-pressed=${co === c.id} onClick=${() => setSetting("gradeCo", c.id)}>${c.id}</button>`)}</div></div>
    <div class="facts" style="grid-template-columns:1fr 1fr">
      <label class="fact"><span>Shipping and insurance, each order ($)</span><input class="input" type="number" min="0" step="1" inputmode="decimal" value=${store.settings.gradeShip == null ? 20 : store.settings.gradeShip}
        onChange=${e => setSetting("gradeShip", Math.max(0, +e.target.value || 0))}/></label>
      <label class="fact"><span>Worth it when it gains at least ($)</span><input class="input" type="number" min="0" step="1" inputmode="decimal" value=${store.settings.gradeMin == null ? 25 : store.settings.gradeMin}
        onChange=${e => setSetting("gradeMin", Math.max(0, +e.target.value || 0))}/></label></div>`;
}

// ---------- start ----------
const loaded = load();
loaded.then(startPhotos).then(startSync);
loaded.then(startAlerts);   // (the price alerts file kept up to date: alerts.js)
// (for checking the app: its storage and data, from the browser's console or a test)
import * as store from "./store.js";
import * as data from "./data.js";
import * as sync from "./sync.js";
import * as photos from "./photos.js";
import * as looks from "./looks.js";
window.cvn = {store, data, sync, photos, looks};
keepPageStill();
trackSpots();
startLook();
startHold();
render(html`<${App}/>`, document.getElementById("app"));
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
