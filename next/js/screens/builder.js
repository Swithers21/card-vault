// The deck builder (Decks > Deck builder). Two ways to the best deck your cards make in a format:
//  - Card Vault's own: each deck type winning that format's tournaments, its usual list made from your cards; short of
//    40, more of your cards the format plays fill it (worker.js: build). The closest to the real lists first.
//  - Claude's: your cards, those deck types and the format's ban list go to Claude with your own Anthropic API key
//    (ai.js: kept on this phone only), and the deck it builds is held against your cards and the ban list before it's
//    shown (worker.js: checkDeck); if anything had to change, Claude gets one go at fixing it.
import {html, useState, useEffect, useRef, Icon, Sleeve, CardGrid, money, plural, cleanName, fmtDate, toast, uid, tcgplayerUrl} from "../ui.js";
import {useDb, put} from "../store.js";
import {buildDecks, aiBrief, checkDeck, products, productNow, useDataInfo, ownedFor, deckName} from "../data.js";
import {back, go} from "../nav.js";
import {MODELS, aiKeyNow, looksLikeKey, setAiKey, dropAiKey, aiModel, setAiModel, askClaude, aiTrouble} from "../ai.js";

const STOCK_KEY = "cvn.deckStock", LAST_KEY = "cvn.aiDeck";
const readLocal = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const keepLocal = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* (storage off) */ } };
const ownedKey = owned => owned.map(x => x[0] + ":" + x[1]).join(",");
const pct = b => b.need ? Math.round(100 * b.have / b.need) : 0;
// the format to build for: the one picked, else Advanced (today's TCG), else the newest TCG format with decks
export function builderFormat(data, f) {
  if (f) return f;
  const live = data.formats.filter(x => x.n);
  return live.find(x => x.name === "Advanced") || live.filter(x => x.kind === "TCG").sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0] || live[0] || null;
}

// ---------- the view on the Decks tab ----------
export function BuilderView({data, f, owned}) {
  const F = builderFormat(data, f);
  const info = useDataInfo();
  const [got, setGot] = useState(null);
  const [more, setMore] = useState(false);
  const k = ownedKey(owned);
  useEffect(() => {
    if (!F || !owned.length) return;
    let live = true;
    setGot(null);
    buildDecks(F.i, owned).then(r => live && setGot({for: F.i, r}), e => live && setGot({for: F.i, error: e.message}));
    return () => { live = false; };
  }, [F && F.i, k, info.ready]);
  if (!owned.length) return html`<div class="empty"><h2>Add cards first</h2><p>Once your cards are in Card Vault, the deck builder makes the best decks it can from them.</p>
    <a class="btn btn-ink" href="#/add"><${Icon} name="plus"/>Add cards</a></div>`;
  if (!F) return html`<p class="hint">No format has tournament decks yet.</p>`;
  const r = got && got.for === F.i ? got.r : null;
  const builds = r ? r.builds.filter(b => b.have || b.size) : [];
  const shown = more ? builds.slice(0, 20) : builds.slice(0, 6);
  return html`<p class="hint builder-for">Building for <b>${F.name}</b>${f ? "" : ", today's format"}. Pick another format above.</p>
    <section class="section-h"><h2>Your best decks</h2>${r ? html`<span class="hint">From ${plural(r.decks, "tournament deck")}</span>` : null}</section>
    ${got && got.for === F.i && got.error ? html`<p class="hint">The deck builder couldn't run (${got.error}).</p>`
      : !r ? html`<p class="hint" role="status">Building from your cards…</p>`
      : !builds.length ? html`<p class="hint">None of your cards are played in ${F.name} decks yet.</p>`
      : html`<p class="hint" style="margin:-6px 0 10px">Each is a deck type's usual tournament list, made from your cards. The more of it you have, the higher it's listed.</p>
        <div class="rows">${shown.map(b => html`<a class="row deck-row built-row" key=${b.key} href=${"#/built/" + F.i + "?type=" + encodeURIComponent(b.key)}>
          <span class="deck-row-text"><div class="row-title">${deckName(b.type)}</div>
            <div class="row-sub">${[plural(b.lists, "tournament list"), b.size >= 40 ? "40 cards ready" : 40 - b.size + " short of 40", b.extraSize ? b.extraSize + " in the Extra Deck" : ""].filter(Boolean).join(" · ")}</div>
            <div class=${"bar" + (pct(b) === 100 ? " done" : "")} aria-hidden="true"><i style=${"width:" + pct(b) + "%"}></i></div></span>
          <span class="row-end"><div class="num">${pct(b)}%</div><div class="hint">of its usual list</div></span></a>`)}</div>
        ${builds.length > 6 && !more ? html`<div class="btn-row"><button class="btn" type="button" onClick=${() => setMore(true)}>Show more deck types</button></div>` : null}`}
    <${ClaudeBuilder} F=${F} owned=${owned}/>`;
}

// ---------- Claude ----------
const CARDS = {type: "array", items: {type: "object", properties: {name: {type: "string"}, count: {type: "integer"}}, required: ["name", "count"], additionalProperties: false}};
const DECK_SCHEMA = {type: "object", additionalProperties: false,
  required: ["name", "archetype", "strategy", "main", "extra", "side", "howToPlay", "upgrades"],
  properties: {
    name: {type: "string", description: "A short name for the deck"},
    archetype: {type: "string", description: "Its archetype or engine, like the deck types in the tournament lists"},
    strategy: {type: "string", description: "Two to four plain sentences: what the deck does and how it wins"},
    main: CARDS, extra: CARDS, side: CARDS,
    howToPlay: {type: "string", description: "Short and plain: the key cards, a typical first turn, what to watch out for"},
    upgrades: {type: "array", description: "Up to six cards the player doesn't have that would improve it most",
      items: {type: "object", properties: {name: {type: "string"}, count: {type: "integer"}, why: {type: "string"}}, required: ["name", "count", "why"], additionalProperties: false}}}};
const SYSTEM = `You build Yu-Gi-Oh! decks. Using only the player's own cards, build the strongest deck you can for the format given, the way a strong tournament player would: a consistent engine, the best staples they own for the format, and an Extra Deck that the Main Deck can actually summon.

