// The deck builder (Decks > Deck builder). Two ways to the best deck your cards make in a format:
//  - Card Vault's own: each deck type winning that format's tournaments, its usual list made from your cards; short of
//    40, more of your cards the format plays fill it (worker.js: build). The closest to the real lists first.
//  - Claude's: your cards the format plays, its deck types and its ban list go to Claude with your own Anthropic API key
//    (ai.js; put in Settings, kept on this phone only), and the deck it builds is held against your cards and the ban
//    list before it's shown (worker.js: checkDeck); if anything had to change, Claude gets one go at fixing it.
// Either can be built around one of your checklists (the chibi cards, say): its printings you have, exactly.
// Claude costs money, so it's sent as little as does the job: the cards the format plays (not your whole collection),
// the ones you're building around and their archetypes, card text only for cards newer than Claude knows; and the part
// that's the same each time goes first, marked for Anthropic to keep (cached) a few minutes, so a second request
// (Claude's fix, or another deck soon after) costs a fraction.
import {html, useState, useEffect, useRef, Icon, Sleeve, CardGrid, money, plural, cleanName, fmtDate, toast, uid, tcgplayerUrl} from "../ui.js";
import {useDb, put} from "../store.js";
import {buildDecks, aiBrief, checkDeck, products, productNow, useDataInfo, ownedFor, deckName} from "../data.js";
import {back, go} from "../nav.js";
import {MODELS, aiKeyNow, aiModel, setAiModel, askClaude, aiTrouble, costOf, noteSpent, aiBudget} from "../ai.js";

