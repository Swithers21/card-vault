// Everything you keep, on this device (IndexedDB), and in memory while the app is open.
//   items  copies of cards you have: {id, pid (TCGplayer printing), ed (1st Edition...), cond, qty, paid (each), place,
//          stock (true: for sale in the shop), note, added, mod}
//   lists  master sets and checklists: {id, kind: "set", setId (TCGplayer's), tokens, extra: [pids], skip: [pids]}
//          or {id, kind: "custom", name, pids: [...]}
//   wants  cards you're after: {id, pid, target (price), note}
//   sales  what the shop sold: {id, date, pid, name, qty, price (each), fees, cost (each), channel, order, ref}
// A removed record stays as {id, gone: true, mod} so another device can learn it went (sync).
import {useState, useEffect} from "./ui.js";

const DB_NAME = "cardvault-next", STORES = ["items", "lists", "wants", "sales"];
export const db = {items: [], lists: [], wants: [], sales: [], settings: {}, worth: {}, loaded: false};
let idb = null, version = 0;
const subs = new Set();
export const subscribe = f => { subs.add(f); return () => subs.delete(f); };
const changed = () => { version++; subs.forEach(f => f()); };
export function useDb() {
  const [, force] = useState(0);
  const seen = version;   // (anything that changed between drawing and listening: drawn again)
  useEffect(() => { const off = subscribe(() => force(v => v + 1)); if (version !== seen) force(v => v + 1); return off; }, []);
  return db;
}

const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
function openDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, {keyPath: "id"});
      if (!r.result.objectStoreNames.contains("meta")) r.result.createObjectStore("meta", {keyPath: "k"});
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function load() {
  try {
    idb = await openDb();
    const tx = idb.transaction([...STORES, "meta"]);
    const [lists, meta] = await Promise.all([Promise.all(STORES.map(s => req(tx.objectStore(s).getAll()))), req(tx.objectStore("meta").getAll())]);
    STORES.forEach((s, i) => { db[s] = lists[i].filter(x => !x.gone); });
    for (const m of meta) if (m.k === "settings") db.settings = m.v || {}; else if (m.k === "worth") db.worth = m.v || {};
  } catch (e) {
    // (private browsing on some phones: works for this visit only)
    console.warn("Card Vault: saving is off on this device", e);
  }
  db.loaded = true;
  changed();
}
function write(store, recs) {
  if (!idb) return;
  try {
    const tx = idb.transaction(store, "readwrite"), os = tx.objectStore(store);
    for (const r of recs) os.put(r);
  } catch (e) { console.warn("Card Vault: couldn't save", e); }
}
// Adds or changes records; returns an Undo
export function put(store, recs) {
  recs = Array.isArray(recs) ? recs : [recs];
  const list = db[store], before = recs.map(r => list.find(x => x.id === r.id) || null), now = Date.now();
  const saved = recs.map(r => Object.assign({}, r, {mod: now}));
  db[store] = list.filter(x => !saved.some(r => r.id === x.id)).concat(saved);
  write(store, saved);
  changed();
  return () => {
    const t = Date.now();
    const back = saved.map((r, i) => before[i] ? Object.assign({}, before[i], {mod: t}) : {id: r.id, gone: true, mod: t});
    db[store] = db[store].filter(x => !saved.some(r => r.id === x.id)).concat(back.filter(x => !x.gone));
    write(store, back);
    changed();
  };
}
// Removes records; returns an Undo
export function remove(store, ids) {
  ids = new Set(Array.isArray(ids) ? ids : [ids]);
  const gone = db[store].filter(x => ids.has(x.id)), now = Date.now();
  db[store] = db[store].filter(x => !ids.has(x.id));
  write(store, gone.map(x => ({id: x.id, gone: true, mod: now})));
  changed();
  return () => put(store, gone);
}
function writeMeta(k, v) { if (!idb) return; try { idb.transaction("meta", "readwrite").objectStore("meta").put({k, v}); } catch (e) { /* (saving off) */ } }
export function setSetting(k, v) {
  db.settings = Object.assign({}, db.settings, {[k]: v});
  writeMeta("settings", db.settings);
  changed();
}
// the collection's value each day it was opened (for the line under the total)
export function noteWorth(day, value) {
  if (db.worth[day] === value) return;
  const w = Object.assign({}, db.worth, {[day]: value});
  const days = Object.keys(w).sort();
  while (days.length > 400) delete w[days.shift()];
  db.worth = w;
  writeMeta("worth", w);
}