Rules:
- Use only cards in the player's list, and never more copies of a card than they have (the number after it), counting the Main, Extra and Side Decks together.
- Main Deck: 40 to 60 cards. Aim for exactly 40 unless more makes the deck stronger.
- Extra Deck: up to 15 Fusion, Synchro, Xyz and Link monsters (Pendulum Main Deck monsters go in the Main Deck).
- Side Deck: up to 15 cards from copies left over, or empty.
- Follow the ban list given: Forbidden cards 0 copies, Limited 1, Semi-Limited 2, the rest up to 3. With no ban list, play no more copies of a card than the format's tournament decks do.
- Spell every card's name exactly as it appears in the player's list.
- If their cards can't make a full 40-card deck, build the best one you can and say what's missing in the strategy.

Write the strategy and how to play it in short, plain sentences for a collector who isn't a deck-building expert.`;
function promptFor(b, wish) {
  const lines = ["Format: " + b.format.name + " (" + [b.format.kind, b.format.era ? b.format.era + " era" : ""].filter(Boolean).join(", ") + "). " + b.decks + " tournament decks from it below.", "",
    "What the player asked for: " + (wish.trim() || "the strongest deck they can build."), "",
    "The player's cards (name ×copies they have, up to 3), the ones played in this format first:", ...b.cards.map(([n, q]) => n + " ×" + q), "",
    "Deck types winning in this format, the most played first, each with its usual list and how much of that list the player has:"];
  for (const t of b.types) {
    lines.push("", "## " + t.type + " (" + plural(t.lists, "tournament list") + ", " + t.yours + "% of it theirs)", "Main: " + t.usual.main.map(([n, k]) => k + " " + n).join(", "));
    if (t.usual.extra.length) lines.push("Extra: " + t.usual.extra.map(([n, k]) => k + " " + n).join(", "));
  }
  lines.push("", "The format's most played cards (share of decks playing it; most copies a deck plays):", ...b.staples.map(([n, share, max, ex]) => n + ": " + share + "%, up to " + max + (ex ? " (Extra Deck)" : "")));
  if (b.ban) {
    const of = n => b.ban.filter(x => x[1] === n).map(x => x[0]).join("; ") || "none";
    lines.push("", "Ban list" + (b.banChecked ? " (as of " + String(b.banChecked).slice(0, 10) + ")" : "") + ":", "Forbidden: " + of(0), "Limited: " + of(1), "Semi-Limited: " + of(2));
  } else lines.push("", "No ban list for this format: play no more copies of a card than its tournament decks do.");
  return lines.join("\n");
}
const fixPrompt = problems => "Card Vault checked that deck against the player's cards and the ban list and had to change it:\n- " + problems.join("\n- ")
  + "\n\nPlease build the deck again with every card fixed, keeping to the rules: only their cards, no more copies than they have or the ban list allows, and a Main Deck of at least 40.";
