// Reading a card's code (BLMM-EN045) off the camera or a photo: the card stood upright (lined up with the outline on
// the camera, or found on a photo: scan.js), the places a code is printed cut out (under the art on the right; on a
// Pendulum card, bottom left), each made black on white judged near each pixel, read (Tesseract, on this device: its
// files come with Card Vault and load the first time), and what's read matched to a real code (O for 0 and the like
// put right). The rarity isn't in the code: you pick it from the printings with that code.
import {findCards, CARD} from "./scan.js";

// ---------- the reader: Tesseract, loaded the first time it's needed ----------
const BASE = new URL("../vendor/tesseract-5.1.1/", import.meta.url).href;
let readerP = null;
// (the newer, quicker build where the phone can run it: WebAssembly SIMD)
const simd = () => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; } };
function script(src) {
  return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("couldn't load the reader")); document.head.appendChild(s); });
}
export function reader() {
  if (!readerP) readerP = (async () => {
    if (!window.Tesseract) await script(BASE + "tesseract.min.js");
    const w = await window.Tesseract.createWorker("eng", 1, {workerPath: BASE + "worker.min.js", corePath: BASE + (simd() ? "tesseract-core-simd-lstm.js" : "tesseract-core-lstm.js"),
      langPath: BASE, gzip: true, workerBlobURL: false});
    await w.setParameters({tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-", tessedit_pageseg_mode: "11"});
    return w;
  })().catch(e => { readerP = null; throw e; });
  return readerP;
}
export const readerLoaded = () => !!readerP;

// ---------- the card, upright ----------
// a card lined up with the camera's outline: the outline's part of the frame, about W wide
export function guided(src, box, W = 1000) {
  const c = document.createElement("canvas");
  c.width = W; c.height = Math.round(W / CARD);
  c.getContext("2d").drawImage(src, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
  return c;
}
// a card on a photo: found and stood upright (the whole photo, if it's all card)
export function onPhoto(img, W = 1000) {
  const found = findCards(img), c = document.createElement("canvas"), g = c.getContext("2d", {willReadFrequently: true});
  if (!found.length) { c.width = W; c.height = Math.round(W * img.height / img.width); g.drawImage(img, 0, 0, c.width, c.height); return c; }
  const k = found.slice().sort((a, b) => b.w * b.h - a.w * a.h)[0], s = W / k.w;
  c.width = W; c.height = Math.round(k.h * s);
  g.translate(c.width / 2, c.height / 2); g.rotate(-k.angle); g.scale(s, s); g.drawImage(img, -k.cx, -k.cy);
  return c;
}

// ---------- where a code is printed, cut out and made readable ----------
// (as parts of the card's width and height: under the art on the right; a Pendulum card's, bottom left)
export const PLACES = [{x0: .40, x1: .97, y0: .67, y1: .80}, {x0: .02, x1: .6, y0: .87, y1: .965}];
// a place, bigger and grey, its contrast stretched (flip: the card upside down)
export function cut(card, pl, up = 2, flip = false) {
  const W = card.width, H = card.height;
  let {x0, x1, y0, y1} = pl;
  if (flip) [x0, x1, y0, y1] = [1 - x1, 1 - x0, 1 - y1, 1 - y0];
  const sx = x0 * W, sy = y0 * H, sw = (x1 - x0) * W, sh = (y1 - y0) * H;
  const c = document.createElement("canvas"); c.width = Math.round(sw * up); c.height = Math.round(sh * up);
  const g = c.getContext("2d", {willReadFrequently: true});
  g.imageSmoothingQuality = "high";
  if (flip) { g.translate(c.width, c.height); g.rotate(Math.PI); }
  g.drawImage(card, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const im = g.getImageData(0, 0, c.width, c.height), d = im.data, grey = new Float32Array(d.length / 4);
  for (let i = 0; i < grey.length; i++) grey[i] = .3 * d[i * 4] + .59 * d[i * 4 + 1] + .11 * d[i * 4 + 2];
  const sorted = Array.from(grey).sort((a, b) => a - b), lo = sorted[Math.floor(sorted.length * .02)], hi = sorted[Math.floor(sorted.length * .98)], span = Math.max(1, hi - lo);
  for (let i = 0; i < grey.length; i++) { const v = Math.max(0, Math.min(255, (grey[i] - lo) / span * 255)); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  g.putImageData(im, 0, 0);
  return c;
}
// turned the little it takes (-4° to 4°) to make its rows of text level
export function level(src) {
  const W = src.width, H = src.height, small = document.createElement("canvas"), k = Math.min(1, 500 / W);
  small.width = Math.round(W * k); small.height = Math.round(H * k);
  const sg = small.getContext("2d", {willReadFrequently: true});
  let best = 0, bestScore = -1;
  for (let deg = -4; deg <= 4.01; deg += .5) {
    sg.setTransform(1, 0, 0, 1, 0, 0); sg.fillStyle = "#888"; sg.fillRect(0, 0, small.width, small.height);
    sg.translate(small.width / 2, small.height / 2); sg.rotate(deg * Math.PI / 180); sg.drawImage(src, -small.width / 2, -small.height / 2, small.width, small.height);
    const d = sg.getImageData(0, 0, small.width, small.height).data, rows = new Float32Array(small.height);
    for (let y = 0; y < small.height; y++) for (let x = 1; x < small.width; x++) { const o = (y * small.width + x) * 4; if (Math.abs(d[o] - d[o - 4]) > 40) rows[y]++; }
    let score = 0; for (const r of rows) score += r * r;
    if (score > bestScore) { bestScore = score; best = deg; }
  }
  if (!best) return src;
  const out = document.createElement("canvas"); out.width = W; out.height = H;
  const og = out.getContext("2d"); og.fillStyle = "#888"; og.fillRect(0, 0, W, H);
  og.translate(W / 2, H / 2); og.rotate(best * Math.PI / 180); og.drawImage(src, -W / 2, -H / 2);
  return out;
}
// black on white, judged near each pixel (one cut-off for the whole strip loses a code on a mid-tone frame between dark
// art and a white text box): text is this much darker than round it (light: lighter, for a code printed white on a
// dark frame). win: how far round, about two letters' height
export function binarize(src, win, light = false, k = .12) {
  const W = src.width, H = src.height, d = src.getContext("2d", {willReadFrequently: true}).getImageData(0, 0, W, H).data;
  const I = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += d[(y * W + x) * 4]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; } }
  const r = Math.max(4, Math.round(win / 2)), out = document.createElement("canvas"); out.width = W; out.height = H;
  const og = out.getContext("2d"), im = og.createImageData(W, H), od = im.data;
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1), n = (x1 - x0) * (y1 - y0);
      const mean = (I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) / n, v = d[(y * W + x) * 4];
      const text = light ? v > mean + 255 * k : v < mean - 255 * k;
      const o = (y * W + x) * 4; od[o] = od[o + 1] = od[o + 2] = text ? 0 : 255; od[o + 3] = 255;
    }
  }
  og.putImageData(im, 0, 0);
  return out;
}

