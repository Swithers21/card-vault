// Price alerts on your phone, sent by the nightly price update on GitHub, so nothing has to be open: when a card on
// your want list drops to your price, and when the ban list changes for a card you own or want. They come through the
// free ntfy app (the old Card Vault's alerts did too), on its "topic": a name only you know, like a password.
//
// What the nightly update needs (your want list with your prices, the names of cards you own, your topic, and what
// to alert about: nothing else, no places, prices paid or notes) is kept in your Google Drive as a locked file,
// locked with a key (AES-GCM) that only you and GitHub have: Card Vault shows it once set up, and you save it as the
// repository secret CARDVAULT_ALERTS. The file is shared as "anyone with the link", which is how the nightly update
// reads it without your Google sign-in; without the key it's unreadable. It's written again whenever what it holds
// changes (on either device: the settings sync). cloud_alerts.py, at the top of the repository, reads it.
import {html, useState, useEffect, Icon, cleanName} from "./ui.js";
import {db, useDb, setSetting, onEdit} from "./store.js";
import {products} from "./data.js";
import {syncOn, useSync, newAlertsFile, writeAlertsFile} from "./sync.js";

const NTFY = "https://ntfy.sh/";
const SITE = "https://swithers21.github.io/card-vault/next/";
const HASH_KEY = "cvn.alertsHash";   // (this device) what was last written, so it's written only when it changes
const OLD_SETTINGS = "cardvault.v2.settings";   // (the old Card Vault's, on this device: its topic, to start from)
export const topicOk = t => /^[A-Za-z0-9_-]{8,64}$/.test(String(t || ""));
export const alertsNow = () => Object.assign({wants: true, bans: true, topic: "", fileId: "", key: ""}, db.settings.alerts || {});
const setAlerts = ch => setSetting("alerts", Object.assign(alertsNow(), ch));
export function newTopic() {
  const a = crypto.getRandomValues(new Uint8Array(16));
  return "cardvault-" + Array.from(a, b => (b % 36).toString(36)).join("");
}
export function oldTopic() {
  try { const t = (JSON.parse(localStorage.getItem(OLD_SETTINGS) || "{}") || {}).ntfyTopic; return topicOk(t) ? t : ""; } catch (e) { return ""; }
}

const b64 = bytes => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
const b64url = bytes => b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));
export const secretOf = a => a.fileId + "." + a.key;

// what the nightly update needs, and nothing more
export async function payload(off) {
  const a = alertsNow();
  if (off) return JSON.stringify({app: "next", kind: "alerts", v: 2, off: true, settings: {ntfyTopic: a.topic}});
  const pids = [...new Set(db.wants.map(w => w.pid).concat(db.items.map(x => x.pid)))];
  const prods = new Map((await products(pids)).filter(Boolean).map(p => [p.id, p]));
  const wants = db.wants.map(w => { const p = prods.get(w.pid); return p ? {pid: w.pid, name: cleanName(p.name), number: p.number || "", target: w.target == null ? null : +w.target} : null; })
    .filter(Boolean).sort((x, y) => x.pid - y.pid);
  const seen = new Set(), cards = [];
  for (const x of db.items) { const p = prods.get(x.pid); if (!p || p.kind === "sealed") continue; const c = {name: cleanName(p.name), lang: p.lang || "English"}, k = c.name + "|" + c.lang; if (!seen.has(k)) { seen.add(k); cards.push(c); } }
  cards.sort((x, y) => (x.name + x.lang).localeCompare(y.name + y.lang));
  return JSON.stringify({app: "next", kind: "alerts", v: 2, settings: {ntfyTopic: a.topic, siteUrl: SITE, wants: !!a.wants, bans: !!a.bans}, wants, cards});
}
// locked with the key: the file's text
export async function seal(keyText, text) {
  const key = await crypto.subtle.importKey("raw", unb64url(keyText), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({name: "AES-GCM", iv}, key, new TextEncoder().encode(text)));
  return JSON.stringify({app: "Card Vault (new)", kind: "alerts", v: 2, iv: b64(iv), data: b64(data)});
}
async function hashOf(text) { const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))); return b64url(d).slice(0, 22); }

