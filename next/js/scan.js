// Finding cards on a picture: a scan with several cards laid on the glass, or one card with some scanner lid round it.
// The background is the colour round the picture's edge; a card is a patch unlike it (a pale card by its dark rim),
// its light text box and all (only what reaches the picture's edge counts as background), shaped like a card, filling
// the smallest rectangle round
// it. Each is measured: where its middle is, how wide and tall it is, and how far it's turned. A picture that's all
// card (cropped tight already) has none found, and is used whole.
export const CARD = 59 / 86;   // (a Yu-Gi-Oh! card's width to its height)
const LOOK = 1000;             // (looked for on a copy about this big: quick, and plenty to find a card on. Each of its
                               // pixels is the one of the picture's it stands for that's least like the background, so
                               // a card's thin dark rim still shows: a pale card, like a token, is found by it)
const UNLIKE = 34;             // (how far from the background's colour, in any of red, green or blue, a card's pixel is)

// the cards on a picture (a canvas or image): [{cx, cy, w, h, angle}] in its pixels, in reading order (top row first,
// left to right); w and h as the card stands (w < h), angle how far it's turned clockwise from upright (radians)
export function findCards(src) {
  const sw = src.width, sh = src.height, b = Math.max(1, Math.ceil(Math.max(sw, sh) / LOOK));
  let g = src.getContext ? src.getContext("2d", {willReadFrequently: true}) : null;
  if (!g) { const c = document.createElement("canvas"); c.width = sw; c.height = sh; g = c.getContext("2d", {willReadFrequently: true}); g.drawImage(src, 0, 0); }
  const full = g.getImageData(0, 0, sw, sh).data, bg = background(full, sw, sh);
  if (b === 1) return cardsIn(full, sw, sh, bg);
  // (each block of b x b pixels: its one least like the background)
  const W = Math.ceil(sw / b), H = Math.ceil(sh / b), px = new Uint8ClampedArray(W * H * 4), far = new Int16Array(W * H).fill(-1);
  for (let y = 0; y < sh; y++) {
    const row = ((y / b) | 0) * W;
    for (let x = 0, o = y * sw * 4; x < sw; x++, o += 4) {
      const d = Math.max(Math.abs(full[o] - bg[0]), Math.abs(full[o + 1] - bg[1]), Math.abs(full[o + 2] - bg[2])), t = row + ((x / b) | 0);
      if (d > far[t]) { far[t] = d; px[t * 4] = full[o]; px[t * 4 + 1] = full[o + 1]; px[t * 4 + 2] = full[o + 2]; px[t * 4 + 3] = 255; }
    }
  }
  return cardsIn(px, W, H, bg).map(r => ({cx: r.cx * b, cy: r.cy * b, w: r.w * b, h: r.h * b, angle: r.angle}));
}

// the background: the middle colour round the picture's edge
function background(px, W, H) {
  const edge = [];
  for (let x = 0; x < W; x++) edge.push(x, x + (H - 1) * W);
  for (let y = 1; y < H - 1; y++) edge.push(y * W, y * W + W - 1);
  const mid = ch => { const v = edge.map(i => px[i * 4 + ch]).sort((a, b) => a - b); return v[v.length >> 1]; };
  return [mid(0), mid(1), mid(2)];
}

