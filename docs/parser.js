// Open Agentic Web — demo runtime: "Group-buy order-chain organizer"
// 团长接龙整理 agent 页 · 纯前端 · 零后端 · 规则模式独立完整
//
// What this runtime does:
// 1. Loads agent-manifest.json (falls back to an embedded copy on file://).
// 2. Routes intents (human UI or an external agent) to sub-agents.
// 3. Enforces the permission boundaries declared in the manifest:
// capabilities not declared are denied; export/reminder actions need
// explicit human confirmation; sending messages / collecting payment
// are denied outright (human-only).
// 4. Logs every call in an activity log the page renders.
//
// Optional LLM enhancement: a visitor may paste their OWN OpenRouter key
// (stored only in their browser localStorage). No key is ever embedded in
// this file, and every feature works without one.
//
// Manifest field names are still PLACEHOLDERS pending alignment with the
// official Open Agentic Web specification (see README.md 待核规范清单).
"use strict";

/* ------------------------------------------------------------------ */
/* Embedded fallback manifest (mirrors agent-manifest.json) */
/* ------------------------------------------------------------------ */
const FALLBACK_MANIFEST = {
name: "group-buy-order-chain",
version: "0.2.0-demo",
description:
"A community group-buy organizer page that humans can use and agents can discover and call. Paste a WeChat 接龙 (order chain), get a structured summary.",
interface: "./index.html",
runtime: "./runtime.js",
data_notice: "All demo data on this page is synthetic. Pasted text never leaves the browser in rule mode.",
agents: [
{
id: "parser",
description: "Parses pasted 接龙 text into structured orders and summaries. Local, rule-based.",
capabilities: ["jielong.parse", "jielong.summarize"],
allowed_actions: ["read", "transform"],
requires_confirmation: [],
denied_actions: ["network.upload"],
},
{
id: "exporter",
description: "Exports the summary as CSV or copyable text. Exporting data needs human confirmation.",
capabilities: ["export.csv", "export.summaryText"],
allowed_actions: ["read", "export"],
requires_confirmation: ["export.csv", "export.summaryText"],
denied_actions: ["network.upload"],
},
{
id: "followup",
description: "Drafts unpaid-reminder text for the organizer. It never sends messages or collects payment — those are human-only.",
capabilities: ["followup.draftUnpaidReminder"],
allowed_actions: ["read", "draft"],
requires_confirmation: ["followup.draftUnpaidReminder"],
denied_actions: ["message.send", "payment.collect", "order.delete"],
},
{
id: "llm-enhancer",
description: "Optional: uses the visitor's own OpenRouter key (localStorage only) to suggest cleanups for anomaly lines. Off by default; rule mode is complete without it.",
capabilities: ["llm.suggestAnomalyFixes"],
allowed_actions: ["read"],
requires_confirmation: ["llm.suggestAnomalyFixes"],
denied_actions: ["key.embed", "key.share"],
},
],
};

/* ------------------------------------------------------------------ */
/* Activity log */
/* ------------------------------------------------------------------ */
const log = [];
function record(agent, action, detail) {
log.push({ at: new Date().toISOString(), agent, action, detail: String(detail == null? "": detail)});
if (typeof document!== "undefined") {
const el = document.getElementById("agent-log");
if (el) {
el.textContent = log.map((e) => `${e.at.slice(11, 19)} ${e.agent} · ${e.action} · ${e.detail}`).join("\n");
el.scrollTop = el.scrollHeight;
}
}
}

/* ------------------------------------------------------------------ */
/* Manifest loading */
/* ------------------------------------------------------------------ */
let manifest = FALLBACK_MANIFEST;
async function loadManifest(url) {
url = url || "./agent-manifest.json";
try {
const res = await fetch(url);
if (!res.ok) throw new Error("HTTP " + res.status);
manifest = await res.json();
record("runtime", "manifest.load", manifest.name + " (fetched)");
} catch (err) {
manifest = FALLBACK_MANIFEST;
record("runtime", "manifest.load", manifest.name + " (embedded fallback: " + err.message + ")");
}
return manifest;
}
function agentSpec(id) {
return ((manifest && manifest.agents) || []).find((a) => a.id === id);
}