// written again when what it holds changed (and set up, and signed in to Google): "written", "same", or why not
let busy = null, again = false, lastError = "";
export async function writeAlerts(force) {
  const a = alertsNow();
  if (!a.fileId || !a.key) return "off";
  if (busy) { again = true; return busy; }
  busy = (async () => {
    try {
      const text = await payload(false), h = await hashOf(a.fileId + "|" + text);
      let last = "";
      try { last = localStorage.getItem(HASH_KEY) || ""; } catch (e) { /* (off) */ }
      if (!force && last === h) return "same";
      await writeAlertsFile(a.fileId, await seal(a.key, text));
      try { localStorage.setItem(HASH_KEY, h); } catch (e) { /* (written again next time) */ }
      lastError = "";
      return "written";
    } catch (e) {
      if (e.signedOut) return "signed out";
      lastError = e.message || String(e);
      return "failed";
    }
  })();
  const out = await busy;
  busy = null;
  if (again) { again = false; return writeAlerts(false); }
  return out;
}
// set up: a new key, the locked file made and shared; returns the secret for GitHub
export async function setUpAlerts() {
  const key = b64url(crypto.getRandomValues(new Uint8Array(32)));
  setAlerts({key, fileId: ""});
  const fileId = await newAlertsFile(await seal(key, await payload(false)));
  setAlerts({key, fileId, since: new Date().toISOString()});
  try { localStorage.removeItem(HASH_KEY); } catch (e) { /* (off) */ }
  await writeAlerts(true);
  return secretOf(alertsNow());
}
// turned off: the file says so first (the nightly update stops, even with the secret still on GitHub), then it's forgotten
export async function turnOffAlerts() {
  const a = alertsNow();
  if (a.fileId && a.key) await writeAlertsFile(a.fileId, await seal(a.key, await payload(true)));
  setAlerts({fileId: "", key: "", since: ""});
  try { localStorage.removeItem(HASH_KEY); } catch (e) { /* (off) */ }
}
// a test alert, from here to the phone through ntfy (the topic goes in the message, not the address)
export async function testAlert(topic) {
  const r = await fetch(NTFY, {method: "POST", body: JSON.stringify({topic, title: "Card Vault: a test alert", message: "Price alerts will come here.", tags: ["moneybag"], click: SITE + "#/hunt"})});
  if (!r.ok) throw new Error("ntfy said " + r.status);
}
// the nightly update's report on the alerts (the website's update-status.json: no card names in it)
export async function nightly() {
  try { const r = await fetch("../update-status.json", {cache: "no-store"}); if (!r.ok) return null; const s = await r.json(); return s && s.parts ? s.parts.alerts || null : null; } catch (e) { return null; }
}

// kept up to date: a few seconds after a change here, and when Card Vault opens
let timer = 0;
export function startAlerts() {
  const soon = () => { clearTimeout(timer); timer = setTimeout(() => { if (alertsNow().fileId) writeAlerts(false); }, 4000); };
  onEdit(soon);
  soon();
}

