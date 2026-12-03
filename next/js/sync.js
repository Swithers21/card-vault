// Sync between your devices (the Duo and the PC), through one file in your Google Drive, "Card Vault sync.json".
// Card Vault can only see files it made itself there (Google's "drive.file" access). Each record (a copy of a card,
// a master set, a want, a sale) keeps the newest of the two devices' versions, and a removal on one device removes it
// on the other. Your own device always keeps its records, so a sync never loses anything. Your own photos of cards
// (photos.js) go across too, each as a small picture in a "Card Vault photos" folder there.
// Signing in uses the website's sign-in page (../oauth.html), shared with the first Card Vault: one sign-in serves both.
import {useState, useEffect} from "./ui.js";
import {everything, takeIn, STORE_NAMES, sharedSettings, takeInSettings, onEdit} from "./store.js";
import {toSend, sent, toFetch, fetched, toTrash, trashDone} from "./photos.js";

const CLIENT_ID = "923006208047-15uv7rnc6a9srn2s8uqlbopfdr5hhuv5.apps.googleusercontent.com";   // (from ../config.js; not a secret)
const TOKEN_KEY = "cardvault.v2.gdriveToken", STATE_KEY = "cardvault.v2.gdriveState", PENDING_KEY = "cardvault.v2.gdrivePending";
const RETURN_KEY = "cardvault.v2.gdriveReturn";   // (where the sign-in page goes back to: here, not the first Card Vault)
const LINK_KEY = "cvn.sync";                     // {on, fileId, last}
const FILE = "Card Vault sync.json";
const FOLDER = "Card Vault photos", FOLDER_KEY = "cvn.photoFolder", FOLDER_TYPE = "application/vnd.google-apps.folder";
const API = "https://www.googleapis.com/drive/v3/", UPLOAD = "https://www.googleapis.com/upload/drive/v3/";
const GONE_KEEP = 120 * 864e5;

const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d; } catch (e) { return d; } };
const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* (storage off) */ } };
const token = () => { const t = read(TOKEN_KEY, null); return t && t.token && t.expiresAt > Date.now() + 20000 ? t.token : null; };

// what the screen shows: off, syncing, on (last synced), paused (sign in again), trouble (try again)
let status = {state: read(LINK_KEY, {}).on ? "on" : "off", last: read(LINK_KEY, {}).last || null, error: null};
const subs = new Set();
const setStatus = s => { status = Object.assign({}, status, s); subs.forEach(f => f()); };
export function useSync() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force(v => v + 1); subs.add(f); return () => subs.delete(f); }, []);
  return status;
}

// ---------- signing in (straight from a tap: it opens a window) ----------
export function signIn() {
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  const before = (read(TOKEN_KEY, {}) || {}).token || "";
  try { localStorage.setItem(STATE_KEY, state); } catch (e) { /* (sign-in can't finish) */ }
  const params = new URLSearchParams({client_id: CLIENT_ID, redirect_uri: new URL("../oauth.html", location.href).href,
    response_type: "token", scope: "https://www.googleapis.com/auth/drive.file", include_granted_scopes: "true", state});
  const url = "https://accounts.google.com/o/oauth2/v2/auth?" + params;
  keep(LINK_KEY, Object.assign(read(LINK_KEY, {}), {on: true}));
  const win = window.open(url, "cardvault-google", "popup,width=480,height=680");
  if (!win) {   // (no separate window allowed: sign in in this one; the sign-in page comes back here)
    try { localStorage.setItem(PENDING_KEY, "resume"); localStorage.setItem(RETURN_KEY, "next/"); } catch (e) { /* ignore */ }
    location.assign(url);
    return Promise.resolve(false);
  }
  return new Promise(resolve => {
    let done = false, ch = null;
    const fresh = () => { const t = token(); return !!t && t !== before; };
    const finish = ok => {
      if (done) return;
      done = true;
      clearInterval(poll); clearTimeout(giveUp);
      removeEventListener("storage", onStore);
      try { if (ch) ch.close(); } catch (e) { /* closed */ }
      resolve(ok);
      if (ok) syncNow();
    };
    const onStore = e => { if (e.key === TOKEN_KEY && fresh()) finish(true); };
    addEventListener("storage", onStore);
    try { ch = new BroadcastChannel("cardvault-google"); ch.onmessage = e => { if (e.data && e.data.ok && fresh()) finish(true); else if (e.data && e.data.error) finish(false); }; } catch (e) { /* (the storage event covers it) */ }
    const poll = setInterval(() => { if (fresh()) finish(true); }, 600);
    const giveUp = setTimeout(() => finish(fresh()), 5 * 60000);
  });
}
export function turnOff() {
  keep(LINK_KEY, {on: false});
  setStatus({state: "off", last: null, error: null});
}