/* ------------------------------------------------------------------ */
/* 接龙 parser (rule-based, local, deterministic) */
/* */
/* Accepted line shapes (synthetic examples): */
/* 1. 张三 草莓 2盒 已付 */
/* 2、李四：鸡蛋 3斤 大码 未付 */
/* 王五 牛奶 x2 （低脂） */
/* 赵六 苹果五斤 已付款 */
/* Output item: {lineNo, raw, name, product, spec, qty, unit, */
/* paid: true|false|null, status, issues[]} */
/* status: "ok" | "unpaid" | "anomaly" */
/* ------------------------------------------------------------------ */
const UNITS = ["盒", "斤", "个", "份", "袋", "瓶", "箱", "包", "只", "条", "罐", "桶", "kg", "KG", "g", "克", "升", "L", "ml", "ML"];
const SPEC_WORDS = [
"大份", "中份", "小份", "大码", "中码", "小码", "大号", "中号", "小号",
"低脂", "全脂", "无糖", "少糖", "加糖", "辣", "不辣", "微辣",
"红色", "白色", "黑色", "原味", "香辣", "五香",
];
const CN_NUM = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10};
const PAID_RE = /(已付款|已付|付了|已转账|paid)/i;
const UNPAID_RE = /(未付款|未付|没付|待付款|unpaid)/i;

function extractQty(text) {
// x2 / ×2 / *2
let m = text.match(/[xX×*]\s*(\d+(?:\.\d+)?)/);
if (m) return { qty: parseFloat(m[1]), unit: "", matched: m[0]};
// 2盒 / 3斤 / 500g / 1.5kg
m = text.match(new RegExp("(\\d+(?:\\.\\d+)?)\\s*(" + UNITS.join("|") + ")"));
if (m) return { qty: parseFloat(m[1]), unit: m[2], matched: m[0]};
// 五斤 / 两盒 (Chinese numeral + unit)
m = text.match(new RegExp("([一二两三四五六七八九十])\\s*(" + UNITS.join("|") + ")"));
if (m) return { qty: CN_NUM[m[1]], unit: m[2], matched: m[0]};
// bare trailing number, e.g. "张三 草莓 2"
m = text.match(/(\d+(?:\.\d+)?)\s*$/);
if (m) return { qty: parseFloat(m[1]), unit: "", matched: m[0]};
return null;
}

function parseLine(rawLine, lineNo) {
const raw = rawLine.trim();
const issues = [];
let rest = raw.replace(/^\s*\d+\s*[.、)）:：\-]\s*/, ""); // strip "1." numbering

// Payment marker
let paid = null;
if (UNPAID_RE.test(rest)) { paid = false; rest = rest.replace(UNPAID_RE, " ");}
else if (PAID_RE.test(rest)) { paid = true; rest = rest.replace(PAID_RE, " ");}

// Spec in parentheses: （低脂） / (大份)
let spec = "";
const paren = rest.match(/[（(]([^）)]{1,12})[）)]/);
if (paren) { spec = paren[1].trim(); rest = rest.replace(paren[0], " ");}
if (!spec) {
for (const w of SPEC_WORDS) {
if (rest.includes(w)) { spec = w; rest = rest.replace(w, " "); break;}
}
}

// Quantity
const q = extractQty(rest);
let qty = null, unit = "";
if (q) { qty = q.qty; unit = q.unit; rest = rest.replace(q.matched, " ");}
else issues.push("missing quantity 缺数量");
if (qty!== null &&!(qty > 0)) issues.push("quantity must be > 0 数量异常");

// Name = first token; product = what remains
rest = rest.replace(/[：:，,；;、]/g, " ").replace(/\s+/g, " ").trim();
const tokens = rest? rest.split(" "): [];
let name = "", product = "";
if (tokens.length >= 2) { name = tokens[0]; product = tokens.slice(1).join("");}
else if (tokens.length === 1) {
// e.g. "张三草莓" with no separator: cannot split reliably
name = tokens[0];
issues.push("cannot split name/product 姓名与商品未分隔");
}
if (!name) issues.push("missing name 缺姓名");
if (name && name.length > 8) issues.push("name looks too long 姓名过长");
if (!product) issues.push("missing product 缺商品");

let status;
if (issues.length) status = "anomaly";
else if (paid!== true) {
status = "unpaid";
if (paid === null) issues.push("payment not marked 未标注付款");
} else status = "ok";