// ---------- Settings > Price alerts on your phone ----------
export function AlertsSection() {
  const store = useDb();
  useSync();
  const a = alertsNow();
  const [topic, setTopic] = useState(a.topic || oldTopic());
  const [note, setNote] = useState("");
  const [secret, setSecret] = useState("");
  const [busyNow, setBusy] = useState("");
  const [night, setNight] = useState(null);
  useEffect(() => { let live = true; nightly().then(n => live && setNight(n)); return () => { live = false; }; }, []);
  const saveTopic = t => { setTopic(t); if (topicOk(t.trim())) setAlerts({topic: t.trim()}); };
  const test = async () => { setBusy("test"); setNote(""); try { await testAlert(topic.trim()); setNote("Sent. It should be on your phone in a few seconds; if not, check the ntfy app is subscribed to this topic."); } catch (e) { setNote("Couldn't send it just now (" + (e.message || e) + ")."); } setBusy(""); };
  const setUp = async () => { setBusy("setup"); setNote(""); try { setSecret(await setUpAlerts()); } catch (e) { setNote(e.signedOut ? "Google's sign-in has run out: sign in again (Sync between your devices, above), then set it up." : "Couldn't set it up just now (" + (e.message || e) + ")."); } setBusy(""); };
  const off = async () => { setBusy("off"); setNote(""); try { await turnOffAlerts(); setSecret(""); setNote("Turned off. You can take the CARDVAULT_ALERTS secret off GitHub too, or leave it: the nightly update sees they're off."); } catch (e) { setNote(e.signedOut ? "Sign in to Google again first, so the alerts file can be turned off too." : "Couldn't turn them off just now (" + (e.message || e) + ")."); } setBusy(""); };
  const copy = async () => { try { await navigator.clipboard.writeText(secret || secretOf(a)); setNote("Copied the key."); } catch (e) { setNote("Select the key and copy it."); } };
  const on = !!(a.fileId && a.key), ok = topicOk(topic.trim());
  const status = !on || !night ? "" : !night.configured ? "GitHub doesn't have the key yet: do step 3." : night.app !== "next" ? "GitHub still has the old Card Vault's key: do step 3 to replace it with this one." : night.off ? "Last night's update found them turned off." : night.noTopic ? "Last night's update found no topic." :
    night.error ? "Last night they didn't go: " + night.error + "." : "Last night's update checked them" + (night.checked ? " (" + new Date(night.checked).toLocaleString("en-US", {dateStyle: "medium", timeStyle: "short"}) + ")" : "") + ".";
  const shown = secret || (on ? secretOf(a) : "");
  return html`<section class="section-h"><h2>Price alerts on your phone</h2></section>
    <p class="hint" style="margin-top:0">When a card on your want list drops to your price (set a price on it in the Hunt tab), or the ban list changes for a card you own or want, a notification comes to your phone after the nightly price update, even with Card Vault closed. They come through the free ntfy app, like the old Card Vault's.</p>
    <ol class="alert-steps">
      <li><b>Your ntfy topic.</b> In the ntfy app, tap + and subscribe to it. It's like a password: keep it to yourself.
        <div class="alert-topic"><input class="input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Your ntfy topic" placeholder="cardvault-…"
          value=${topic} onInput=${e => saveTopic(e.target.value)}/>
          <button class="btn btn-quiet" type="button" onClick=${() => saveTopic(newTopic())}>${topic ? "Make a new one" : "Make one"}</button></div>
        ${topic && !ok ? html`<p class="hint">A topic is 8 to 64 letters, numbers, dashes or underscores.</p>` : topic && topic === oldTopic() && topic !== a.topic ? html`<p class="hint">The old Card Vault's topic, from this device.</p>` : null}
        <div class="btn-row" style="margin-top:8px"><button class="btn" type="button" disabled=${!ok || busyNow === "test"} onClick=${test}><${Icon} name="bell"/>Send a test alert</button></div></li>
      <li><b>What to alert about.</b>
        <label class="check"><input type="checkbox" checked=${a.wants} onChange=${e => setAlerts({wants: e.target.checked})}/><span>Wants at your price</span></label>
        <label class="check"><input type="checkbox" checked=${a.bans} onChange=${e => setAlerts({bans: e.target.checked})}/><span>Ban list changes for cards you own or want</span></label></li>
      <li><b>Let the nightly update send them.</b> ${syncOn() ? (on ? "Set up. If GitHub doesn't have this key yet, save it as the repository secret CARDVAULT_ALERTS (it replaces the old Card Vault's)." : "This makes the locked file in your Google Drive, then gives you a key to save on GitHub.") : "Turn on sync with Google Drive first (above): the locked file goes there."}
        ${!on && syncOn() ? html`<div class="btn-row" style="margin-top:8px"><button class="btn btn-ink" type="button" disabled=${!ok || !!busyNow} onClick=${setUp}>${busyNow === "setup" ? "Setting it up…" : "Set it up"}</button></div>` : null}
        ${shown ? html`<div class="alert-secret"><code aria-label="The key for GitHub">${shown}</code><button class="btn btn-quiet" type="button" onClick=${copy}>Copy</button></div>
          <p class="hint">On GitHub: your card-vault repository, Settings, Secrets and variables, Actions. Open CARDVAULT_ALERTS (or New repository secret with that name), paste the key and save. <a href="https://github.com/Swithers21/card-vault/settings/secrets/actions" target="_blank" rel="noopener">Open the secrets page</a></p>` : null}
        ${status ? html`<p class="hint alert-status" role="status">${status}</p>` : null}
        ${on ? html`<div class="btn-row"><button class="btn btn-quiet" type="button" disabled=${!!busyNow} onClick=${off}>Turn them off</button></div>` : null}</li>
    </ol>
    ${note ? html`<p class="hint" role="status">${note}</p>` : null}
    ${lastError && on ? html`<p class="hint loss" role="status">Couldn't update the alerts file in your Drive: ${lastError}.</p>` : null}`;
}