// ---------- Drive ----------
async function drive(path, opts, t) {
  const r = await fetch(path, Object.assign({}, opts, {headers: Object.assign({Authorization: "Bearer " + t}, (opts && opts.headers) || {})}));
  if (r.status === 401 || r.status === 403) { const e = new Error("signed out"); e.signedOut = true; throw e; }
  return r;
}
async function findFile(t) {
  const link = read(LINK_KEY, {});
  if (link.fileId) {
    const r = await drive(API + "files/" + link.fileId + "?fields=id,trashed", {}, t);
    if (r.ok && !(await r.json()).trashed) return link.fileId;
  }
  const q = encodeURIComponent("name = '" + FILE + "' and trashed = false");
  const r = await drive(API + "files?q=" + q + "&fields=files(id,modifiedTime)&orderBy=modifiedTime desc&spaces=drive", {}, t);
  if (!r.ok) throw new Error("Drive said " + r.status);
  const f = (await r.json()).files || [];
  return f.length ? f[0].id : null;
}
async function upload(t, id, data) {
  const body = JSON.stringify(data);
  if (id) {
    const r = await drive(UPLOAD + "files/" + id + "?uploadType=media", {method: "PATCH", headers: {"Content-Type": "application/json"}, body}, t);
    if (!r.ok) throw new Error("Drive said " + r.status);
    return id;
  }
  const boundary = "cvn" + Math.random().toString(36).slice(2);
  const meta = {name: FILE, mimeType: "application/json", description: "Your cards, master sets, wants and sales, for Card Vault on your other devices."};
  const multi = "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) + "\r\n--" + boundary +
    "\r\nContent-Type: application/json\r\n\r\n" + body + "\r\n--" + boundary + "--";
  const r = await drive(UPLOAD + "files?uploadType=multipart&fields=id", {method: "POST", headers: {"Content-Type": "multipart/related; boundary=" + boundary}, body: multi}, t);
  if (!r.ok) throw new Error("Drive said " + r.status);
  return (await r.json()).id;
}

// ---------- your photos: each a picture of its own in the "Card Vault photos" folder ----------
async function photoFolder(t) {
  const known = read(FOLDER_KEY, null);
  if (known) {
    const r = await drive(API + "files/" + known + "?fields=id,trashed", {}, t);
    if (r.ok && !(await r.json()).trashed) return known;
  }
  const q = encodeURIComponent("name = '" + FOLDER + "' and mimeType = '" + FOLDER_TYPE + "' and trashed = false");
  const r = await drive(API + "files?q=" + q + "&fields=files(id)&spaces=drive", {}, t);
  if (!r.ok) throw new Error("Drive said " + r.status);
  const found = (await r.json()).files || [];
  let id = found.length ? found[0].id : null;
  if (!id) {
    const meta = {name: FOLDER, mimeType: FOLDER_TYPE, description: "Your own photos of cards, for Card Vault on your other devices."};
    const c = await drive(API + "files?fields=id", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(meta)}, t);
    if (!c.ok) throw new Error("Drive said " + c.status);
    id = (await c.json()).id;
  }
  keep(FOLDER_KEY, id);
  return id;
}
// photos taken here: sent (before the records go, so they go with where their pictures are)
async function sendPhotos(t) {
  const list = toSend();
  if (!list.length) return;
  const folder = await photoFolder(t);
  for (const {rec, blob} of list) {
    const boundary = "cvn" + Math.random().toString(36).slice(2);
    const meta = {name: "Card Vault photo " + (rec.number || rec.pid) + ".jpg", mimeType: "image/jpeg", parents: [folder], description: "Your photo of a card, for Card Vault."};
    const body = new Blob(["--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) + "\r\n--" + boundary +
      "\r\nContent-Type: image/jpeg\r\n\r\n", blob, "\r\n--" + boundary + "--"]);
    const r = await drive(UPLOAD + "files?uploadType=multipart&fields=id", {method: "POST", headers: {"Content-Type": "multipart/related; boundary=" + boundary}, body}, t);
    if (!r.ok) throw new Error("Drive said " + r.status);
    sent(rec, (await r.json()).id);
  }
}
// photos taken on the other device: their pictures fetched (one that isn't there any more: not asked for again this visit)
const missing = new Set();
async function fetchPhotos(t) {
  for (const rec of toFetch()) {
    if (missing.has(rec.file)) continue;
    const r = await drive(API + "files/" + rec.file + "?alt=media", {}, t);
    if (r.ok) fetched(rec, await r.blob()); else if (r.status === 404) missing.add(rec.file);
  }
}
// copies of photos you changed or removed: into the Drive's bin (where they can still be got back for a while)
async function trashPhotos(t) {
  for (const f of toTrash()) {
    const r = await drive(API + "files/" + f, {method: "PATCH", headers: {"Content-Type": "application/json"}, body: JSON.stringify({trashed: true})}, t);
    if (r.ok || r.status === 404) trashDone(f);
  }
}