const STOCK_KEY = "cvn.deckStock", LAST_KEY = "cvn.aiDeck", AROUND_KEY = "cvn.buildAround";
const readLocal = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const keepLocal = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* (storage off) */ } };
const ownedKey = owned => owned.map(x => x[0] + ":" + x[1]).join(",");
const pct = b => b.need ? Math.round(100 * b.have / b.need) : 0;
export const cents = x => x < 0.995 ? Math.max(1, Math.round(x * 100)) + "¢" : "$" + x.toFixed(2);
// the checklist you're building around (on this phone), and its printings you have: {list, around: [product ids], cards, copies}
function useAround(owned) {
  const store = useDb();
  const lists = store.lists.filter(l => l.kind === "custom" && (l.pids || []).length);
  const [id, setId] = useState(() => readLocal(AROUND_KEY, ""));
  const list = lists.find(l => l.id === id) || null;
  const set = new Set(list ? list.pids : []), mine = owned.filter(([pid]) => set.has(pid));
  const pick = v => { setId(v); keepLocal(AROUND_KEY, v || null); };
  return {lists, list, pick, around: mine.map(x => x[0]), copies: mine.reduce((t, x) => t + x[1], 0)};
}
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
  const A = useAround(owned);
  const k = ownedKey(owned) + "|" + A.around.join(",");
  useEffect(() => {
    if (!F || !owned.length) return;
    let live = true;
    setGot(null);
    buildDecks(F.i, owned, undefined, A.around).then(r => live && setGot({for: F.i, k, r}), e => live && setGot({for: F.i, k, error: e.message}));
    return () => { live = false; };
  }, [F && F.i, k, info.ready]);
  if (!owned.length) return html`<div class="empty"><h2>Add cards first</h2><p>Once your cards are in Card Vault, the deck builder makes the best decks it can from them.</p>
    <a class="btn btn-ink" href="#/add"><${Icon} name="plus"/>Add cards</a></div>`;
  if (!F) return html`<p class="hint">No format has tournament decks yet.</p>`;
  const r = got && got.for === F.i && got.k === k ? got.r : null;
  const builds = r ? r.builds.filter(b => b.have || b.size) : [];
  const shown = more ? builds.slice(0, 20) : builds.slice(0, 6);
  const aName = A.list ? A.list.name : "";
  return html`<p class="hint builder-for">Building for <b>${F.name}</b>${f ? "" : ", today's format"}. Pick another format above.</p>
    <label class="field builder-around"><span>Build around</span>
      <select class="input" value=${A.list ? A.list.id : ""} onChange=${e => A.pick(e.target.value)} aria-label="Build around">
        <option value="">Nothing in particular</option>${A.lists.map(l => html`<option value=${l.id} key=${l.id}>${l.name}</option>`)}</select></label>
    <p class="hint" style="margin:-8px 0 14px">${A.list ? (A.around.length ? "Your " + plural(A.around.length, "printing") + " from " + aName + " (" + plural(A.copies, "copy", "copies")
        + "). The decks that play the most of them come first, and Claude fits in as many as make a strong deck." : "You don't have any of " + aName + "'s cards yet (graded ones aren't counted).")
      : A.lists.length ? "Pick one of your checklists to build around it, like your chibi cards." : "Make a checklist in Sets, like Chibi art cards, to build around it."}</p>
    <section class="section-h"><h2>Your best decks</h2>${r ? html`<span class="hint">From ${plural(r.decks, "tournament deck")}</span>` : null}</section>
    ${got && got.for === F.i && got.error ? html`<p class="hint">The deck builder couldn't run (${got.error}).</p>`
      : !r ? html`<p class="hint" role="status">Building from your cards…</p>`
      : !builds.length ? html`<p class="hint">None of your cards are played in ${F.name} decks yet.</p>`
      : html`<p class="hint" style="margin:-6px 0 10px">Each is a deck type's usual tournament list, made from your cards. The more of it you have, the higher it's listed.</p>
        <div class="rows">${shown.map(b => html`<a class="row deck-row built-row" key=${b.key} href=${"#/built/" + F.i + "?type=" + encodeURIComponent(b.key)}>
          <span class="deck-row-text"><div class="row-title">${deckName(b.type)}</div>
            <div class="row-sub">${[plural(b.lists, "tournament list"), b.size >= 40 ? "40 cards ready" : 40 - b.size + " short of 40", b.extraSize ? b.extraSize + " in the Extra Deck" : ""].filter(Boolean).join(" · ")}</div>
            ${A.list && A.around.length ? html`<div class="row-sub built-around">${b.aroundUsed ? "Plays " + b.aroundUsed + " of your " + aName : "Plays none of your " + aName}</div>` : null}
            <div class=${"bar" + (pct(b) === 100 ? " done" : "")} aria-hidden="true"><i style=${"width:" + pct(b) + "%"}></i></div></span>
          <span class="row-end"><div class="num">${pct(b)}%</div><div class="hint">of its usual list</div></span></a>`)}</div>
        ${builds.length > 6 && !more ? html`<div class="btn-row"><button class="btn" type="button" onClick=${() => setMore(true)}>Show more deck types</button></div>` : null}`}
    <${ClaudeBuilder} F=${F} owned=${owned} A=${A}/>`;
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
- If they name cards to build around, fit in as many of them as still make a strong deck, and build the engine around them. They don't all have to fit.
- Cards marked (Extra Deck) go in the Extra Deck. For cards newer than you know, go by the text given.

Write the strategy and how to play it in short, plain sentences for a collector who isn't a deck-building expert.`;
// the request in two parts: what's the same each time (cached by Anthropic for a few minutes), then this time's
function promptFor(b, wish, aroundName) {
  const ex = k => k === "e" ? " (Extra Deck)" : "";
  const fixed = ["Format: " + b.format.name + " (" + [b.format.kind, b.format.era ? b.format.era + " era" : ""].filter(Boolean).join(", ") + "). " + b.decks + " tournament decks from it below.", "",
    "The player's cards that this format's tournament decks play (name ×copies they have, up to 3):", ...b.cards.map(([n, q, k]) => n + " ×" + q + ex(k)), "",
    "Deck types winning in this format, the most played first, each with its usual list and how much of that list the player has:"];
  for (const t of b.types) {
    fixed.push("", "## " + t.type + " (" + plural(t.lists, "tournament list") + ", " + t.yours + "% of it theirs)", "Main: " + t.usual.main.map(([n, k]) => k + " " + n).join(", "));
    if (t.usual.extra.length) fixed.push("Extra: " + t.usual.extra.map(([n, k]) => k + " " + n).join(", "));
  }
  fixed.push("", "Staples: cards more than one deck type plays (share of decks playing it; most copies a deck plays):", ...b.staples.map(([n, share, max, e]) => n + ": " + share + "%, up to " + max + (e ? " (Extra Deck)" : "")));
  if (b.ban) {
    const of = n => b.ban.filter(x => x[1] === n).map(x => x[0]).join("; ") || "none";
    fixed.push("", "Ban list" + (b.banChecked ? " (as of " + String(b.banChecked).slice(0, 10) + ")" : "") + ":", "Forbidden: " + of(0), "Limited: " + of(1), "Semi-Limited: " + of(2));
  } else fixed.push("", "No ban list for this format: play no more copies of a card than its tournament decks do.");
  const now = [];
  if (b.around.length) now.push("Build around these: the player's " + aroundName + " (copies of these exact printings; copies of the card in all, up to 3):",
    ...b.around.map(([n, q, all, k]) => n + ": " + q + " of these" + (all > q ? " (" + all + " in all)" : "") + ex(k)), "");
  if (b.related.length) now.push("More of the player's cards, of those archetypes, supporting them, or matching what they asked for (name ×copies):", ...b.related.map(([n, q, k]) => n + " ×" + q + ex(k)), "");
  if (b.texts.length) now.push("Cards newer than you may know, with their text:", ...b.texts.map(([n, t]) => n + ": " + t), "");
  now.push("What the player asked for: " + (wish.trim() || (b.around.length ? "the strongest deck built around their " + aroundName + "." : "the strongest deck they can build.")));
  return {fixed: fixed.join("\n"), now: now.join("\n")};
}
const fixPrompt = problems => "Card Vault checked that deck against the player's cards and the ban list and had to change it:\n- " + problems.join("\n- ")
  + "\n\nPlease build the deck again with every card fixed, keeping to the rules: only their cards, no more copies than they have or the ban list allows, and a Main Deck of at least 40.";
