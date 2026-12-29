# SpecBench — LLM & Prompt Benchmark Lab

**English** · **Español** below

> Visual evaluation workbench to compare LLM models and prompts side-by-side on **accuracy**, **JSON schema validity**, **p50 / p95 / p99 latency**, and **estimated cost per 1,000 calls**.

- **Zero-setup Demo Mode:** loads realistic sample evaluations immediately with no API key required.
- **Bring Your Own Key (BYOK):** optionally run custom test suites directly from your browser against any OpenAI-compatible endpoint. API keys are never persisted or sent to any third-party backend.
- **Exportable Markdown reports:** copy clean GitHub-ready benchmark tables in one click.
- **Built with:** React 18, TypeScript, Vite 6, Vitest, deployed on Cloudflare Workers Static Assets.

## Quick Start

```bash
npm install
npm test        # Vitest unit tests
npm run build   # Type-check + production bundle
npm run deploy  # Deploy to Cloudflare Workers
```

---

## Resumen en Español

**SpecBench** es un laboratorio visual para comparar modelos de IA y prompts en paralelo midiendo **precisión (%)**, **validez JSON (%)**, **latencia p50/p95/p99 (ms)** y **costo estimado por cada 1.000 llamadas**.

- Incluye **Modo Demo instantáneo** (sin API key) y ejecución opcional **BYOK** desde el navegador.
- Exportación en 1 clic a reporte **Markdown** para GitHub o documentación.

Built by **Santiago Montoya Salinas (Shion)**.