// ---------- merging: each record, the newer of the two ----------
export function merge(mine, theirs) {
  const at = new Map();
  for (const r of theirs || []) if (r && r.id) at.set(r.id, r);
  const toHere = [];
  let toThere = false;
  for (const r of mine) {
    const o = at.get(r.id);
    if (!o || (r.mod || 0) > (o.mod || 0)) { at.set(r.id, r); toThere = true; }
    else if ((o.mod || 0) > (r.mod || 0)) toHere.push(o);
  }
  const mineIds = new Set(mine.map(r => r.id));
  for (const [id, o] of at) if (!mineIds.has(id)) toHere.push(o);
  const old = Date.now() - GONE_KEEP;
  return {all: [...at.values()].filter(r => !(r.gone && (r.mod || 0) < old)), toHere, toThere};
}

let running = null, again = false;
export function syncNow() {
  if (!read(LINK_KEY, {}).on) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    const t = token();
    if (!t) { setStatus({state: "paused"}); return; }
    setStatus({state: "syncing", error: null});
    try {
      await sendPhotos(t);
      const id = await findFile(t);
      let remote = null;
      if (id) {
        const r = await drive(API + "files/" + id + "?alt=media", {}, t);
        if (r.ok) { try { remote = await r.json(); } catch (e) { remote = null; } }
      }
      const out = {format: 1, app: "Card Vault (new)", saved: new Date().toISOString(), stores: {}, settings: sharedSettings()};
      let changedThere = !remote;
      for (const s of STORE_NAMES) {
        const m = merge(everything(s), remote && remote.stores ? remote.stores[s] : []);
        takeIn(s, m.toHere);
        out.stores[s] = m.all;
        if (m.toThere) changedThere = true;
      }
      if (remote && remote.settings) {
        takeInSettings(remote.settings);
        if ((sharedSettings().feesMod || 0) > (remote.settings.feesMod || 0)) changedThere = true;
      }
      out.settings = sharedSettings();
      const fileId = changedThere ? await upload(t, id, out) : id;
      await fetchPhotos(t);
      await trashPhotos(t);
      const last = new Date().toISOString();
      keep(LINK_KEY, {on: true, fileId, last});
      setStatus({state: "on", last, error: null});
    } catch (e) {
      setStatus(e.signedOut ? {state: "paused"} : {state: "trouble", error: e.message || String(e)});
    }
  })().finally(() => { running = null; if (again) { again = false; syncNow(); } });
  return running;
}

// ---------- when: on opening, coming back to the app, and a few seconds after a change ----------
let timer = 0, lastVisible = 0;
export const syncOn = () => !!read(LINK_KEY, {}).on;
export function startSync() {
  syncNow();
  onEdit(() => { if (!syncOn()) return; clearTimeout(timer); timer = setTimeout(syncNow, 3000); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && Date.now() - lastVisible > 30000) { lastVisible = Date.now(); syncNow(); }
    if (document.visibilityState === "hidden" && timer) { clearTimeout(timer); timer = 0; syncNow(); }
  });
  // (a sign-in finished in another window or tab)
  addEventListener("storage", e => { if (e.key === TOKEN_KEY && token() && status.state === "paused") syncNow(); });
}