// what had to change, for Claude's second go
function problemsOf(c) {
  const p = c.notes.slice();
  if (c.size < 40) p.push("The Main Deck has " + c.size + " cards that check out; it needs at least 40.");
  return p;
}

function ClaudeBuilder({F, owned}) {
  const [key, setKey] = useState(aiKeyNow);
  const [draft, setDraft] = useState("");
  const [wish, setWish] = useState("");
  const [model, setModel] = useState(aiModel);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const stop = useRef(null);
  const last = readLocal(LAST_KEY, null);
  const save = () => { if (!looksLikeKey(draft)) return; setAiKey(draft); setKey(aiKeyNow()); setDraft(""); toast("Your key is saved on this phone"); };
  const forget = () => { dropAiKey(); setKey(""); toast("Your key is removed from this phone"); };
  const pick = m => { setModel(m); setAiModel(m); };
  const run = async () => {
    if (busy) return;
    setErr(""); setBusy("Getting your cards ready…");
    const ac = new AbortController();
    stop.current = ac;
    const timer = setTimeout(() => ac.abort(), 5 * 60 * 1000);
    try {
      const brief = await aiBrief(F.i, owned);
      if (!brief || !brief.cards.length) { setErr("None of your cards can go in a deck yet."); return; }
      setBusy("Claude is building your deck. This can take a minute or two…");
      const ask = {role: "user", content: promptFor(brief, wish)};
      const first = await askClaude({key, model, system: SYSTEM, messages: [ask], schema: DECK_SCHEMA, signal: ac.signal});
      let deck = first.data, checked = await checkDeck(F.i, owned, deck), fixed = false;
      const problems = problemsOf(checked);
      if (problems.length) {
        setBusy("Claude is fixing a few cards…");
        const again = await askClaude({key, model, system: SYSTEM, signal: ac.signal, schema: DECK_SCHEMA,
          messages: [ask, {role: "assistant", content: first.text}, {role: "user", content: fixPrompt(problems)}]});
        deck = again.data; checked = await checkDeck(F.i, owned, deck); fixed = true;
      }
      keepLocal(LAST_KEY, {at: new Date().toISOString(), model, f: F.i, format: F.name, wish: wish.trim(), name: String(deck.name || ""), archetype: String(deck.archetype || ""),
        strategy: String(deck.strategy || ""), howToPlay: String(deck.howToPlay || ""), upgrades: Array.isArray(deck.upgrades) ? deck.upgrades.slice(0, 6) : [], fixed, checked});
      go("built/claude");
    } catch (e) {
      setErr(aiTrouble(e));
    } finally {
      clearTimeout(timer);
      stop.current = null;
      setBusy("");
    }
  };
  const chosen = MODELS.find(m => m[0] === model) || MODELS[0];
  return html`<section class="section-h ai-head"><h2>Ask Claude</h2></section>
    <div class="ai-box">
      <p>Claude looks at every card you have and the decks winning ${F.name} tournaments, builds the strongest deck it can from your cards, and explains how it plays. Card Vault checks it against your cards and the ban list before showing it.</p>
      ${!key ? html`<label class="field"><span>Your Anthropic API key</span>
          <input class="input" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-…" value=${draft} onInput=${e => setDraft(e.target.value)} aria-label="Your Anthropic API key"/></label>
        <p class="hint">Kept on this phone only: it isn't synced, and it's sent only to Anthropic when you build. Each deck is charged to your Anthropic account. You can make a key at console.anthropic.com.</p>
        <button class="btn btn-ink" type="button" disabled=${!looksLikeKey(draft)} onClick=${save}>Save the key on this phone</button>`
      : html`<label class="field"><span>What kind of deck? (optional)</span>
          <input class="input" placeholder="Like: fast and aggressive, or one that uses my Blue-Eyes" value=${wish} onInput=${e => setWish(e.target.value)} aria-label="What kind of deck"/></label>
        <div class="field"><span>Claude model</span><div class="seg" role="group" aria-label="Claude model">${MODELS.map(([id, label]) => html`<button type="button" class="chip" key=${id} aria-pressed=${model === id} onClick=${() => pick(id)}>${label}</button>`)}</div>
          <span class="hint">${chosen[2]}</span></div>
        <button class="btn btn-ink btn-block" type="button" disabled=${!!busy} onClick=${run}>${busy ? "Building…" : "Build my best deck with Claude"}</button>
        ${busy ? html`<p class="hint ai-busy" role="status">${busy} <button class="link" type="button" onClick=${() => stop.current && stop.current.abort()}>Stop</button></p>` : null}
        ${err ? html`<p class="ai-err" role="alert">${err}</p>` : null}
        <p class="hint">Your key is saved on this phone only. <button class="link" type="button" onClick=${forget}>Remove it</button></p>`}
      ${last ? html`<a class="row deck-row ai-last" href="#/built/claude"><span class="deck-row-text"><div class="row-title">${last.name || "Claude's deck"}</div>
        <div class="row-sub">Your last one from Claude · ${[last.format, fmtDate(last.at)].filter(Boolean).join(" · ")}</div></span><${Icon} name="chevron"/></a>` : null}
    </div>`;
}

