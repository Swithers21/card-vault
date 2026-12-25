// Settings > Appearance: how the app looks on this device. Light or dark; a theme (Classic, ones inspired by Yu-Gi-Oh!'s
// card types, attributes and rarity finishes, or your own) and its pattern; your own picture behind everything (from
// your phone, or one of your card photos), dimmed, blurred and placed as you like; a theme made from your picture's
// colours, or one you make; and a look sent to your other devices (with sync on) or taken from them. All of it is kept
// on this device (looks.js); the cards' pictures never change.
import {html, useState, useEffect, useRef, Icon, plural, toast} from "../ui.js";
import {db, useDb, setSetting} from "../store.js";
import {back} from "../nav.js";
import {THEMES, FAMILIES, PATTERNS, readLook, setLook, themeOf, swatchOf, darkNow, readyPicture, keepPicture, dropPicture, pictureNow, pictureKept,
  themeFromPicture, toOklch, oklch, palette} from "../looks.js";
import {savePhoto, removePhoto, ownPhoto} from "../photos.js";
import {syncOn} from "../sync.js";

const MODES = [["auto", "Match my phone"], ["light", "Light"], ["dark", "Dark"]];
// (Classic: the app's own colours, as app.css has them)
const CLASSIC = {light: {acrylic: "#E4E7EC", case: "#F8F9FB", hair: "#CDD2DA", ink: "#1A1D24", ink3: "#6B7180", accent: "#1A1D24", pattern: "none"},
  dark: {acrylic: "#1B1E24", case: "#252932", hair: "#3A404C", ink: "#EDEFF3", ink3: "#959CAA", accent: "#EDEFF3", pattern: "none"}};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lookName = look => { const t = themeOf(look.scheme, look); return (t ? t.name : "Classic") + (look.bg && look.bg.on ? ", your picture" : ""); };

function Swatch({t, on, dark, onPick}) {
  const p = t ? swatchOf(t, dark) : CLASSIC[dark ? "dark" : "light"];
  return html`<button type="button" class="look-swatch" aria-pressed=${on} aria-label=${t ? t.name : "Classic"} onClick=${onPick}>
    <span class="look-swatch-art" style=${"background-color:" + p.acrylic + ";background-image:" + p.pattern}>
      <span class="look-swatch-case" style=${"background:" + p.case + ";border-color:" + p.hair}><i style=${"background:" + p.ink}></i><i style=${"background:" + p.ink3}></i><b style=${"background:" + p.accent}></b></span></span>
    <span class="look-swatch-name">${t ? t.name : "Classic"}</span></button>`;
}

