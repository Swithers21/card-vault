// What's new: after an update, a short note on the Cards screen about what changed, with a tap straight to it; shown
// until it's tapped or closed. Every note is kept in Settings > What's new. Seen on this device only
// (localStorage "cvn.newsSeen": the newest update's number seen).
import {html, useState, Icon, plural, fmtDate} from "./ui.js";
import {back} from "./nav.js";

// newest first. v: the update it came with (the app's version in sw.js); short: the title mid-sentence; href: where to see it
export const NEWS = [
  {v: 61, date: "2027-01-01", title: "Price alerts on your phone", short: "price alerts on your phone", href: "#/settings",
    text: "Settings > Price alerts: when a card on your want list drops to your price, or the ban list changes for a card you own or want, the nightly update sends a notification to your phone through the ntfy app, with Card Vault closed. Set it up once, and save the key it gives you on GitHub."},
  {v: 60, date: "2027-01-01", title: "Spreadsheets of your cards", short: "spreadsheets of your cards", href: "#/settings",
    text: "Settings > Spreadsheets: your collection, the shop's stock, your want list or your trades as a spreadsheet, for a backup of your own or to open in Excel or Google Sheets. With sync on, it can go straight into a Google Sheet in your Drive. A master set's checklist downloads from the bottom of its page."},
  {v: 59, date: "2027-01-01", title: "Trade mode", short: "trade mode", href: "#/trade",
    text: "Shop > Trade: put the cards you're giving from your collection on one side and the ones you're getting on the other, plus any cash, and see whether it's fair as you go. Make the trade and your cards go out, theirs come in, and it's kept in Your trades. Press and hold a card and tap Trade it to start from there."},
  {v: 58, date: "2027-01-01", title: "Cards beside the list", short: "cards beside the list on the unfolded Duo", href: "#/cards",
    text: "On the unfolded Duo (and the PC), a card you tap opens beside the list instead of over it, so you can go from card to card without losing your place. Close it with the ✕ at its top."},
  {v: 58, date: "2027-01-01", title: "One search for everything", short: "one search for everything", href: "#/search",
    text: "The new Search tab looks through your collection, the shop, your master sets, your want list, every set and every card at once."},
  {v: 57, date: "2027-01-01", title: "Press and hold a card", short: "press and hold a card", href: "#/cards",
    text: "Press and hold any card (in your collection, a set, a binder, the shop or your want list) for quick actions: add a copy, move it, send it to the shop, want it or get it graded. On the PC, right-click it."},
  {v: 57, date: "2027-01-01", title: "Swipe between cards", short: "swipe between cards", href: "#/cards",
    text: "On a card's page, swipe left or right to go to the next or previous card in the list you came from, just as it's sorted and filtered. The arrows at the top do the same."},
  {v: 57, date: "2027-01-01", title: "What's new", short: "notes like this one", href: "#/news",
    text: "After an update, a note like this one says what changed. Every note is kept in Settings."}
];

const KEY = "cvn.newsSeen";
const seenNow = () => { try { const v = localStorage.getItem(KEY); return v == null ? null : +v; } catch (e) { return NEWS[0].v; } };
// the notes not seen yet (on a device that has never seen one: the latest update's)
export function freshNews() {
  const s = seenNow(), since = s == null || !isFinite(s) ? NEWS[0].v - 1 : s;
  return NEWS.filter(n => n.v > since);
}
export const markNewsSeen = () => { try { localStorage.setItem(KEY, String(NEWS[0].v)); } catch (e) { /* (storage off: shown again next time) */ } };

// the note, on the Cards screen
export function NewsNote() {
  const [fresh, setFresh] = useState(freshNews);
  if (!fresh.length) return null;
  const one = fresh.length === 1 ? fresh[0] : null;
  const done = () => { markNewsSeen(); setFresh([]); };
  const names = fresh.map(n => n.short || n.title.toLowerCase()), list = names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0] || "";
  return html`<aside class="news-note" aria-label="What's new">
    <a href=${one ? one.href : "#/news"} onClick=${done}>
      <span class="news-mark" aria-hidden="true"><${Icon} name="sparkle"/></span>
      <b>${one ? "New: " + one.title : plural(fresh.length, "new thing") + " in this update"}</b>
      <small>${one ? one.text : list.charAt(0).toUpperCase() + list.slice(1) + ". Tap to see them."}</small></a>
    <button class="icon-btn" type="button" aria-label="Close what's new" onClick=${done}><${Icon} name="close"/></button></aside>`;
}

// Settings > What's new: every note, newest first, by the day it came
export function NewsScreen() {
  useState(() => { markNewsSeen(); return 1; });   // (seen as soon as it's open)
  const days = [];
  for (const n of NEWS) { const d = days.find(x => x.date === n.date); if (d) d.notes.push(n); else days.push({date: n.date, notes: [n]}); }
  return html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("settings")} aria-label="Back"><${Icon} name="back"/></button><h1>What's new</h1></header>
    ${days.map(d => html`<section key=${d.date}><div class="section-h"><h2>${fmtDate(d.date)}</h2></div>
      <div class="rows">${d.notes.map(n => html`<div class="row news-row" key=${n.title}>
        <span class="news-mark" aria-hidden="true"><${Icon} name="sparkle"/></span>
        <span><div class="row-title">${n.title}</div><div class="row-sub">${n.text}</div></span>
        ${n.href && n.href !== "#/news" ? html`<a class="link" href=${n.href}>Show me</a>` : html`<span></span>`}</div>`)}</div></section>`)}`;
}
