# SpecBench

[![CI](https://github.com/ShionBanned/specbench/actions/workflows/ci.yml/badge.svg)](https://github.com/ShionBanned/specbench/actions/workflows/ci.yml)

Visual LLM & prompt evaluation workbench comparing models on **accuracy, JSON validity, JSON Schema compliance, p50/p95/p99 latency, and cost per 1,000 calls** — with an allowlisted **anti-CORS Worker proxy**, native **Anthropic adapter**, **D1 shareable report links**, and a zero-dependency CI runner.

**Live Demo:** https://specbench.santyyt346.workers.dev

---

## Features

- **Multi-Provider Anti-CORS Proxy (`POST /api/proxy/chat`):** Allowlisted HTTPS proxy for OpenAI, OpenRouter, Groq, Anthropic (native `x-api-key` + response normalization), Gemini, Together, Fireworks, Mistral, and DeepSeek. Keys are forwarded in memory only and never logged or stored.
- **Bounded Parallel Runner + Cancel:** Executes up to 3 eval cases concurrently with live progress counters and `AbortController` cancellation.
- **Strict Scoring (`src/bench.ts`, `src/schema.ts`):** Rule-based checks, negative assertions (`!term`), `JSON.parse` validation, and optional per-case **JSON Schema** validation (`type`, `required`, `properties`, `enum`, `minLength`, `minimum`).
- **D1 Shareable Report Links (`worker/migrations/0001_init.sql`):** Persist snapshots (`POST /api/runs/share`, `<= 150 KB`) and load them via `/?share=<slug>`.
- **Case CRUD & Exports:** RFC 4180 CSV/JSON import, `Require JSON` toggle, 1-click case delete pills, editable `$/1k` pricing, `ES/EN` toggle, local history, Markdown reports, and SVG badges.
- **GPU-Accelerated UI:** Dark-mode Liquid Glass design with `transform: scaleX(...)` latency bars and custom scrollbars.

## Local Development & CI

```bash
npm install
npm test      # 11 unit, schema & Anthropic adapter tests
npm run build
npm run deploy
```

Use [scripts/specbench-ci.mjs](scripts/specbench-ci.mjs) in CI/CD pipelines to fail builds when prompt regressions drop below `--min-pass`.