// what had to change, for Claude's second go
function problemsOf(c) {
  const p = c.notes.slice();
  if (c.size < 40) p.push("The Main Deck has " + c.size + " cards that check out; it needs at least 40.");
  return p;
}

function ClaudeBuilder({F, owned, A}) {
  const key = aiKeyNow();
  const [wish, setWish] = useState("");
  const [model, setModel] = useState(aiModel);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const stop = useRef(null);
  const last = readLocal(LAST_KEY, null);
  const pick = m => { setModel(m); setAiModel(m); };
  const run = async () => {
    if (busy) return;
    setErr(""); setBusy("Getting your cards ready…");
    const ac = new AbortController();
    stop.current = ac;
    const timer = setTimeout(() => ac.abort(), 5 * 60 * 1000);
    let spent = 0;
    try {
      const aroundName = A.list ? A.list.name : "";
      const brief = await aiBrief(F.i, owned, A.around, wish);
      if (!brief || !(brief.cards.length + brief.around.length + brief.related.length)) { setErr("None of your cards are played in " + F.name + " yet."); return; }
      setBusy("Claude is building your deck. This can take a minute or two…");
      const parts = promptFor(brief, wish, aroundName);
      // (the part that's the same each time marked for Anthropic to keep a few minutes: Claude's fix reads it back for a fraction)
      const ask = {role: "user", content: [{type: "text", text: parts.fixed, cache_control: {type: "ephemeral"}}, {type: "text", text: parts.now}]};
      const first = await askClaude({key, model, system: SYSTEM, messages: [ask], schema: DECK_SCHEMA, signal: ac.signal});
      spent += costOf(model, first.usage);
      let deck = first.data, checked = await checkDeck(F.i, owned, deck, A.around), fixed = false;
      const problems = problemsOf(checked);
      if (problems.length) {
        setBusy("Claude is fixing a few cards…");
        const again = await askClaude({key, model, system: SYSTEM, signal: ac.signal, schema: DECK_SCHEMA,
          messages: [ask, {role: "assistant", content: first.text}, {role: "user", content: fixPrompt(problems)}]});
        spent += costOf(model, again.usage);
        deck = again.data; checked = await checkDeck(F.i, owned, deck, A.around); fixed = true;
      }
      keepLocal(LAST_KEY, {at: new Date().toISOString(), model, f: F.i, format: F.name, wish: wish.trim(), name: String(deck.name || ""), archetype: String(deck.archetype || ""),
        strategy: String(deck.strategy || ""), howToPlay: String(deck.howToPlay || ""), upgrades: Array.isArray(deck.upgrades) ? deck.upgrades.slice(0, 6) : [], fixed, checked,
        aroundName, cost: Math.round(spent * 10000) / 10000});
      go("built/claude");
    } catch (e) {
      setErr(aiTrouble(e));
    } finally {
      clearTimeout(timer);
      stop.current = null;
      // (what it cost, counted against the credit you typed in Settings: worked out from Anthropic's own token counts)
      if (spent > 0) noteSpent(model, spent);
      setBusy("");
    }
  };
  const chosen = MODELS.find(m => m[0] === model) || MODELS[0];
  const b = aiBudget(model);
  const budget = b.decks != null ? "About " + plural(b.decks, "deck") + " left on your credit (" + cents(b.left) + ")" + (b.last ? "; your last cost " + cents(b.last.cost) : "") + "."
    : b.last ? "Your last deck cost about " + cents(b.last.cost) + ". Put your Console credit in Settings to see about how many decks you have left."
    : "A deck costs about " + cents(b.each) + " with " + chosen[1] + ". Put your Console credit in Settings to see about how many decks you have left.";
  return html`<section class="section-h ai-head"><h2>Ask Claude</h2></section>
    <div class="ai-box">
      <p>Claude looks at your cards that ${F.name} decks play${A.list && A.around.length ? ", your " + A.list.name : ""} and the decks winning its tournaments, builds the strongest deck it can from your cards, and explains how it plays. Card Vault checks it against your cards and the ban list before showing it.</p>
      ${!key ? html`<p class="hint">To build with Claude, put your Anthropic API key in Settings. It's kept on this phone only, and each deck is charged to your Anthropic account.</p>
        <div class="btn-row"><a class="btn btn-ink" href="#/settings">Open Settings</a></div>`
      : html`<label class="field"><span>What kind of deck? (optional)</span>
          <input class="input" placeholder="Like: fast and aggressive, or one that uses my Blue-Eyes" value=${wish} onInput=${e => setWish(e.target.value)} aria-label="What kind of deck"/></label>
        <div class="field"><span>Claude model</span><div class="seg" role="group" aria-label="Claude model">${MODELS.map(([id, label]) => html`<button type="button" class="chip" key=${id} aria-pressed=${model === id} onClick=${() => pick(id)}>${label}</button>`)}</div>
          <span class="hint">${chosen[2]}</span></div>
        <button class="btn btn-ink btn-block" type="button" disabled=${!!busy} onClick=${run}>${busy ? "Building…" : A.list && A.around.length ? "Build my best deck around my " + A.list.name : "Build my best deck with Claude"}</button>
        <p class="hint ai-budget">${budget}</p>
        ${busy ? html`<p class="hint ai-busy" role="status">${busy} <button class="link" type="button" onClick=${() => stop.current && stop.current.abort()}>Stop</button></p>` : null}
        ${err ? html`<p class="ai-err" role="alert">${err}</p>` : null}`}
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
  const owned = ownedFor(store.items, readLocal(STOCK_KEY, true)), A = useAround(owned), k = ownedKey(owned) + "|" + A.around.join(",");
  const [got, setGot] = useState(null);
  useEffect(() => {
    let live = true;
    buildDecks(f, owned, type, A.around).then(r => live && setGot({r}), e => live && setGot({error: e.message}));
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
      <p>${b.size >= 40 ? "A full 40-card Main Deck" : "A Main Deck of " + b.size + ": " + (40 - b.size) + " short of 40"}${staples ? ", with " + plural(staples, "staple") + " other decks play too filling it out" : ""}.${b.extraSize ? " " + b.extraSize + " in the Extra Deck." : ""}${A.list && A.around.length ? " It plays " + b.aroundUsed + " of your " + A.list.name + "." : ""}</p>
      <${DeckButtons} title=${deckName(b.type) + " (" + F.name + ", from Card Vault's deck builder)"} main=${b.main} extra=${b.extra} side=${[]}
        missing=${b.missing} note=${"For " + deckName(b.type) + " (" + F.name + ")"}/></div>
    ${b.missing.length ? html`<section class="section-h"><h2>To make it more like the lists</h2><span class="hint">The most played first</span></section>
      <div class="rows">${b.missing.map(c => html`<${UpgradeRow} key=${c.name} c=${c}/>`)}</div>` : null}
    <${BuiltGrid} title="Main Deck" cards=${b.main} aroundName=${A.list ? A.list.name : ""}/>
    ${b.extra.length ? html`<${BuiltGrid} title="Extra Deck" cards=${b.extra} aroundName=${A.list ? A.list.name : ""}/>` : null}
    ${!got.r.ban && ["Advanced", "Traditional", "OCG"].includes(F.name) ? html`<p class="hint deck-foot">The ban list hasn't arrived yet: copies are kept to what ${F.name} decks play. It comes with the nightly update.</p>` : null}`;
}
function ClaudeDeck({d}) {
  const c = d.checked, model = (MODELS.find(m => m[0] === d.model) || [0, "Claude"])[1];
  return html`<p class="hint deck-where">${[d.format, d.archetype, "built by Claude " + model + " on " + fmtDate(d.at)].filter(Boolean).join(" · ")}</p>
    ${d.wish ? html`<p class="hint">You asked for: “${d.wish}”</p>` : null}
    <div class="deck-have">
      <p class="ai-strategy">${d.strategy}</p>
      <p>${c.size >= 40 ? c.size + " cards in the Main Deck" : "A Main Deck of " + c.size + ": " + (40 - c.size) + " short of 40"}${c.extraSize ? ", " + c.extraSize + " in the Extra Deck" : ""}${c.sideSize ? ", " + c.sideSize + " in the Side Deck" : ""}. Every card is one you have.${d.aroundName && c.aroundHave ? " It plays " + c.aroundUsed + " of your " + c.aroundHave + " " + d.aroundName + "." : ""}${d.cost ? " It cost about " + cents(d.cost) + "." : ""}</p>
      <${DeckButtons} title=${(d.name || "Claude's deck") + " (" + d.format + ", built by Claude)"} main=${c.main} extra=${c.extra} side=${c.side} missing=${[]} note=""/></div>
    ${c.notes.length ? html`<section class="section-h"><h2>What Card Vault changed</h2></section>
      <p class="hint" style="margin:-6px 0 8px">${d.fixed ? "Claude had a second go; these still didn't check out, so Card Vault fixed them:" : "Claude's deck didn't quite match your cards or the ban list:"}</p>
      <ul class="ai-notes">${c.notes.map(n => html`<li>${n}</li>`)}</ul>` : null}
    ${d.howToPlay ? html`<section class="section-h"><h2>How to play it</h2></section><p class="ai-howto">${d.howToPlay}</p>` : null}
    <${BuiltGrid} title="Main Deck" cards=${c.main} aroundName=${d.aroundName}/>
    ${c.extra.length ? html`<${BuiltGrid} title="Extra Deck" cards=${c.extra} aroundName=${d.aroundName}/>` : null}
    ${c.side.length ? html`<${BuiltGrid} title="Side Deck" cards=${c.side} aroundName=${d.aroundName}/>` : null}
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
function BuiltGrid({title, cards, aroundName}) {
  const n = cards.reduce((t, c) => t + c.k, 0);
  return html`<section class="section-h"><h2>${title} (${n})</h2></section>
    <${CardGrid} items=${cards} min=${70} keyOf=${c => c.name} renderItem=${c => {
      const pic = c.p ? html`<${Sleeve} p=${c.p} qty=${c.k}/>` : html`<div class="sleeve"><span class="stand-in">${c.name}</span>${c.k > 1 ? html`<span class="qty-badge">×${c.k}</span>` : null}</div>`;
      const sub = c.around && aroundName ? aroundName : c.from === "staple" ? "Format staple" : c.from ? "Usual list" : "";
      const inner = html`${pic}<div class="tile-meta"><div class="tile-name">${c.name}</div>${sub ? html`<div class=${"tile-sub" + (c.around ? " tile-around" : "")}>${sub}</div>` : null}</div>`;
      return c.p ? html`<a class="tile deck-tile" href=${"#/card/" + c.p.id}>${inner}</a>` : html`<div class="tile deck-tile">${inner}</div>`;
    }}/>`;
}
