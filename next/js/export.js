// Spreadsheets of what you keep: your collection, the shop's stock, your want list, your trades, and a master set's
// (or checklist's) cards, each a file any spreadsheet app opens (CSV: Excel, Numbers, Google Sheets), or straight into
// a Google Sheet in your Drive when sync is on. On the phone the file goes to its share sheet (Save to Files, Google
// Sheets, AirDrop); on the PC it downloads. Values are today's prices, as Card Vault shows them.
import {db} from "./store.js";
import {products, priceOf, copyValue, condName, setOf} from "./data.js";
import {checklistOf} from "./screens/sets.js";
import {html, useState, Icon, cleanName, labelOf, today, round2} from "./ui.js";
import {companyName} from "./grading.js";
import {syncOn, driveSheet} from "./sync.js";

const cell = v => { const t = v == null ? "" : String(v); return /[",\n\r]/.test(t) || /^\s|\s$/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
const num = v => v == null || !isFinite(v) ? "" : (+v).toFixed(2);
// rows to a CSV file's text (with the mark that tells spreadsheet apps it's UTF-8, for Japanese and Korean names)
export const csvOf = (head, rows) => "\ufeff" + [head].concat(rows).map(r => r.map(cell).join(",")).join("\r\n") + "\r\n";
const langOf = p => p && p.lang && p.lang !== "English" ? p.lang : "English";

// copies (your collection's, or the shop's stock): one row each
async function copiesFile(stock) {
  const list = db.items.filter(x => !!x.stock === stock);
  const prods = new Map((await products([...new Set(list.map(x => x.pid))])).filter(Boolean).map(p => [p.id, p]));
  const rows = list.map(x => ({x, p: prods.get(x.pid)})).filter(r => r.p)
    .sort((a, b) => setOf(a.p).localeCompare(setOf(b.p)) || String(a.p.number || "").localeCompare(String(b.p.number || ""), "en", {numeric: true}))
    .map(({x, p}) => {
      const each = copyValue(x, p), pr = priceOf(p, x.ed);
      return [cleanName(p.name), setOf(p), p.number || "", x.print || "", p.rarity || labelOf(p), x.ed || "", x.grade ? "" : condName(x.cond),
        x.grade ? companyName(x.grade.co) + " " + x.grade.g : x.grading ? "Away at " + companyName(x.grading.co) : "", langOf(p), x.qty, stock ? "" : x.place || "",
        num(x.paid), num(each), num(each == null ? null : round2(each * x.qty)), num(pr && pr.m), String(x.added || "").slice(0, 10), x.note || "", p.id];
    });
  const head = ["Card", "Set", "Card number", "Code on the card", "Rarity", "Edition", "Condition", "Graded", "Language", "Quantity", stock ? "" : "Place",
    "Paid each", "Value each", "Value total", "Market price (near mint)", "Added", "Note", "TCGplayer product"];
  if (stock) { head.splice(10, 1); rows.forEach(r => r.splice(10, 1)); }
  return csvOf(head, rows);
}
export const collectionFile = () => copiesFile(false);
export const stockFile = () => copiesFile(true);

export async function wantsFile() {
  const prods = new Map((await products(db.wants.map(w => w.pid))).filter(Boolean).map(p => [p.id, p]));
  const rows = db.wants.map(w => ({w, p: prods.get(w.pid)})).filter(r => r.p).sort((a, b) => cleanName(a.p.name).localeCompare(cleanName(b.p.name))).map(({w, p}) => {
    const pr = priceOf(p);
    return [cleanName(p.name), setOf(p), p.number || "", p.rarity || labelOf(p), langOf(p), num(w.target), num(pr && pr.m), num(pr && pr.low),
      w.target != null && pr && pr.m != null ? (pr.m <= w.target ? "Yes" : "No") : "", w.note || "", String(w.added || "").slice(0, 10), p.id];
  });
  return csvOf(["Card", "Set", "Card number", "Rarity", "Language", "Your price", "Market price", "Lowest listing", "At your price", "Note", "Added", "TCGplayer product"], rows);
}

export function tradesFile() {
  const side = l => (l || []).map(x => (x.name || "A card") + (x.qty > 1 ? " ×" + x.qty : "") + (x.ed ? " (" + x.ed + ", " + x.cond + ")" : " (" + x.cond + ")")).join("; ");
  const rows = db.trades.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map(t => [t.date, side(t.give), num(t.cashOut || 0), num(t.gave),
    side(t.get), num(t.cashIn || 0), num(t.got), num(round2((t.got || 0) - (t.gave || 0))), t.note || ""]);
  return csvOf(["Date", "You gave", "Your cash", "You gave, worth", "You got", "Their cash", "You got, worth", "Up or down", "Note"], rows);
}

// a master set's or checklist's cards: each one, whether you have it, how many, and its price
export async function checklistFile(list) {
  const cards = await checklistOf(list);
  const have = new Map();
  for (const x of db.items) if (!x.stock && x.qty > 0) have.set(x.pid, (have.get(x.pid) || 0) + x.qty);
  const rows = cards.map(p => { const pr = priceOf(p), n = have.get(p.id) || 0;
    return [p.number || "", cleanName(p.name), p.rarity || labelOf(p), p.tag === "token" ? "Token" : p.tag === "center" ? "Field center" : "Card", n ? "Yes" : "No", n, num(pr && pr.m), setOf(p), p.id]; });
  return csvOf(["Card number", "Card", "Rarity", "Kind", "Have it", "Copies", "Market price", "Set", "TCGplayer product"], rows);
}

// a name for the file: "Card Vault collection 2027-01-01.csv"
export const fileName = what => ("Card Vault " + what + " " + today()).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() + ".csv";

// the file to the phone's share sheet, or downloaded. Returns "shared", "downloaded" or "" (the share sheet closed)
export async function saveFile(name, text) {
  const blob = new Blob([text], {type: "text/csv;charset=utf-8"});
  const phone = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  let file = null;
  try { file = new File([blob], name, {type: "text/csv"}); } catch (e) { /* (no File here: downloaded instead) */ }
  if (phone && file && navigator.canShare && navigator.canShare({files: [file]})) {
    try { await navigator.share({files: [file], title: name.replace(/\.csv$/, "")}); return "shared"; }
    catch (e) { if (e && e.name === "AbortError") return ""; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return "downloaded";
}

// as a file, or a Google Sheet (when sync is on): chosen in Settings, kept on this device
const AS = "cvn.exportAs";
export const exportAs = () => { try { return localStorage.getItem(AS) === "sheet" && syncOn() ? "sheet" : "file"; } catch (e) { return "file"; } };
export const setExportAs = v => { try { localStorage.setItem(AS, v); } catch (e) { /* (off: a file) */ } };

// a button that makes one: what it's of (for its name), and how (make: the file's text); then where it went
export function ExportButton({label, what, make, quiet}) {
  const [st, setSt] = useState(null);   // {busy}, {link}, {text}
  const go = async () => {
    setSt({busy: true});
    try {
      const text = await make();
      if (exportAs() === "sheet") {
        try { setSt({link: await driveSheet(fileName(what).replace(/\.csv$/, ""), text)}); return; }
        catch (e) { if (e.signedOut) { setSt({text: "Google's sign-in has run out. Sign in again (Settings, Sync between your devices), then try again."}); return; } throw e; }
      }
      const how = await saveFile(fileName(what), text);
      setSt(how === "downloaded" ? {text: "Downloaded " + fileName(what) + "."} : null);
    } catch (e) { setSt({text: "Couldn't make the spreadsheet just now (" + (e.message || e) + ")."}); }
  };
  return html`<button class=${"btn" + (quiet ? " btn-quiet" : "")} type="button" disabled=${!!(st && st.busy)} onClick=${go}><${Icon} name="download"/>${st && st.busy ? "Making it…" : label}</button>
    ${st && st.link ? html`<p class="hint export-done" role="status">Made a Google Sheet in your Drive. <a href=${st.link} target="_blank" rel="noopener">Open it</a></p>`
      : st && st.text ? html`<p class="hint export-done" role="status">${st.text}</p>` : null}`;
}