// the work itself, on the pixels (RGBA, W x H), given the background's colour
export function cardsIn(px, W, H, bg) {
  const N = W * H;
  const edge = [];
  for (let x = 0; x < W; x++) edge.push(x, x + (H - 1) * W);
  for (let y = 1; y < H - 1; y++) edge.push(y * W, y * W + W - 1);
  bg = bg || background(px, W, H);
  const unlike = new Uint8Array(N);
  for (let i = 0, o = 0; i < N; i++, o += 4)
    if (Math.abs(px[o] - bg[0]) > UNLIKE || Math.abs(px[o + 1] - bg[1]) > UNLIKE || Math.abs(px[o + 2] - bg[2]) > UNLIKE) unlike[i] = 1;
  // (gaps of a pixel closed: a pale bit of a card's edge doesn't let the background in)
  const solid = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!unlike[y * W + x]) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < H && xx >= 0 && xx < W) solid[yy * W + xx] = 1;
    }
  }
  // the background: what's like it and reaches the edge
  const back = new Uint8Array(N), stack = [];
  for (const i of edge) if (!solid[i] && !back[i]) { back[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop(), x = i % W;
    if (x > 0 && !solid[i - 1] && !back[i - 1]) { back[i - 1] = 1; stack.push(i - 1); }
    if (x < W - 1 && !solid[i + 1] && !back[i + 1]) { back[i + 1] = 1; stack.push(i + 1); }
    if (i >= W && !solid[i - W] && !back[i - W]) { back[i - W] = 1; stack.push(i - W); }
    if (i < N - W && !solid[i + W] && !back[i + W]) { back[i + W] = 1; stack.push(i + W); }
  }
  // each patch of the rest: its size and its rim
  const seen = new Uint8Array(N), found = [];
  for (let s = 0; s < N; s++) {
    if (back[s] || seen[s]) continue;
    let area = 0;
    const rim = [];
    seen[s] = 1;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i - x) / W;
      area++;
      let atRim = false;
      for (const [n, ok] of [[i - 1, x > 0], [i + 1, x < W - 1], [i - W, y > 0], [i + W, y < H - 1]]) {
        if (!ok || back[n]) { atRim = true; continue; }
        if (!seen[n]) { seen[n] = 1; stack.push(n); }
      }
      if (atRim) rim.push(x + 0.5, y + 0.5);
    }
    if (area < N * 0.004) continue;   // (a speck)
    const r = smallestRect(rim);
    if (!r) continue;
    // card-shaped (give or take), and filling its rectangle; (the closing gap grew it by a pixel all round)
    r.w = Math.max(1, r.w - 2); r.h = Math.max(1, r.h - 2);
    const shape = r.w / r.h;
    if (shape < 0.6 || shape > 0.78 || area < 0.82 * r.w * r.h) continue;
    found.push(r);
  }
  // reading order: rows (a card starting more than half a card below a row's first starts a new row), left to right
  found.sort((a, b) => a.cy - b.cy);
  const rows = [];
  for (const r of found) {
    const row = rows[rows.length - 1];
    if (row && r.cy - row[0].cy < row[0].h / 2) row.push(r); else rows.push([r]);
  }
  return rows.flatMap(row => row.sort((a, b) => a.cx - b.cx));
}

// the smallest rectangle round some points ([x0, y0, x1, y1, ...]), as a card: {cx, cy, w, h, angle}, its long side
// up the picture as near as it goes (a card lying on its side: its top to the left)
export function smallestRect(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
  const h = hull(pts);
  if (h.length < 3) return null;
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const [x1, y1] = h[i], [x2, y2] = h[(i + 1) % h.length], len = Math.hypot(x2 - x1, y2 - y1);
    if (!len) continue;
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, y] of h) {
      const a = x * ux + y * uy, b = y * ux - x * uy;
      if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b;
    }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area) {
      const am = (a0 + a1) / 2, bm = (b0 + b1) / 2;
      best = {area, cx: am * ux - bm * uy, cy: am * uy + bm * ux, along: a1 - a0, across: b1 - b0, ux, uy};
    }
  }
  // the long side's direction, pointing up (or, exactly sideways, left)
  let lx, ly, w, hh;
  if (best.across >= best.along) { lx = -best.uy; ly = best.ux; w = best.along; hh = best.across; }
  else { lx = best.ux; ly = best.uy; w = best.across; hh = best.along; }
  if (ly > 1e-9 || (Math.abs(ly) <= 1e-9 && lx > 0)) { lx = -lx; ly = -ly; }
  return {cx: best.cx, cy: best.cy, w, h: hh, angle: Math.atan2(lx, -ly)};
}

function hull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

// how to show a found card in a W x H card-shaped frame, upright and filling it (the view photo.js lines up):
// {z, x, y, r, a}. (A hair inside its edges, so no scanner lid shows.)
export function viewFor(src, card, W, H) {
  const base = Math.max(W / src.width, H / src.height);
  const s = Math.max(W / (card.w * 0.99), H / (card.h * 0.99)), a = -card.angle;
  const dx = card.cx - src.width / 2, dy = card.cy - src.height / 2, cos = Math.cos(a), sin = Math.sin(a);
  return {z: s / base, x: -(cos * dx - sin * dy) * s / W, y: -(sin * dx + cos * dy) * s / W, r: 0, a};
}