// ---------- a built deck's page (#/built/<format>?type=<deck type>, or #/built/claude) ----------
export function BuiltScreen({id, type}) {
  const head = title => html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("decks/builder")} aria-label="Back"><${Icon} name="back"/></button><h1>${title}</h1></header>`;
  if (id === "claude") {
    const last = readLocal(LAST_KEY, null);
    if (!last || !last.checked) return html`${head("Claude's deck")}<p class="hint">No deck from Claude yet.</p><div class="btn-row"><a class="btn" href="#/decks/builder">Go to the deck builder</a></div>`;
    return html`${head(last.name || "Claude's deck")}<${ClaudeDeck} d=${last}/>`;
  }
  return html`<${OwnBuilt} f=${+id} type=${type || ""} head=${head}/>`;
}
function OwnBuilt({f, type, head}) {
  const store = useDb();
  const info = useDataInfo();
  const owned = ownedFor(store.items, readLocal(STOCK_KEY, true)), k = ownedKey(owned);
  const [got, setGot] = useState(null);
  useEffect(() => {
    let live = true;
    buildDecks(f, owned, type).then(r => live && setGot({r}), e => live && setGot({error: e.message}));
    return () => { live = false; };
  }, [f, type, k, info.ready]);
  if (!got) return html`${head("Deck builder")}<p class="hint" role="status">Building from your cards…</p>`;
  if (got.error || !got.r || !got.r.deck) return html`${head("Deck builder")}<p class="hint">${got.error ? "The deck builder couldn't run (" + got.error + ")." : "That deck type isn't in the lists any more: they're read again each week."}</p>
    <div class="btn-row"><a class="btn" href="#/decks/builder">Back to the deck builder</a></div>`;
  const {deck: b, format: F} = got.r;
  const staples = b.main.filter(c => c.from === "staple").reduce((t, c) => t + c.k, 0);
  return html`${head(deckName(b.type))}
    <p class="hint deck-where">${F.name} · made from your cards, to match ${plural(b.lists, "tournament list")}</p>
    <div class="deck-have">
      <div class="deck-have-n"><b class="num">${b.have}</b> of the ${b.need} cards in its usual list are yours <span class="hint">${pct(b)}%</span></div>
      <div class=${"bar" + (pct(b) === 100 ? " done" : "")} aria-hidden="true"><i style=${"width:" + pct(b) + "%"}></i></div>
      <p>${b.size >= 40 ? "A full 40-card Main Deck" : "A Main Deck of " + b.size + ": " + (40 - b.size) + " short of 40"}${staples ? ", with " + plural(staples, "card") + " the format plays a lot filling it out" : ""}.${b.extraSize ? " " + b.extraSize + " in the Extra Deck." : ""}</p>
      <${DeckButtons} title=${deckName(b.type) + " (" + F.name + ", from Card Vault's deck builder)"} main=${b.main} extra=${b.extra} side=${[]}
        missing=${b.missing} note=${"For " + deckName(b.type) + " (" + F.name + ")"}/></div>
    ${b.missing.length ? html`<section class="section-h"><h2>To make it more like the lists</h2><span class="hint">The most played first</span></section>
      <div class="rows">${b.missing.map(c => html`<${UpgradeRow} key=${c.name} c=${c}/>`)}</div>` : null}
    <${BuiltGrid} title="Main Deck" cards=${b.main}/>
    ${b.extra.length ? html`<${BuiltGrid} title="Extra Deck" cards=${b.extra}/>` : null}
    ${!got.r.ban && ["Advanced", "Traditional", "OCG"].includes(F.name) ? html`<p class="hint deck-foot">The ban list hasn't arrived yet: copies are kept to what ${F.name} decks play. It comes with the nightly update.</p>` : null}`;
}
function ClaudeDeck({d}) {
  const c = d.checked, model = (MODELS.find(m => m[0] === d.model) || [0, "Claude"])[1];
  return html`<p class="hint deck-where">${[d.format, d.archetype, "built by Claude " + model + " on " + fmtDate(d.at)].filter(Boolean).join(" · ")}</p>
    ${d.wish ? html`<p class="hint">You asked for: “${d.wish}”</p>` : null}
    <div class="deck-have">
      <p class="ai-strategy">${d.strategy}</p>
      <p>${c.size >= 40 ? c.size + " cards in the Main Deck" : "A Main Deck of " + c.size + ": " + (40 - c.size) + " short of 40"}${c.extraSize ? ", " + c.extraSize + " in the Extra Deck" : ""}${c.sideSize ? ", " + c.sideSize + " in the Side Deck" : ""}. Every card is one you have.</p>
      <${DeckButtons} title=${(d.name || "Claude's deck") + " (" + d.format + ", built by Claude)"} main=${c.main} extra=${c.extra} side=${c.side} missing=${[]} note=""/></div>
    ${c.notes.length ? html`<section class="section-h"><h2>What Card Vault changed</h2></section>
      <p class="hint" style="margin:-6px 0 8px">${d.fixed ? "Claude had a second go; these still didn't check out, so Card Vault fixed them:" : "Claude's deck didn't quite match your cards or the ban list:"}</p>
      <ul class="ai-notes">${c.notes.map(n => html`<li>${n}</li>`)}</ul>` : null}
    ${d.howToPlay ? html`<section class="section-h"><h2>How to play it</h2></section><p class="ai-howto">${d.howToPlay}</p>` : null}
    <${BuiltGrid} title="Main Deck" cards=${c.main}/>
    ${c.extra.length ? html`<${BuiltGrid} title="Extra Deck" cards=${c.extra}/>` : null}
    ${c.side.length ? html`<${BuiltGrid} title="Side Deck" cards=${c.side}/>` : null}
    ${d.upgrades && d.upgrades.length ? html`<section class="section-h"><h2>Cards that would make it better</h2><span class="hint">Claude's picks</span></section>
      <div class="rows">${d.upgrades.map(u => html`<div class="row" key=${u.name}><span style="min-width:0"><div class="row-title">${u.count > 1 ? u.count + " " : ""}${u.name}</div><div class="row-sub">${u.why}</div></span></div>`)}</div>` : null}
    <div class="btn-row"><a class="btn" href="#/decks/builder">Build another</a></div>`;
}
// copy the list; the missing cards onto your want list
function DeckButtons({title, main, extra, side, missing, note}) {
  const store = useDb();
  const [known, setKnown] = useState(0);
  useEffect(() => { let live = true; products(store.wants.map(w => w.pid)).then(() => live && setKnown(n => n + 1)); return () => { live = false; }; }, [store.wants]);
  void known;
  const wanted = new Set(store.wants.map(w => productNow(w.pid)).filter(Boolean).map(p => cleanName(p.name).toLowerCase()));
  const toWant = missing.filter(c => c.p && !wanted.has(cleanName(c.p.name).toLowerCase()));
  const want = () => {
    if (!toWant.length) { toast("They're all on your want list already"); return; }
    toast("Added " + plural(toWant.length, "card") + " to your want list", put("wants", toWant.map(c => ({id: uid(), pid: c.p.id, target: null, note}))));
  };
  const copy = () => {
    const sum = l => l.reduce((t, c) => t + c.k, 0);
    const part = (label, l) => l.length ? ["", label + " (" + sum(l) + ")", ...l.map(c => c.k + " " + c.name)] : [];
    const text = [title, ...part("Main Deck", main), ...part("Extra Deck", extra), ...part("Side Deck", side)].join("\n");
    const done = () => toast("Deck list copied"), fail = () => toast("Couldn't copy here");
    try { navigator.clipboard.writeText(text).then(done, fail); } catch (e) { fail(); }
  };
  return html`<div class="btn-row">
    ${toWant.length ? html`<button class="btn btn-ink" type="button" onClick=${want}>Add ${plural(toWant.length, "missing card")} to your want list</button>` : null}
    <button class="btn" type="button" onClick=${copy}>Copy the list</button></div>`;
}
function UpgradeRow({c}) {
  return html`<div class="row">
    ${c.p ? html`<a href=${"#/card/" + c.p.id} style="width:40px;display:block"><${Sleeve} p=${c.p}/></a>` : html`<span class="deck-nopic" aria-hidden="true"></span>`}
    <span style="min-width:0"><div class="row-title">${c.name}</div>
      <div class="row-sub">${[!c.english ? "Not printed in English yet" : "Need " + c.k + (c.have ? " more (you have " + c.have + " of " + c.t + ")" : c.t > 1 ? " (plays " + c.t + ")" : ""), "in " + c.rate + "% of its lists"].join(" · ")}</div></span>
    <span class="row-end">${c.m != null ? html`<div class="num">${money(c.m * c.k)}</div>` : c.english ? html`<div class="hint">No price</div>` : null}
      ${c.p ? html`<a class="hint" href=${tcgplayerUrl(c.p)} target="_blank" rel="noopener">Buy</a>` : null}</span></div>`;
}
// the deck as cards, how many of each on it
function BuiltGrid({title, cards}) {
  const n = cards.reduce((t, c) => t + c.k, 0);
  return html`<section class="section-h"><h2>${title} (${n})</h2></section>
    <${CardGrid} items=${cards} min=${70} keyOf=${c => c.name} renderItem=${c => {
      const pic = c.p ? html`<${Sleeve} p=${c.p} qty=${c.k}/>` : html`<div class="sleeve"><span class="stand-in">${c.name}</span>${c.k > 1 ? html`<span class="qty-badge">×${c.k}</span>` : null}</div>`;
      const inner = html`${pic}<div class="tile-meta"><div class="tile-name">${c.name}</div>${c.from ? html`<div class="tile-sub">${c.from === "staple" ? "Format staple" : "Usual list"}</div>` : null}</div>`;
      return c.p ? html`<a class="tile deck-tile" href=${"#/card/" + c.p.id}>${inner}</a>` : html`<div class="tile deck-tile">${inner}</div>`;
    }}/>`;
}
