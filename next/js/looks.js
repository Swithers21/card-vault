// The app's look on this device: light or dark, a theme (Classic; one inspired by Yu-Gi-Oh!'s card types, attributes
// or rarity finishes; or your own), its pattern, and your own background picture. Kept on this device only (localStorage
// "cvn.look"; the picture in this device's own IndexedDB "cvn-device", never synced). "Send to my other devices" puts a
// copy of a look in your settings (its picture with your photos, through Google Drive) for your other devices to apply.
//
// Each theme's colours are worked out here from a few numbers (a hue, how strongly it's tinted, an accent), in OKLCH,
// then nudged until every text colour reads clearly on its surfaces (WCAG AA or better), in light and in dark: the app's
// own colour variables (app.css) take them. The themes are original colours and patterns (no Konami artwork or logos).
// The cards' pictures are never touched.

// ---------- colour ----------
const toLin = c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const toGam = c => c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function labToLin(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
const hex = rgb => "#" + rgb.map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
// a colour from OKLCH (lightness 0-1, chroma, hue in degrees); its chroma eased off until it fits the screen's colours
export function oklch(L, C, h) {
  let c = Math.max(0, C);
  for (let i = 0; i < 40; i++) {
    const r = h * Math.PI / 180, lin = labToLin(L, c * Math.cos(r), c * Math.sin(r));
    if (lin.every(v => v >= -0.0005 && v <= 1.0005)) return hex(lin.map(v => toGam(clamp(v, 0, 1))));
    c *= 0.88;
  }
  return hex(labToLin(L, 0, 0).map(v => toGam(clamp(v, 0, 1))));
}
const rgbOf = h => [1, 3, 5].map(i => parseInt(String(h).slice(i, i + 2), 16) / 255);
// a colour's OKLCH: [lightness, chroma, hue]
export function toOklch(h) {
  const [r, g, b] = rgbOf(h).map(toLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360];
}
const lum = h => { const [r, g, b] = rgbOf(h).map(toLin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
// how well one colour reads on another (1 to 21; 4.5 is WCAG AA for text)
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

// ---------- themes ----------
// {id, name, family, hue, tint (how strongly the surfaces take the hue; 1 is normal), accentHue, accentChroma, pattern, backdrop}
const T = (id, name, family, hue, tint, accentHue, accentChroma, pattern, backdrop) => ({id, name, family, hue, tint, accentHue, accentChroma, pattern, backdrop: backdrop || ""});
export const FAMILIES = ["Card types", "Attributes", "Rarity finishes"];
export const THEMES = [
  T("spell", "Spell", "Card types", 170, 1.2, 168, 0.13, "sparkle"),
  T("trap", "Trap", "Card types", 350, 1.2, 352, 0.17, "shards"),
  T("fusion", "Fusion", "Card types", 305, 1.2, 305, 0.16, "swirl"),
  T("synchro", "Synchro", "Card types", 235, 0.5, 232, 0.11, "rings"),
  T("xyz", "Xyz", "Card types", 275, 0.9, 82, 0.13, "stars"),
  T("link", "Link", "Card types", 252, 1.3, 250, 0.16, "hex"),
  T("ritual", "Ritual", "Card types", 258, 1.4, 255, 0.15, "runes"),
  T("pendulum", "Pendulum", "Card types", 160, 0.9, 50, 0.15, "", "pendulum"),
  T("normal", "Normal", "Card types", 85, 1.3, 70, 0.12, "grain"),
  T("effect", "Effect", "Card types", 55, 1.3, 50, 0.15, "", "rays"),
  T("dark", "DARK", "Attributes", 300, 1.1, 302, 0.15, "dots"),
  T("light", "LIGHT", "Attributes", 92, 1.1, 80, 0.12, "", "rays"),
  T("fire", "FIRE", "Attributes", 35, 1.4, 33, 0.18, "embers"),
  T("water", "WATER", "Attributes", 228, 1.3, 222, 0.14, "waves"),
  T("earth", "EARTH", "Attributes", 65, 1.0, 135, 0.11, "topo"),
  T("wind", "WIND", "Attributes", 160, 1.1, 165, 0.12, "streaks"),
  T("divine", "DIVINE", "Attributes", 88, 1.2, 78, 0.13, "", "rays"),
  T("secret", "Secret Rare", "Rarity finishes", 290, 0.5, 325, 0.16, "", "foil"),
  T("gold", "Gold Rare", "Rarity finishes", 82, 1.3, 75, 0.13, "", "gold"),
  T("ghost", "Ghost Rare", "Rarity finishes", 225, 0.4, 220, 0.09, "", "holo"),
  T("starlight", "Starlight Rare", "Rarity finishes", 268, 1.0, 280, 0.15, "stars", "foil"),
];
export const PATTERNS = [["", "None"], ["sparkle", "Sparkles"], ["shards", "Shards"], ["swirl", "Swirls"], ["rings", "Rings"], ["stars", "Stars"], ["hex", "Hexagons"],
  ["runes", "Circles"], ["grain", "Grain"], ["dots", "Dots"], ["embers", "Embers"], ["waves", "Waves"], ["topo", "Contours"], ["streaks", "Streaks"]];

// the colours for a theme in light or dark: the app's colour variables, each text colour nudged until it reads
const FIXED = {gain: ["#0D7A44", "#3DD68C"], loss: ["#C2202E", "#FF6B6B"]};
export function palette(spec, dark) {
  const h = spec.hue || 0, t = spec.tint == null ? 1 : spec.tint, ah = spec.accentHue == null ? h : spec.accentHue, ac = spec.accentChroma == null ? 0.14 : spec.accentChroma;
  const c = (L, k, hh) => oklch(L, k * t, hh == null ? h : hh);
  const p = dark ? {acrylic: c(0.19, 0.022), case: c(0.245, 0.024), case2: c(0.285, 0.026), hair: c(0.355, 0.026), sleeve: c(0.315, 0.024)}
    : {acrylic: c(0.925, 0.022), case: c(0.985, 0.007), case2: c(0.952, 0.014), hair: c(0.86, 0.022), sleeve: c(0.885, 0.02)};
  // (text: darker on light, lighter on dark, until it reads on the surfaces and the pressed ones)
  const fit = (L, k, min, hh, kk) => {
    let col = oklch(L, kk == null ? k * t : kk, hh == null ? h : hh);
    for (let i = 0; i < 80 && (contrast(col, p.case) < min || contrast(col, p.case2) < min - 0.4 || contrast(col, p.acrylic) < min - 0.3); i++) {
      L = clamp(L + (dark ? 0.01 : -0.01), 0, 1);
      col = oklch(L, kk == null ? k * t : kk, hh == null ? h : hh);
    }
    return col;
  };
  p.ink = fit(dark ? 0.95 : 0.25, dark ? 0.012 : 0.05, 11);
  p.ink2 = fit(dark ? 0.8 : 0.44, dark ? 0.022 : 0.04, 6.2);
  p.ink3 = fit(dark ? 0.72 : 0.52, dark ? 0.024 : 0.035, 4.8);
  p.onInk = dark ? p.acrylic : p.case;
  // (the accent: the tab you're on, progress, the focus ring: reads like text on the surfaces)
  p.accent = fit(dark ? 0.78 : 0.52, 0, 4.8, ah, ac);
  p.onAccent = contrast("#FFFFFF", p.accent) >= contrast("#14161B", p.accent) ? "#FFFFFF" : "#14161B";
  for (const k of ["gain", "loss"]) {
    const [L, C, hh] = toOklch(FIXED[k][dark ? 1 : 0]);
    p[k] = fit(L, 0, 4.8, hh, C);
  }
  p.focus = p.accent;
  return p;
}

// ---------- patterns: original, drawn here; in the theme's ink, faint ----------
const svg = (w, hgt, body) => "url(\"data:image/svg+xml," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='" + w + "' height='" + hgt + "'>" + body + "</svg>") + "\")";
function hexPath(cx, cy, r) {
  let d = "";
  for (let i = 0; i < 6; i++) { const a = (60 * i + 30) * Math.PI / 180; d += (i ? "L" : "M") + (cx + r * Math.cos(a)).toFixed(1) + " " + (cy + r * Math.sin(a)).toFixed(1); }
  return d + "Z";
}
const star = (x, y, s) => "M" + x + " " + (y - s) + "Q" + x + " " + y + " " + (x + s) + " " + y + "Q" + x + " " + y + " " + x + " " + (y + s) + "Q" + x + " " + y + " " + (x - s) + " " + y + "Q" + x + " " + y + " " + x + " " + (y - s) + "Z";
export function patternOf(name, ink, alpha) {
  const st = "fill='none' stroke='" + ink + "' stroke-opacity='" + alpha + "' stroke-width='1.2'", fl = "fill='" + ink + "' fill-opacity='" + alpha + "'";
  switch (name) {
    case "hex": { const r = 18, w = Math.sqrt(3) * r; return svg(w.toFixed(1), 3 * r, "<path " + st + " d='" + [[w / 2, r * 0.5], [0, 2 * r], [w, 2 * r], [w / 2, 3.5 * r], [0, -r], [w, -r]].map(([x, y]) => hexPath(x, y, r)).join("") + "'/>"); }
    case "stars": return svg(150, 150, "<path " + fl + " d='" + [[18, 22, 5], [92, 14, 3], [130, 60, 6], [52, 70, 3], [16, 118, 4], [84, 112, 7], [138, 138, 3], [60, 140, 2.5]].map(a => star(...a)).join("") + "'/>");
    case "rings": return svg(140, 140, "<g " + st + ">" + [16, 34, 52, 70].map(r => "<circle cx='0' cy='0' r='" + r + "'/><circle cx='140' cy='140' r='" + r + "'/>").join("") + "</g>");
    case "swirl": return svg(120, 120, "<g " + st + "><path d='M60 60m-6 0a6 6 0 1 1 12 0a12 12 0 1 1-24 0a18 18 0 1 1 36 0a24 24 0 1 1-48 0'/><path d='M0 0q30 10 20 40M120 120q-30-10-20-40'/></g>");
    case "runes": return svg(120, 120, "<g " + st + "><circle cx='60' cy='60' r='30'/><circle cx='60' cy='60' r='21'/>" +
      Array.from({length: 12}, (_, i) => { const a = i * 30 * Math.PI / 180; return "<path d='M" + (60 + 21 * Math.cos(a)).toFixed(1) + " " + (60 + 21 * Math.sin(a)).toFixed(1) + "L" + (60 + 30 * Math.cos(a)).toFixed(1) + " " + (60 + 30 * Math.sin(a)).toFixed(1) + "'/>"; }).join("") + "</g>");
    case "sparkle": return svg(96, 96, "<g " + fl + ">" + [[14, 18, 4], [60, 10, 2.5], [80, 52, 5], [34, 58, 3], [12, 84, 2.5], [66, 86, 3.5]].map(([x, y, s]) => "<path d='M" + x + " " + (y - s) + "L" + (x + s * 0.6) + " " + y + "L" + x + " " + (y + s) + "L" + (x - s * 0.6) + " " + y + "Z'/>").join("") + "</g>");
    case "shards": return svg(130, 130, "<g " + st + "><path d='M10 20L44 8L30 46Z'/><path d='M80 30L118 52L86 66Z'/><path d='M24 90L58 76L52 118Z'/><path d='M96 96L124 112L100 126Z'/></g>");
    case "grain": return svg(64, 64, "<g " + fl + ">" + [[5, 7], [22, 3], [40, 12], [57, 5], [12, 26], [31, 33], [50, 24], [8, 46], [26, 52], [45, 44], [60, 58], [36, 61]].map(([x, y]) => "<circle cx='" + x + "' cy='" + y + "' r='0.9'/>").join("") + "</g>");
    case "dots": return svg(22, 22, "<circle " + fl + " cx='11' cy='11' r='1.3'/>");
    case "embers": return svg(160, 160, "<g " + fl + ">" + [[20, 140, 2.2], [48, 112, 1.4], [76, 150, 2.8], [110, 120, 1.8], [140, 146, 1.2], [30, 70, 1.2], [94, 80, 2], [130, 40, 1.4], [60, 30, 1], [12, 20, 1.6]].map(([x, y, r]) => "<circle cx='" + x + "' cy='" + y + "' r='" + r + "'/>").join("") + "</g>");
    case "waves": return svg(120, 36, "<path " + st + " d='M0 18q15-12 30 0t30 0t30 0t30 0'/>");
    case "topo": return svg(200, 200, "<g " + st + ">" + [26, 46, 66, 86].map((r, i) => "<path d='M" + (100 - r) + " 100c0-" + (r * 0.7) + " " + (r * 0.5) + "-" + r + " " + r + "-" + (r * 0.95) + "s" + r + " " + (r * 0.4) + " " + r + " " + (r * 0.95 + i * 2) + "s-" + (r * 0.4) + " " + r + "-" + r + " " + r + "s-" + r + "-" + (r * 0.4) + "-" + r + "-" + r + "Z'/>").join("") + "</g>");
    case "streaks": return svg(140, 140, "<g " + st + " stroke-linecap='round'><path d='M10 40l40-16M70 20l34-14M40 100l50-20M96 76l30-12M8 130l36-14M90 136l30-12'/></g>");
    default: return "";
  }
}
// a theme's backdrop behind everything: gradients for the finishes and a few themes, over its surface colour
function backdropOf(name, dark, p) {
  const a = dark ? 0.16 : 0.26;
  switch (name) {
    case "foil": return "linear-gradient(115deg,rgba(255,159,216," + a + "),rgba(255,226,122," + a + ") 25%,rgba(143,245,201," + a + ") 50%,rgba(134,196,255," + a + ") 75%,rgba(201,162,255," + a + "))";
    case "gold": return "linear-gradient(120deg,rgba(184,134,43," + a * 0.8 + "),rgba(242,210,122," + a + ") 35%,rgba(255,243,196," + a * 0.6 + ") 50%,rgba(230,187,85," + a + ") 65%,rgba(167,119,34," + a * 0.8 + "))";
    case "holo": return "linear-gradient(160deg,rgba(220,235,255," + a + "),rgba(240,240,255,0) 40%,rgba(210,255,245," + a * 0.8 + ") 70%,rgba(235,220,255," + a + "))";
    case "rays": return "repeating-conic-gradient(from 0deg at 50% -20%," + p.accent + "1A 0deg 3deg,transparent 3deg 12deg)";
    case "pendulum": return "linear-gradient(180deg," + oklch(dark ? 0.4 : 0.85, 0.08, 160) + "55," + "transparent 45%,transparent 55%," + oklch(dark ? 0.42 : 0.86, 0.09, 50) + "55)";
    default: return "";
  }
}

// ---------- this device's look ----------
const LOOK_KEY = "cvn.look", CSS_KEY = "cvn.lookCss";
export function readLook() { try { return JSON.parse(localStorage.getItem(LOOK_KEY) || "{}") || {}; } catch (e) { return {}; } }
const keepLook = l => { try { localStorage.setItem(LOOK_KEY, JSON.stringify(l)); } catch (e) { /* (storage off: for this visit) */ } };
// a theme by its id: a built-in one, or one of yours
export const themeOf = (id, look) => THEMES.find(t => t.id === id) || ((look || readLook()).mine || []).find(t => t.id === id) || null;
const VARS = {acrylic: "acrylic", case: "case", case2: "case-2", hair: "hair", ink: "ink", ink2: "ink-2", ink3: "ink-3", onInk: "on-ink", gain: "gain", loss: "loss", sleeve: "sleeve",
  focus: "focus", accent: "accent", onAccent: "on-accent"};
function block(spec, dark, pattern) {
  const p = palette(spec, dark);
  const v = Object.entries(VARS).map(([k, n]) => "--" + n + ":" + p[k]);
  v.push("--need:" + p.loss);
  const pat = pattern && spec.pattern ? patternOf(spec.pattern, p.ink, dark ? 0.1 : 0.075) : "";
  const back = spec.backdrop ? backdropOf(spec.backdrop, dark, p) : "";
  v.push("--pattern:" + ([pat, back].filter(Boolean).join(",") || "none"));
  return v.join(";");
}
const modes = (light, dark) => ":root{" + light + "}:root[data-theme=\"dark\"]{" + dark + "}@media (prefers-color-scheme:dark){:root:not([data-theme=\"light\"]){" + dark + "}}";
// the theme's style: its light colours, its dark ones (chosen, or the phone's); then the bars'
export function lookCss(look) {
  const spec = themeOf(look.scheme, look), pattern = look.pattern !== false;
  return (spec ? modes(block(spec, false, pattern), block(spec, true, pattern)) : "") + barsCss(look);
}
// a colour for the bars, nudged lighter or darker until white or near-black words read on it (4.5:1): {bar, on}
export function readableBar(hex) {
  let [L, C, h] = toOklch(hex), bar = String(hex).toUpperCase();
  const pick = b => contrast("#FFFFFF", b) >= contrast("#14161B", b) ? "#FFFFFF" : "#14161B";
  let on = pick(bar);
  for (let i = 0; i < 80 && contrast(on, bar) < 4.5; i++) { L = clamp(L + (on === "#FFFFFF" ? -0.01 : 0.01), 0, 1); bar = oklch(L, C, h); on = pick(bar); }
  return {bar, on};
}
// the bars' colours: nothing for the theme's own; the theme's accent (light and dark); or yours
function barVars(bar, on) {
  return "--bar-top:" + bar + ";--bar-bottom:" + bar + ";--on-bar-top:" + on + ";--on-bar-bottom:color-mix(in srgb," + on + " 76%," + bar + ");--bar-active:" + on +
    ";--bar-edge:color-mix(in srgb," + on + " 18%," + bar + ")";
}
const CLASSIC_ACCENT = [{accent: "#1A1D24", onAccent: "#F8F9FB"}, {accent: "#EDEFF3", onAccent: "#1B1E24"}];
export function barColours(look, dark) {
  const b = look.bars || {}, spec = themeOf(look.scheme, look);
  if (!b.color || b.color === "theme") return null;
  if (b.color === "accent") { const p = spec ? palette(spec, dark) : CLASSIC_ACCENT[dark ? 1 : 0]; return {bar: p.accent, on: p.onAccent}; }
  return readableBar(b.color);
}
function barsCss(look) {
  const l = barColours(look, false), d = barColours(look, true);
  return l ? modes(barVars(l.bar, l.on), barVars(d.bar, d.on)) : "";
}
// the colours a swatch shows: the theme's, in the mode you're seeing
export const swatchOf = (spec, dark) => { const p = palette(spec, dark); return Object.assign(p, {pattern: [spec.pattern ? patternOf(spec.pattern, p.ink, dark ? 0.16 : 0.12) : "", spec.backdrop ? backdropOf(spec.backdrop, dark, p) : ""].filter(Boolean).join(",") || "none"}); };
export const darkNow = () => { const d = document.documentElement.dataset.theme; return d === "dark" || (d !== "light" && matchMedia("(prefers-color-scheme: dark)").matches); };

// puts the look on the page: light or dark, text size, the theme's colours and pattern, the picture behind
export function applyLook(look) {
  look = look || readLook();
  const d = document.documentElement;
  if (look.theme === "light" || look.theme === "dark") d.dataset.theme = look.theme; else delete d.dataset.theme;
  if (look.text && look.text !== "normal") d.dataset.text = look.text; else delete d.dataset.text;
  if (look.bars && look.bars.style === "solid") d.dataset.bars = "solid"; else delete d.dataset.bars;
  const css = lookCss(look);
  let st = document.getElementById("cvn-look");
  if (!st) { st = document.createElement("style"); st.id = "cvn-look"; document.head.appendChild(st); }
  st.textContent = css;
  try { if (css) localStorage.setItem(CSS_KEY, css); else localStorage.removeItem(CSS_KEY); } catch (e) { /* (off) */ }
  // (the phone's bar at the top, in the theme's colour)
  const spec = themeOf(look.scheme, look);
  const metas = document.querySelectorAll("meta[name=theme-color]");
  const bl = barColours(look, false), bd = barColours(look, true);
  if (metas.length === 2) { metas[0].content = bl ? bl.bar : spec ? palette(spec, false).acrylic : "#E4E7EC"; metas[1].content = bd ? bd.bar : spec ? palette(spec, true).acrylic : "#1B1E24"; }
  showPicture(look);
}
export function setLook(changes) {
  const look = Object.assign(readLook(), changes);
  keepLook(look);
  applyLook(look);
  return look;
}

// ---------- your own background picture: this device only ----------
let ddb = null, bgUrl = null, bgV = null;
function openDevice() {
  if (ddb) return Promise.resolve(ddb);
  return new Promise(res => {
    try {
      const r = indexedDB.open("cvn-device", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv", {keyPath: "id"});
      r.onsuccess = () => { ddb = r.result; res(ddb); };
      r.onerror = () => res(null);
    } catch (e) { res(null); }
  });
}
const kv = async (mode, f) => { const x = await openDevice(); if (!x) return null; return new Promise(res => { try { const q = f(x.transaction("kv", mode).objectStore("kv")); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } }); };
export const pictureNow = () => bgUrl;
// the picture, as kept: {id: "bg", v, blob}
export const pictureKept = () => kv("readonly", s => s.get("bg"));
export async function keepPicture(blob) {
  const v = Date.now().toString(36);
  await kv("readwrite", s => s.put({id: "bg", v, blob}));
  if (bgUrl) URL.revokeObjectURL(bgUrl);
  bgUrl = URL.createObjectURL(blob); bgV = v;
  return v;
}
export async function dropPicture() { await kv("readwrite", s => s.delete("bg")); if (bgUrl) URL.revokeObjectURL(bgUrl); bgUrl = null; bgV = null; }
export async function startLook() {
  const look = readLook();
  if (look.bg && look.bg.on) {
    const kept = await pictureKept();
    if (kept && kept.blob) { bgUrl = URL.createObjectURL(kept.blob); bgV = kept.v; }
  }
  applyLook(look);
}
function showPicture(look) {
  const d = document.documentElement, bg = look.bg || {};
  let el = document.querySelector(".look-bg");
  if (!(bg.on && bgUrl)) { delete d.dataset.bg; if (el) el.remove(); return; }
  if (!el) { el = document.createElement("div"); el.className = "look-bg"; el.setAttribute("aria-hidden", "true"); document.body.prepend(el); }
  d.dataset.bg = "picture";
  el.style.backgroundImage = "url(\"" + bgUrl + "\")";
  el.style.backgroundPosition = clamp(bg.x == null ? 50 : +bg.x, 0, 100) + "% " + clamp(bg.y == null ? 50 : +bg.y, 0, 100) + "%";
  d.style.setProperty("--bg-dim", String(clamp(bg.dim == null ? 0.45 : +bg.dim, 0, 0.9)));
  d.style.setProperty("--bg-blur", clamp(+bg.blur || 0, 0, 24) + "px");
  void bgV;
}
// a picture made ready: turned the right way, no bigger than 2400 pixels across (plenty for any screen), as a JPEG
export async function readyPicture(file) {
  const img = await new Promise((res, rej) => { const u = URL.createObjectURL(file), i = new Image(); i.onload = () => { URL.revokeObjectURL(u); res(i); }; i.onerror = () => { URL.revokeObjectURL(u); rej(new Error("not a picture")); }; i.src = u; });
  const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
  cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
  return new Promise(res => cv.toBlob(b => res(b), "image/jpeg", 0.86));
}
// a theme from a picture's colours: the hue most of it leans to for the surfaces, its boldest for the accent
export async function themeFromPicture(blob, name) {
  const img = await new Promise((res, rej) => { const u = URL.createObjectURL(blob), i = new Image(); i.onload = () => { URL.revokeObjectURL(u); res(i); }; i.onerror = () => rej(new Error("not a picture")); i.src = u; });
  const cv = document.createElement("canvas");
  cv.width = 48; cv.height = 48;
  const g = cv.getContext("2d", {willReadFrequently: true});
  g.drawImage(img, 0, 0, 48, 48);
  const px = g.getImageData(0, 0, 48, 48).data, weight = new Array(36).fill(0), chroma = new Array(36).fill(0), count = new Array(36).fill(0);
  let x = 0, y = 0, cs = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    const [, C, h] = toOklch("#" + [px[i], px[i + 1], px[i + 2]].map(v => v.toString(16).padStart(2, "0")).join(""));
    n++; cs += C;
    if (C < 0.02) continue;
    x += C * Math.cos(h * Math.PI / 180); y += C * Math.sin(h * Math.PI / 180);
    const b = Math.floor(h / 10) % 36;
    weight[b] += C * C; chroma[b] += C; count[b]++;
  }
  // (the surfaces: the hue the picture leans to overall; the accent: its boldest colour that covers a fair part of it)
  const hue = Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360);
  let top = 0;
  for (let i = 1; i < 36; i++) if (weight[i] > weight[top]) top = i;
  const bold = count[top] ? chroma[top] / count[top] : 0.1;
  return {id: "my-" + Date.now().toString(36), name: name || "From my picture", family: "Yours", hue, tint: clamp((cs / n) / 0.04, 0.4, 1.6),
    accentHue: count[top] ? top * 10 + 5 : hue, accentChroma: clamp(bold * 1.3, 0.09, 0.19), pattern: ""};
}
