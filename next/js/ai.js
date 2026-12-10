// Claude, with your own Anthropic API key. The key is kept in this phone's storage only: never synced to Google Drive,
// never put in an address, and sent only to Anthropic (api.anthropic.com), in the request's x-api-key header, when you
// ask Claude to build a deck. Anthropic charges each request to your own account.
const KEY = "cvn.aiKey", MODEL_KEY = "cvn.aiModel";
// [model, its name, what it's like]
export const MODELS = [["claude-sonnet-5-5", "Sonnet 5.5", "Faster, and costs less: about 10–30¢ a deck"], ["claude-opus-5-5", "Opus 5.5", "Stronger, and costs about twice as much"]];
const read = k => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } };
const write = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* (storage off: for this visit) */ } };
export const aiKeyNow = () => read(KEY);
export const looksLikeKey = k => /^sk-ant-[\w-]{20,}$/.test(String(k || "").trim());
export const setAiKey = k => write(KEY, String(k || "").trim());
export const dropAiKey = () => write(KEY, "");
export const aiModel = () => MODELS.some(m => m[0] === read(MODEL_KEY)) ? read(MODEL_KEY) : MODELS[0][0];
export const setAiModel = m => write(MODEL_KEY, m);

// one request to Claude for JSON matching schema: {data, text}. Errors carry Anthropic's status and error type.
export async function askClaude({key, model, system, messages, schema, signal}) {
  let res;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {method: "POST", signal, headers: {
      "content-type": "application/json", "x-api-key": key, "anthropic-version": "2026-10-21", "anthropic-dangerous-direct-browser-access": "true"},
      body: JSON.stringify({model, max_tokens: 32000, system, messages, output_config: {format: {type: "json_schema", schema}}})});
  } catch (e) {
    if (e && e.name === "AbortError") throw e;
    throw Object.assign(new Error("offline"), {kind: "offline"});
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const er = (body && body.error) || {};
    throw Object.assign(new Error(er.message || "HTTP " + res.status), {status: res.status, kind: er.type || ""});
  }
  if (body.stop_reason === "max_tokens") throw Object.assign(new Error("cut off"), {kind: "cut"});
  if (body.stop_reason === "refusal") throw Object.assign(new Error("refused"), {kind: "refusal"});
  const text = (body.content || []).filter(b => b && b.type === "text").map(b => b.text).join("");
  try { return {data: JSON.parse(text), text}; } catch (e) { throw Object.assign(new Error("not JSON"), {kind: "shape"}); }
}
// what went wrong, in words
export function aiTrouble(e) {
  const m = String((e && e.message) || "");
  if (e && e.name === "AbortError") return "Stopped.";
  if (e && e.kind === "offline") return "Couldn't reach Anthropic. Check you're online and try again.";
  if (e && e.status === 401) return "Anthropic didn't accept your key. Check it, or remove it and put it in again.";
  if (e && e.status === 403) return "Your key isn't allowed to use this model. Try the other one, or check the key at console.anthropic.com.";
  if (e && e.status === 429) return "Anthropic says too many requests just now. Try again in a minute.";
  if (e && (e.status === 529 || e.kind === "overloaded_error")) return "Claude is busy right now. Try again in a few minutes.";
  if (/credit balance/i.test(m)) return "Your Anthropic account is out of credit. Add some at console.anthropic.com, then try again.";
  if (e && e.kind === "cut") return "Claude's answer was cut off. Try again.";
  if (e && e.kind === "shape") return "Claude's answer didn't come back as a deck. Try again.";
  if (e && e.kind === "refusal") return "Claude didn't build this one. Try asking for a different kind of deck.";
  return "Claude couldn't build it (" + (m || "no answer") + "). Try again.";
}