return { lineNo, raw, name, product, spec, qty, unit, paid, status, issues};
}

function isHeaderLine(line) {
const t = line.trim();
if (!t) return true;
if (/^#/.test(t)) return true;
if (/接龙/.test(t) &&!extractQty(t)) return true; // "#接龙 周六团购"
if (/^(团购|通知|公告)[:：]/.test(t)) return true;
return false;
}

function parseJielong(text) {
const lines = String(text || "").split(/\r?\n/);
let title = "";
const items = [];
lines.forEach((line, i) => {
if (!line.trim()) return;
if (isHeaderLine(line)) { if (!title) title = line.replace(/^#+\s*/, "").trim(); return;}
items.push(parseLine(line, i + 1));
});

// Flag possible duplicates (same name+product+spec appearing twice)
const seen = new Map();
for (const it of items) {
if (it.status === "anomaly") continue;
const key = `${it.name}|${it.product}|${it.spec}`;
if (seen.has(key)) it.issues.push(`possible duplicate of line ${seen.get(key)} 疑似重复`);
else seen.set(key, it.lineNo);
}

return { title, items, summary: summarize(items), totals: totalsOf(items)};
}

function summarize(items) {
const groups = new Map();
for (const it of items) {
if (it.status === "anomaly" || it.qty === null) continue;
const key = `${it.product}|${it.spec}|${it.unit}`;
if (!groups.has(key)) {
groups.set(key, { product: it.product, spec: it.spec, unit: it.unit, totalQty: 0, orders: 0, unpaidCount: 0});
}
const g = groups.get(key);
g.totalQty += it.qty;
g.orders += 1;
if (it.status === "unpaid") g.unpaidCount += 1;
}
return Array.from(groups.values()).sort((a, b) => b.totalQty - a.totalQty);
}

function totalsOf(items) {
return {
lines: items.length,
ok: items.filter((i) => i.status === "ok").length,
unpaid: items.filter((i) => i.status === "unpaid").length,
anomalies: items.filter((i) => i.status === "anomaly").length,
};
}

/* ------------------------------------------------------------------ */
/* Exporters */
/* ------------------------------------------------------------------ */
function csvEscape(v) {
const s = String(v == null? "": v);
return /[",\n]/.test(s)? '"' + s.replace(/"/g, '""') + '"': s;
}

function toCSV(parsed) {
const head = ["line", "name", "product", "spec", "qty", "unit", "paid", "status", "issues", "raw"];
const rows = parsed.items.map((it) => [
it.lineNo, it.name, it.product, it.spec, it.qty == null? "": it.qty, it.unit,
it.paid === true? "paid": it.paid === false? "unpaid": "unknown",
it.status, it.issues.join("; "), it.raw,
].map(csvEscape).join(","));
return [head.join(",")].concat(rows).join("\n") + "\n";
}

function toSummaryText(parsed) {
const out = [];
out.push("接龙汇总：" + (parsed.title || "团购接龙") + "（demo 合成数据）");
out.push(`共 ${parsed.totals.lines} 单：已付 ${parsed.totals.ok}，待付款/未标注 ${parsed.totals.unpaid}，异常 ${parsed.totals.anomalies}`);
out.push("— 商品汇总 —");
for (const g of parsed.summary) {
out.push(`${g.product}${g.spec? "（" + g.spec + "）": ""}：${g.totalQty}${g.unit}（${g.orders} 单${g.unpaidCount? `，其中 ${g.unpaidCount} 单待付款`: ""}）`);
}
const unpaid = parsed.items.filter((i) => i.status === "unpaid");
if (unpaid.length) {
out.push("— 待付款提醒 —");
for (const i of unpaid) out.push(`${i.name}：${i.product} ${i.qty}${i.unit}`);
}
const bad = parsed.items.filter((i) => i.status === "anomaly");
if (bad.length) {
out.push("— 异常行（请团长核对）—");
for (const i of bad) out.push(`第${i.lineNo}行「${i.raw}」：${i.issues.join("; ")}`);
}
return out.join("\n");
}

function draftUnpaidReminder(parsed) {
const unpaid = parsed.items.filter((i) => i.status === "unpaid");
if (!unpaid.length) return "没有待付款订单，无需提醒。";
const names = unpaid.map((i) => `${i.name}（${i.product} ${i.qty}${i.unit}）`).join("、");
return "付款提醒草稿（需团长确认后手动发送）：以下邻居的接龙还没标注付款：" + names + "。麻烦核对一下，谢谢！";
}

/* ------------------------------------------------------------------ */
/* Optional LLM enhancer (visitor's own OpenRouter key only) */
/* ------------------------------------------------------------------ */
async function suggestAnomalyFixes(parsed, opts) {
opts = opts || {};
const key = opts.apiKey ||
(typeof localStorage!== "undefined"? localStorage.getItem("openrouter-key"): null);
if (!key) {
return { ok: false, error: "no visitor key configured — rule mode remains fully available 未配置自带 key，规则模式不受影响"};
}
const bad = parsed.items.filter((i) => i.status === "anomaly");
if (!bad.length) return { ok: true, result: "no anomaly lines"};
const model = opts.model ||
(typeof localStorage!== "undefined"? localStorage.getItem("openrouter-model"): null) ||
"openrouter/free"; // TODO: verify current free-model id before submission
const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
method: "POST",
headers: { "Content-Type": "application/json", Authorization: "Bearer " + key},
body: JSON.stringify({
model,
messages: [
{ role: "system", content: "You clean up Chinese group-buy order-chain lines. For each line, reply with name/product/spec/qty/unit guess or 'unclear'. Be terse."},
{ role: "user", content: bad.map((i) => i.raw).join("\n")},
],
}),
});
if (!res.ok) return { ok: false, error: "OpenRouter HTTP " + res.status};
const data = await res.json();
const text = data && data.choices && data.choices[0] && data.choices[0].message
? data.choices[0].message.content: "";
return { ok: true, result: text};
}

/* ------------------------------------------------------------------ */
/* Agent dispatch: permission boundaries + confirmation flow */
/* ------------------------------------------------------------------ */
// Last parsed result, shared between agents in this browser session.
let lastParsed = null;

async function callAgent(agentId, capability, args, confirmed) {
args = args || {};
const spec = agentSpec(agentId);
if (!spec) { record(agentId, "denied", "unknown agent"); return { ok: false, error: `unknown agent: ${agentId}`};}
if ((spec.denied_actions || []).includes(capability)) {
record(agentId, "denied", capability + " (human-only boundary)");
return { ok: false, error: `${capability} is outside the declared boundary — human-only. 权限边界外，仅限人工处理。`};
}
if (!spec.capabilities.includes(capability)) {
record(agentId, "denied", capability + " (not declared)");
return { ok: false, error: `${agentId} does not offer ${capability}`};
}
if ((spec.requires_confirmation || []).includes(capability) &&!confirmed) {
record(agentId, "needs-confirmation", capability);
return { ok: false, needsConfirmation: true, agent: agentId, capability, args};
}
record(agentId, capability, args && args.text? `(${String(args.text).split(/\n/).length} lines)`: "");
try {
switch (`${agentId}:${capability}`) {
case "parser:jielong.parse":
lastParsed = parseJielong(args.text || "");
return { ok: true, agent: agentId, result: lastParsed};
case "parser:jielong.summarize": {
const p = args.parsed || lastParsed;
if (!p) return { ok: false, error: "nothing parsed yet — call jielong.parse first"};
return { ok: true, agent: agentId, result: { summary: p.summary, totals: p.totals}};
}
case "exporter:export.csv": {
const p = args.parsed || lastParsed;
if (!p) return { ok: false, error: "nothing parsed yet"};
return { ok: true, agent: agentId, result: toCSV(p)};
}
case "exporter:export.summaryText": {
const p = args.parsed || lastParsed;
if (!p) return { ok: false, error: "nothing parsed yet"};
return { ok: true, agent: agentId, result: toSummaryText(p)};
}
case "followup:followup.draftUnpaidReminder": {
const p = args.parsed || lastParsed;
if (!p) return { ok: false, error: "nothing parsed yet"};
return { ok: true, agent: agentId, result: draftUnpaidReminder(p)};
}
case "llm-enhancer:llm.suggestAnomalyFixes": {
const p = args.parsed || lastParsed;
if (!p) return { ok: false, error: "nothing parsed yet"};
const r = await suggestAnomalyFixes(p, args);
return r.ok? { ok: true, agent: agentId, result: r.result}: { ok: false, agent: agentId, error: r.error};
}
default:
return { ok: false, error: `not implemented: ${capability}`};
}
} catch (err) {
record(agentId, "error", err.message);
return { ok: false, error: err.message};
}
}

/* ------------------------------------------------------------------ */
/* Intent router (rule-based; bilingual keywords) */
/* ------------------------------------------------------------------ */
function routeIntent(text) {
const t = String(text || "").toLowerCase();
if (/(csv|导出|export)/.test(t)) return ["exporter", "export.csv", {}];
if (/(复制|汇总文本|summary text|copy)/.test(t)) return ["exporter", "export.summaryText", {}];
if (/(催付|提醒|未付|unpaid|reminder)/.test(t)) return ["followup", "followup.draftUnpaidReminder", {}];
if (/(异常|anomaly|llm|ai 修复|fix)/.test(t)) return ["llm-enhancer", "llm.suggestAnomalyFixes", {}];
if (/(汇总|summar)/.test(t)) return ["parser", "jielong.summarize", {}];
if (/(解析|接龙|parse)/.test(t)) return ["parser", "jielong.parse", {}];
return null;
}

/* ------------------------------------------------------------------ */
/* External-agent entry point (demonstration) */
/* Another agent/page can embed this page in an iframe and call: */
/* iframe.contentWindow.postMessage( */
/* {type:"agentic-call", requestId:"1", agent:"parser", */
/* capability:"jielong.parse", args:{text:"..."}}, "*") */
/* Confirmation-gated capabilities still require the human in this */
/* page to confirm; the caller receives needsConfirmation first. */
/* ------------------------------------------------------------------ */
function installExternalAgentBridge(confirmFn) {
if (typeof window === "undefined") return;
window.addEventListener("message", async (ev) => {
const d = ev.data || {};
if (d.type!== "agentic-call") return;
record("external-agent", "call", `${d.agent}:${d.capability}`);
let res = await callAgent(d.agent, d.capability, d.args || {}, false);
if (res.needsConfirmation && typeof confirmFn === "function") {
const yes = await confirmFn(res);
if (yes) res = await callAgent(d.agent, d.capability, d.args || {}, true);
else record("external-agent", "cancelled-by-human", d.capability);
}
if (ev.source) ev.source.postMessage({ type: "agentic-result", requestId: d.requestId, result: res}, "*");
});
record("runtime", "external-bridge.ready", "postMessage agentic-call");
}

// Simulated external agent, for the demo button: discovers capabilities
// from the manifest, then calls the same runtime a human uses.
async function simulateExternalAgent(sampleText, confirmFn) {
record("external-agent", "discover", "reading agent-manifest.json");
const m = await loadManifest();
const caps = m.agents.map((a) => `${a.id}:[${a.capabilities.join(",")}]`).join(" ");
record("external-agent", "discovered", caps);
let res = await callAgent("parser", "jielong.parse", { text: sampleText}, false);
record("external-agent", "parsed", res.ok? `${res.result.totals.lines} orders, ${res.result.totals.anomalies} anomalies`: res.error);
// Export is confirmation-gated even for external agents.
res = await callAgent("exporter", "export.summaryText", {}, false);
if (res.needsConfirmation && typeof confirmFn === "function") {
const yes = await confirmFn(res);
if (yes) {
res = await callAgent("exporter", "export.summaryText", {}, true);
record("external-agent", "export.done", "summary text received after human confirmation");
} else {
record("external-agent", "export.cancelled", "human declined");
}
}
// Boundary probe: sending a message is human-only and must be denied.
const probe = await callAgent("followup", "message.send", { text: "hi"}, true);
record("external-agent", "boundary-probe", probe.ok? "UNEXPECTEDLY ALLOWED": "denied as declared");
return res;
}

/* ------------------------------------------------------------------ */
const AgenticRuntime = {
loadManifest, callAgent, routeIntent, parseJielong, parseLine,
summarize, toCSV, toSummaryText, draftUnpaidReminder,
installExternalAgentBridge, simulateExternalAgent, log,
getManifest: () => manifest,
_setManifest: (m) => { manifest = m;},
};
if (typeof window!== "undefined") window.AgenticRuntime = AgenticRuntime;
if (typeof module!== "undefined" && module.exports) module.exports = AgenticRuntime;