export function AppearanceScreen() {
  const store = useDb();
  const [look, setL] = useState(readLook);
  const [, redraw] = useState(0);
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState(null);
  const [sendName, setSendName] = useState("");
  const [busy, setBusy] = useState("");
  const file = useRef(null), frame = useRef(null);
  const change = c => setL(setLook(c));
  // (the phone switching light and dark while you're here)
  useEffect(() => { const m = matchMedia("(prefers-color-scheme: dark)"), f = () => redraw(n => n + 1); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  const dark = darkNow(), spec = themeOf(look.scheme, look), mine = look.mine || [], bg = look.bg || {}, bars = look.bars || {};
  // (your own bar colour, to start: the theme's accent)
  const ownBar = (spec ? palette(spec, dark).accent : dark ? "#3A404C" : "#1A1D24").toLowerCase();
  const hasPic = !!(bg.on && pictureNow());
  const usePicture = async blob => {
    setBusy("Getting your picture ready…");
    try {
      await keepPicture(blob);
      change({bg: Object.assign({dim: 0.45, blur: 0, x: 50, y: 50}, bg, {on: true})});
      toast("Your picture is behind everything now");
    } catch (e) { toast("That picture couldn't be used"); }
    setBusy("");
  };
  const chose = async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try { await usePicture(await readyPicture(f)); } catch (err) { setBusy(""); toast("That file isn't a picture Card Vault can use"); }
  };
  const removePic = async () => { await dropPicture(); change({bg: Object.assign({}, bg, {on: false})}); toast("Your picture is taken away"); };
  const place = e => {
    const r = frame.current && frame.current.getBoundingClientRect();
    if (!r || !(e.buttons || e.type === "pointerdown")) return;
    change({bg: Object.assign({}, bg, {x: Math.round(clamp((e.clientX - r.left) / r.width * 100, 0, 100)), y: Math.round(clamp((e.clientY - r.top) / r.height * 100, 0, 100))})});
  };
  const fromPicture = async () => {
    const kept = await pictureKept();
    if (!kept) return;
    const t = await themeFromPicture(kept.blob, "From my picture");
    change({mine: mine.concat(t), scheme: t.id});
    toast("A theme from your picture's colours: it's under Yours");
  };
  // (making your own: from the theme you're on)
  const startDraft = () => {
    const s = spec || {hue: 250, tint: 0.6, accentHue: 250, accentChroma: 0.13, pattern: ""};
    setDraft({name: "", main: oklch(0.55, 0.1, s.hue), accent: oklch(0.55, s.accentChroma || 0.13, s.accentHue == null ? s.hue : s.accentHue), tint: Math.round(100 * (s.tint == null ? 1 : s.tint)), pattern: s.pattern || ""});
  };
  const draftSpec = d => { const [, mc, mh] = toOklch(d.main), [, ac, ah] = toOklch(d.accent); return {id: "my-" + Date.now().toString(36), name: d.name.trim() || "My theme", family: "Yours",
    hue: Math.round(mh), tint: d.tint / 100 * clamp(mc / 0.08, 0.3, 1.4), accentHue: Math.round(ah), accentChroma: clamp(ac, 0.06, 0.2), pattern: d.pattern}; };
  const saveDraft = () => { const t = draftSpec(draft); change({mine: mine.concat(t), scheme: t.id}); setDraft(null); toast("Saved " + t.name + ": it's under Yours"); };
  const deleteMine = id => { change({mine: mine.filter(t => t.id !== id), scheme: look.scheme === id ? "" : look.scheme}); toast("Theme deleted"); };
  // (your other devices: through your settings, its picture with your photos)
  const looks = store.settings.looks || [];
  const send = async () => {
    const name = sendName.trim() || lookName(look);
    let pic = null;
    if (hasPic) {
      const kept = await pictureKept();
      if (kept) { pic = -(1 + Date.now() % 1e9); savePhoto({id: pic, number: "look " + name}, kept.blob); }
    }
    const entry = {id: "lk" + Date.now().toString(36), name, at: new Date().toISOString(), scheme: look.scheme || "", spec: spec && spec.family === "Yours" ? spec : null,
      pattern: look.pattern !== false, theme: look.theme || "auto", bg: hasPic ? {on: true, dim: bg.dim, blur: bg.blur, x: bg.x, y: bg.y} : null, pic, bars: look.bars || null};
    setSetting("looks", looks.concat(entry).slice(-12));
    setSendName("");
    toast("Sent \\u201c" + name + "\\u201d: it'll be on your other devices once they sync");
  };
  const take = async e => {
    const next = {scheme: e.scheme, pattern: e.pattern, theme: e.theme || "auto", mine, bars: e.bars || {}};
    if (e.spec && !mine.some(t => t.id === e.spec.id)) next.mine = mine.concat(e.spec);
    if (e.bg && e.pic != null) {
      const u = ownPhoto(e.pic);
      if (!u) { toast("Its picture hasn't come from Google Drive yet: try again after the next sync"); return; }
      try { await keepPicture(await (await fetch(u)).blob()); next.bg = Object.assign({}, e.bg, {on: true}); } catch (err) { toast("Its picture couldn't be read"); return; }
    } else next.bg = Object.assign({}, bg, {on: false});
    change(next);
    toast("Using \\u201c" + e.name + "\\u201d on this device");
  };
  const drop = e => { setSetting("looks", looks.filter(x => x.id !== e.id)); if (e.pic != null) removePhoto({id: e.pic}); toast("Removed \\u201c" + e.name + "\\u201d from your devices' looks"); };
  const ownPics = store.photos.filter(r => r.pid > 0 && ownPhoto(r.pid));
  const groups = [["", [null].concat(mine)], ...FAMILIES.map(f => [f, THEMES.filter(t => t.family === f)])];
  const patterned = spec && (spec.pattern || spec.backdrop);
  return html`
    <header class="top"><button class="icon-btn back" type="button" onClick=${() => back("settings")} aria-label="Back"><${Icon} name="back"/></button><h1>Appearance</h1></header>
    <p class="hint" style="margin-top:0">Kept on this device only, so each of your devices can look its own way. Your cards' pictures never change.</p>
    <div class="look-preview" aria-hidden="true">
      <div class="row"><span class="code">MZMU</span><span><div class="row-title">Maze of Muertos</div><div class="row-sub">68 of 101 cards</div><div class="bar"><i style="width:67%"></i></div></span><span class="row-end"><div class="num gain">+$12.40</div><div class="num loss">−$3.10</div></span></div>
      <div class="btn-row"><span class="btn btn-ink">Main button</span><span class="btn">Button</span><span class="chip" aria-pressed="true">Picked</span><span class="chip">Not</span></div>
    </div>
    <section class="section-h"><h2>Light or dark</h2></section>
    <div class="seg" role="group" aria-label="Light or dark">${MODES.map(([k, l]) => html`<button type="button" class="chip" key=${k} aria-pressed=${(look.theme || "auto") === k} onClick=${() => change({theme: k})}>${l}</button>`)}</div>
    <section class="section-h"><h2>Theme</h2><span class="hint">${spec ? spec.name : "Classic"}</span></section>
    ${groups.map(([f, list]) => html`<div class="look-family" key=${f || "classic"}>${f ? html`<h3>${f}</h3>` : mine.length ? html`<h3>Classic and yours</h3>` : null}
      <div class="look-swatches">${list.map(t => html`<${Swatch} key=${t ? t.id : "classic"} t=${t} dark=${dark} on=${t ? look.scheme === t.id : !spec} onPick=${() => change({scheme: t ? t.id : ""})}/>`)}</div></div>`)}
    ${spec && spec.family === "Yours" ? html`<div class="btn-row"><button class="btn btn-quiet" type="button" onClick=${() => deleteMine(spec.id)}>Delete ${spec.name}</button></div>` : null}
    ${patterned ? html`<div class="seg" role="group" aria-label="Pattern" style="margin-top:12px">
      <button type="button" class="chip" aria-pressed=${look.pattern !== false} onClick=${() => change({pattern: true})}>Pattern on</button>
      <button type="button" class="chip" aria-pressed=${look.pattern === false} onClick=${() => change({pattern: false})}>Pattern off</button></div>` : null}

    <section class="section-h"><h2>Top and bottom bars</h2></section>
    <div class="seg" role="group" aria-label="Bar style">
      <button type="button" class="chip" aria-pressed=${bars.style !== "solid"} onClick=${() => change({bars: Object.assign({}, bars, {style: "clear"})})}>See-through</button>
      <button type="button" class="chip" aria-pressed=${bars.style === "solid"} onClick=${() => change({bars: Object.assign({}, bars, {style: "solid"})})}>Solid</button></div>
    <div class="seg" role="group" aria-label="Bar colour" style="margin-top:10px">
      <button type="button" class="chip" aria-pressed=${!bars.color || bars.color === "theme"} onClick=${() => change({bars: Object.assign({}, bars, {color: "theme"})})}>Theme's</button>
      <button type="button" class="chip" aria-pressed=${bars.color === "accent"} onClick=${() => change({bars: Object.assign({}, bars, {color: "accent"})})}>Accent</button>
      <button type="button" class="chip" aria-pressed=${!!bars.color && bars.color[0] === "#"} onClick=${() => change({bars: Object.assign({}, bars, {color: bars.mine || ownBar})})}>Your colour</button></div>
    ${bars.color && bars.color[0] === "#" ? html`<label class="field look-bar-colour"><span>Bar colour</span>
      <input type="color" value=${bars.color} aria-label="Bar colour" onInput=${e => change({bars: Object.assign({}, bars, {color: e.target.value, mine: e.target.value})})}/></label>` : null}
    <p class="hint">The words and icons on the bars change to stay easy to read on whatever colour they are.</p>

    <section class="section-h"><h2>Your background</h2></section>
    <input ref=${file} type="file" accept="image/*" hidden onChange=${chose} aria-label="Choose a picture"/>
    ${hasPic ? html`<div class="look-pic">
        <div ref=${frame} class="look-frame" style=${"aspect-ratio:" + innerWidth + "/" + innerHeight + ";background-image:url(\"" + pictureNow() + "\");background-position:" + (bg.x == null ? 50 : bg.x) + "% " + (bg.y == null ? 50 : bg.y) + "%"}
          onPointerDown=${place} onPointerMove=${place} role="img" aria-label="Your picture: tap where to centre it"><i style=${"opacity:" + (bg.dim == null ? 0.45 : bg.dim)}></i></div>
        <div class="look-sliders">
          <label class="field"><span>Dim it: ${Math.round(100 * (bg.dim == null ? 0.45 : bg.dim))}%</span><input type="range" min="0" max="90" step="5" value=${Math.round(100 * (bg.dim == null ? 0.45 : bg.dim))} aria-label="Dim the picture"
            onInput=${e => change({bg: Object.assign({}, bg, {dim: +e.target.value / 100})})}/></label>
          <label class="field"><span>Blur it: ${bg.blur || 0}</span><input type="range" min="0" max="24" step="2" value=${bg.blur || 0} aria-label="Blur the picture"
            onInput=${e => change({bg: Object.assign({}, bg, {blur: +e.target.value})})}/></label>
          <p class="hint">Tap or drag on the picture to choose the part that shows.</p></div></div>
      <div class="btn-row"><button class="btn" type="button" onClick=${() => file.current.click()}>Change picture</button>
        ${ownPics.length ? html`<button class="btn" type="button" onClick=${() => setPicking(true)}>Use a card photo</button>` : null}
        <button class="btn" type="button" onClick=${fromPicture}>Make a theme from my picture</button>
        <button class="btn btn-quiet" type="button" onClick=${removePic}>Remove picture</button></div>`
    : html`<p class="hint" style="margin-top:0">Put any picture behind the app: art you love, your binder, one of your card photos. You can dim and blur it so everything stays easy to read.</p>
      <div class="btn-row"><button class="btn btn-ink" type="button" disabled=${!!busy} onClick=${() => file.current.click()}>Choose a picture</button>
        ${ownPics.length ? html`<button class="btn" type="button" onClick=${() => setPicking(true)}>Use one of my card photos</button>` : null}</div>`}
    ${busy ? html`<p class="hint" role="status">${busy}</p>` : null}

    <section class="section-h"><h2>Make your own theme</h2></section>
    ${!draft ? html`<p class="hint" style="margin-top:0">Pick your own colours. Card Vault keeps every word readable on them.</p><div class="btn-row"><button class="btn" type="button" onClick=${startDraft}>Make a theme</button></div>`
    : html`<div class="look-maker">
        <label class="field"><span>Name</span><input class="input" value=${draft.name} placeholder="Like Withering TCG" aria-label="Theme name" onInput=${e => setDraft(Object.assign({}, draft, {name: e.target.value}))}/></label>
        <div class="look-maker-row">
          <label class="field"><span>Main colour</span><input type="color" value=${draft.main} aria-label="Main colour" onInput=${e => setDraft(Object.assign({}, draft, {main: e.target.value}))}/></label>
          <label class="field"><span>Accent</span><input type="color" value=${draft.accent} aria-label="Accent colour" onInput=${e => setDraft(Object.assign({}, draft, {accent: e.target.value}))}/></label>
          <${Swatch} t=${draftSpec(draft)} dark=${dark} on=${true} onPick=${() => {}}/></div>
        <label class="field"><span>How much colour: ${draft.tint}%</span><input type="range" min="20" max="160" step="10" value=${draft.tint} aria-label="How much colour" onInput=${e => setDraft(Object.assign({}, draft, {tint: +e.target.value}))}/></label>
        <label class="field"><span>Pattern</span><select class="input" value=${draft.pattern} aria-label="Pattern" onChange=${e => setDraft(Object.assign({}, draft, {pattern: e.target.value}))}>
          ${PATTERNS.map(([k, l]) => html`<option value=${k} key=${k || "none"}>${l}</option>`)}</select></label>
        <div class="btn-row"><button class="btn btn-ink" type="button" onClick=${saveDraft}>Save and use it</button><button class="btn btn-quiet" type="button" onClick=${() => setDraft(null)}>Cancel</button></div></div>`}

    <section class="section-h"><h2>Your other devices</h2></section>
    ${!syncOn() ? html`<p class="hint" style="margin-top:0">Turn on sync (Settings > Sync) to send this look to your other devices.</p>`
    : html`<p class="hint" style="margin-top:0">Send this look (with its picture) to your other devices, to use there when you like.</p>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center">
        <input class="input" value=${sendName} placeholder=${lookName(look)} aria-label="Name for this look" onInput=${e => setSendName(e.target.value)}/>
        <button class="btn btn-ink" type="button" onClick=${send}>Send to my other devices</button></div>`}
    ${looks.length ? html`<div class="rows look-shared">${looks.slice().reverse().map(e => html`<div class="row" key=${e.id}>
        <span class="look-thumb" style=${e.pic != null && ownPhoto(e.pic) ? "background-image:url(\"" + ownPhoto(e.pic) + "\")" : ""}></span>
        <span style="min-width:0"><div class="row-title">${e.name}</div><div class="row-sub">${[themeOf(e.scheme, {mine: e.spec ? [e.spec] : []}) ? themeOf(e.scheme, {mine: e.spec ? [e.spec] : []}).name : "Classic",
          e.pic != null ? "with a picture" : "", new Date(e.at).toLocaleDateString("en-US", {dateStyle: "medium"})].filter(Boolean).join(" · ")}</div></span>
        <span class="row-end look-shared-btns"><button class="btn" type="button" onClick=${() => take(e)}>Use here</button><button class="icon-btn" type="button" aria-label=${"Remove " + e.name} onClick=${() => drop(e)}><${Icon} name="close"/></button></span></div>`)}</div>` : null}

    ${picking ? html`<div class="scrim" onClick=${() => setPicking(false)}></div>
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="pickPhotoTitle"><div class="grabber"></div>
        <div class="sheet-head"><h2 id="pickPhotoTitle">Your card photos</h2><button class="icon-btn" type="button" onClick=${() => setPicking(false)} aria-label="Close"><${Icon} name="close"/></button></div>
        <p class="hint" style="margin-top:0">${plural(ownPics.length, "photo")} on this device. Tap one to put it behind everything.</p>
        <div class="look-photos">${ownPics.map(r => html`<button type="button" class="look-photo" key=${r.id} aria-label=${"Use the photo of " + (r.number || "a card")}
          onClick=${async () => { setPicking(false); try { await usePicture(await (await fetch(ownPhoto(r.pid))).blob()); } catch (e) { toast("That photo couldn't be read"); } }}><img src=${ownPhoto(r.pid)} alt=""/></button>`)}</div></div>` : null}`;
}