// ---------- what was read: the real code it is ----------
// candidate codes in what was read, the likeliest first; OCR's usual mix-ups put right where only letters or only
// digits can be ("ENO45" is EN045)
const DIG = {O: "0", D: "0", Q: "0", I: "1", L: "1", T: "1", Z: "2", S: "5", B: "8", G: "6"}, LET = {"0": "O", "1": "I", "5": "S", "8": "B", "2": "Z", "6": "G"};
export function codesIn(text) {
  const out = [], t = String(text || "").toUpperCase().replace(/[—–_~]/g, "-").replace(/\s+/g, " ");
  // (as printed, then with a space either side of the dash, as it's sometimes read)
  const found = [...t.matchAll(/([A-Z0-9]{2,5})-([A-Z0-9]{3,7})/g), ...t.matchAll(/([A-Z0-9]{2,5}) ?- ?([A-Z0-9]{3,7})/g)];
  for (const m of found) {
    const pre = m[1], all = m[2];
    // (as read; a stray mark or two after it let go; or one extra character inside it dropped)
    const tries = [0, 1, 2].map(k => all.slice(0, all.length - k));
    for (let i = 0; i < all.length; i++) tries.push(all.slice(0, i) + all.slice(i + 1));
    for (const [rl, nl] of [[2, 3], [1, 3], [0, 3], [2, 2], [0, 2], [3, 2], [3, 1], [4, 1]]) for (const rest of tries) {
      if (rest.length !== rl + nl) continue;
      const reg = rest.slice(0, rl).split("").map(ch => LET[ch] || ch).join(""), num = rest.slice(rl).split("").map(ch => DIG[ch] || ch).join("");
      if (/^[A-Z]*$/.test(reg) && /^\d+$/.test(num)) out.push(pre + "-" + reg + num);
    }
  }
  return [...new Set(out)];
}
// the real code: exactly, after the usual mix-ups in the set's letters (O/0, I/1, S/5, B/8...), or by its end ("-EN001")
// when only one real code ends that way. known: a Set of real codes; ends: their ends -> the codes
const SWAP = {O: "0", "0": "O", I: "1", "1": "I", S: "5", "5": "S", B: "8", "8": "B", Z: "2", "2": "Z", G: "6", "6": "G", D: "0", Q: "0", L: "1", U: "0"};
export function endsOf(known) {
  const ends = new Map();
  for (const k of known) { const t = k.slice(k.indexOf("-")); if (!ends.has(t)) ends.set(t, []); ends.get(t).push(k); }
  return ends;
}
export function matchCode(text, known, ends) {
  for (const c of codesIn(text)) {
    if (known.has(c)) return c;
    const [pre, rest] = c.split("-");
    const opts = [pre];
    for (let i = 0; i < pre.length; i++) if (SWAP[pre[i]]) opts.push(pre.slice(0, i) + SWAP[pre[i]] + pre.slice(i + 1));
    for (const p of opts) if (known.has(p + "-" + rest)) return p + "-" + rest;
    for (let i = 0; i < pre.length; i++) for (let j = i + 1; j < pre.length; j++) if (SWAP[pre[i]] && SWAP[pre[j]]) {
      const p = pre.slice(0, i) + SWAP[pre[i]] + pre.slice(i + 1, j) + SWAP[pre[j]] + pre.slice(j + 1);
      if (known.has(p + "-" + rest)) return p + "-" + rest;
    }
    if (ends) { const hits = ends.get("-" + rest); if (hits && hits.length === 1 && hits[0].endsWith(pre.slice(-1) + "-" + rest)) return hits[0]; }
  }
  return null;
}

// ---------- reading a card ----------
// card: the card upright (a canvas). {code, tried: [what was read...]} (code null: none found)
export async function readCard(card, known, ends, ocr) {
  ocr = ocr || (async c => (await (await reader()).recognize(c)).data.text);
  const tried = [], codeH = card.height * .0165 * 2;
  for (const pl of PLACES) for (const flip of [false, true]) {
    const region = level(cut(card, pl, 2, flip));
    for (const light of [false, true]) {
      const text = await ocr(binarize(region, codeH * 2, light));
      tried.push(text.trim());
      const hit = matchCode(text, known, ends);
      if (hit) return {code: hit, tried};
    }
  }
  return {code: null, tried};
}
