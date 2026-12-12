# Group-Buy Order-Chain Agent · 团长接龙整理

An **agentic website** for a very concrete human problem: a neighborhood
group-buy organizer （团长） who collects orders as a WeChat "order chain"
（接龙） — a wall of free-text lines like `1. 张三 草莓 2盒 已付` — and then
has to tally quantities, chase unpaid neighbors, and spot broken lines by hand.

This page is built for **humans and agents at the same time**:

- **For humans:** paste the order chain → get a structured order table
  (paid / unpaid / anomaly, color-coded), a per-product summary, CSV export,
  a copyable summary text, and a draft unpaid-reminder message.
- **For agents:** the site publicly declares its capabilities in
  [`docs/agent-manifest.json`](docs/agent-manifest.json) — four sub-agents
  (`parser`, `exporter`, `followup`, `llm-enhancer`) with explicit permission
  boundaries. An external agent discovers the manifest and calls the same
  runtime through a `postMessage` `agentic-call` protocol instead of scraping
  the page. The page includes a "Simulate external agent" button that runs
  the full discover → parse → confirm → export chain, plus a boundary probe.

## Permission boundaries (the point of the design)

| Action | Who can do it |
|---|---|
| Parse / summarize pasted text | Agent, no confirmation (local, rule-based) |
| Export CSV / summary text, draft reminder | Agent, **only after human confirmation** |
| Send messages, collect payment, delete orders | **Human-only** — agent calls are denied and logged |

Every call — including denials — is written to a visible activity log.
Undeclared capabilities and unknown agents are denied by default.

## Try it

- **Live demo:** <!-- TODO after GitHub Pages is enabled: https://<user>.github.io/<repo>/ -->
- **Locally:** open `docs/index.html` directly (single self-contained file),
  or serve the folder: `python3 -m http.server -d docs 8000`
- **Tests:** `node test_runtime.js` — 22 checks covering parsing, summaries,
  CSV escaping, routing, confirmation gating, and the human-only boundary.

## How it's built

Pure static frontend: HTML + vanilla JS + JSON. **Zero backend, zero build
step, zero API key required.** The parser is deterministic and rule-based
(names, products, specs, quantities incl. Chinese numerals like 五斤， payment
markers, anomaly and duplicate detection), so the core works offline and
pasted text never leaves the browser.

An optional LLM enhancer can suggest fixes for anomaly lines if a visitor
supplies **their own** OpenRouter key (kept only in their browser's
`localStorage`). No key is embedded in this repo, and every feature works
without one.

All demo data is synthetic (invented names, no real orders).

## Repo layout

```
docs/index.html          single-file demo (runtime inlined) — GitHub Pages root
docs/agent-manifest.json public agent capability + permission declaration
runtime.js               runtime source (routing, permissions, parser, bridge)
test_runtime.js          Node self-tests (22 checks)
```

## Status / honesty notes

Built for the Open Agentic Web Challenge. The manifest field names are our
current declaration format and may need alignment with the official
specification before final submission; the permission model, runtime
behavior, and demo are fully implemented and tested as described above.

## License

MIT — see [LICENSE](LICENSE).
