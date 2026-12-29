import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { buildSvgBadge, computeCostUsd, estimateTokens, exportMarkdownReport, parseImportedCases, scoreOutput, summarizeModel } from './bench';
import { DEFAULT_CASES, DEFAULT_MODELS, runDemoBenchmark } from './demoData';
import type { CaseResult, ModelConfig, TestCase } from './types';

type Locale = 'en' | 'es';

const HISTORY_KEY = 'specbench_history_v1';
const CONCURRENCY = 3;

interface RunHistoryItem {
  id: string;
  ts: string;
  label: string;
  cases: number;
  passRatePct: number;
  p95Ms: number;
  costPer1k: number;
}

function loadHistory(): RunHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? (JSON.parse(raw) as RunHistoryItem[]) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 10) : [];
  } catch {
    return [];
  }
}

export function App() {
  const [locale, setLocale] = useState<Locale>('en');
  const [cases, setCases] = useState<TestCase[]>(DEFAULT_CASES);
  const [models, setModels] = useState(DEFAULT_MODELS);
  const [results, setResults] = useState<CaseResult[]>(() => runDemoBenchmark(DEFAULT_MODELS, DEFAULT_CASES));
  const [history, setHistory] = useState<RunHistoryItem[]>(loadHistory);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('Sample benchmark loaded (rule-based + JSON Schema scorer · no API key required)');
  const abortRef = useRef<AbortController | null>(null);

  // Optional BYOK live runner (proxied in memory via /api/proxy/chat — OpenAI-compatible & native Anthropic).
  const [endpoint, setEndpoint] = useState('https://api.openai.com/v1/chat/completions');
  const [modelName, setModelName] = useState('gpt-4o-mini');
  const [targetSlotId, setTargetSlotId] = useState(DEFAULT_MODELS[0]!.id);
  const [inputPrice, setInputPrice] = useState('0.00015');
  const [outputPrice, setOutputPrice] = useState('0.0006');
  const [apiKey, setApiKey] = useState('');
  const [newCaseName, setNewCaseName] = useState('');
  const [newCasePrompt, setNewCasePrompt] = useState('');
  const [newCaseExpected, setNewCaseExpected] = useState('');
  const [newCaseSchema, setNewCaseSchema] = useState('');
  const [newCaseRequireJson, setNewCaseRequireJson] = useState(true);
  const [sharing, setSharing] = useState(false);

  const isEs = locale === 'es';

  useEffect(() => {
    const shareSlug = new URLSearchParams(window.location.search).get('share');
    if (!shareSlug) return;
    let cancelled = false;
    setStatus(`Loading shared snapshot ${shareSlug}…`);
    void fetch(`/api/runs/${encodeURIComponent(shareSlug)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as {
          slug: string;
          title: string;
          createdAt: string;
          payload?: { models?: ModelConfig[]; cases?: TestCase[]; results?: CaseResult[] };
        };
      })
      .then((data) => {
        if (cancelled || !data.payload) return;
        if (Array.isArray(data.payload.models) && data.payload.models.length > 0) {
          setModels(data.payload.models);
        }
        if (Array.isArray(data.payload.cases) && data.payload.cases.length > 0) {
          setCases(data.payload.cases);
        }
        if (Array.isArray(data.payload.results)) {
          setResults(data.payload.results);
        }
        setStatus(`Loaded shared snapshot "${data.title}" (${data.slug})`);
      })
      .catch((err) => {
        if (!cancelled) {
          setStatus(`Could not load share "${shareSlug}": ${err instanceof Error ? err.message : 'error'}`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const summaries = useMemo(
    () => models.map((m) => summarizeModel(m, results)),
    [models, results],
  );
  const maxLatency = Math.max(1, ...summaries.map((s) => s.p95Ms));

  function handleRunDemo() {
    setModels(DEFAULT_MODELS);
    setResults(runDemoBenchmark(DEFAULT_MODELS, cases));
    setStatus(isEs ? 'Suite demo actualizada' : 'Demo benchmark refreshed');
  }

  function handleCancelLive() {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setStatus(isEs ? 'Ejecución cancelada por el usuario' : 'Live benchmark cancelled');
  }

  async function handleRunLive() {
    if (!apiKey.trim()) {
      setStatus(isEs ? 'Ingresa una API key primero (solo en memoria)' : 'Enter an API key first (stays strictly in memory)');
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    let completedCount = 0;
    const total = cases.length;
    setStatus(isEs ? `Ejecutando 0/${total} en ${modelName}…` : `Running 0/${total} on ${modelName}…`);

    const slotBase = models.find((m) => m.id === targetSlotId) ?? models[0]!;
    const parsedIn = Number.parseFloat(inputPrice);
    const parsedOut = Number.parseFloat(outputPrice);
    const liveModel: ModelConfig = {
      ...slotBase,
      label: `Live: ${modelName.trim()}`,
      provider: 'BYOK',
      modelName: modelName.trim(),
      inputPer1kUsd: Number.isFinite(parsedIn) && parsedIn >= 0 ? parsedIn : slotBase.inputPer1kUsd,
      outputPer1kUsd: Number.isFinite(parsedOut) && parsedOut >= 0 ? parsedOut : slotBase.outputPer1kUsd,
    };

    const nextRows: CaseResult[] = new Array(total);
    let nextIdx = 0;

    async function worker() {
      while (nextIdx < total && !controller.signal.aborted) {
        const i = nextIdx++;
        const tc = cases[i]!;
        const t0 = performance.now();
        try {
          const res = await fetch('/api/proxy/chat', {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey.trim()}`,
            },
            body: JSON.stringify({
              endpoint,
              model: modelName.trim(),
              messages: [{ role: 'user', content: tc.prompt }],
              temperature: 0,
            }),
          });
          const latencyMs = Math.round(performance.now() - t0);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as {
            choices?: { message?: { content?: string } }[];
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          const out = data.choices?.[0]?.message?.content ?? '';
          const inTok = data.usage?.prompt_tokens ?? estimateTokens(tc.prompt);
          const outTok = data.usage?.completion_tokens ?? estimateTokens(out);
          nextRows[i] = {
            caseId: tc.id,
            caseName: tc.name,
            modelId: liveModel.id,
            output: out,
            latencyMs,
            inputTokens: inTok,
            outputTokens: outTok,
            costUsd: computeCostUsd(liveModel, inTok, outTok),
            ...scoreOutput(tc, out),
          };
        } catch (err) {
          if (controller.signal.aborted) return;
          nextRows[i] = {
            caseId: tc.id,
            caseName: tc.name,
            modelId: liveModel.id,
            output: '',
            latencyMs: Math.round(performance.now() - t0),
            inputTokens: 0,
            outputTokens: 0,
            costUsd: 0,
            jsonValid: false,
            schemaValid: false,
            accuracyScore: 0,
            passed: false,
            error: err instanceof Error ? err.message : 'network_error',
          };
        }
        completedCount++;
        if (!controller.signal.aborted) {
          setStatus(isEs ? `Ejecutando ${completedCount}/${total} en ${modelName}…` : `Running ${completedCount}/${total} on ${modelName}…`);
        }
      }
    }

    const workers = Array.from({ length: Math.min(CONCURRENCY, total) }, () => worker());
    await Promise.all(workers);

    if (controller.signal.aborted) return;
    abortRef.current = null;
    const finalized = nextRows.filter(Boolean);
    setModels((prev) => prev.map((m) => (m.id === liveModel.id ? liveModel : m)));
    setResults((prev) => [...prev.filter((r) => r.modelId !== liveModel.id), ...finalized]);
    const liveSummary = summarizeModel(liveModel, finalized);
    const entry: RunHistoryItem = {
      id: `run-${Date.now()}`,
      ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      label: liveModel.label,
      cases: finalized.length,
      passRatePct: liveSummary.passRatePct,
      p95Ms: liveSummary.p95Ms,
      costPer1k: liveSummary.avgCostPer1kUsd,
    };
    setHistory((prev) => {
      const updated = [entry, ...prev].slice(0, 10);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
      } catch {
        // Ignore storage quota errors
      }
      return updated;
    });
    setRunning(false);
    setStatus(
      isEs
        ? `Corrida completada para ${modelName} (${finalized.length} casos en paralelo)`
        : `Live run finished for ${modelName} in slot "${slotBase.label}" (${finalized.length} cases)`
    );
  }

  function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = parseImportedCases(String(reader.result ?? ''), file.name);
        if (imported.length === 0) {
          setStatus(isEs ? 'No se encontraron casos válidos en el archivo' : 'No valid test cases found in file');
          return;
        }
        setCases(imported);
        setResults(runDemoBenchmark(models, imported));
        setStatus(isEs ? `Importados ${imported.length} casos desde ${file.name}` : `Imported ${imported.length} cases from ${file.name}`);
      } catch (err) {
        setStatus(`Import error: ${err instanceof Error ? err.message : 'invalid file'}`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  function handleDownloadBadge() {
    const best = [...summaries].sort((a, b) => b.passRatePct - a.passRatePct || a.p95Ms - b.p95Ms)[0];
    if (!best) return;
    const svg = buildSvgBadge('SpecBench', `${best.passRatePct}% pass · ${best.p95Ms}ms`, best.color);
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'specbench-badge.svg';
    a.click();
    URL.revokeObjectURL(url);
    setStatus(`SVG badge downloaded (${best.label})`);
  }

  function handleAddCase() {
    if (!newCaseName.trim() || !newCasePrompt.trim()) return;
    const schemaTrimmed = newCaseSchema.trim();
    if (schemaTrimmed) {
      try {
        JSON.parse(schemaTrimmed);
      } catch {
        setStatus(isEs ? 'JSON Schema inválido en el caso personalizado' : 'Invalid JSON Schema syntax in custom eval case');
        return;
      }
    }
    const tc: TestCase = {
      id: `tc-${Date.now()}`,
      name: newCaseName.trim(),
      prompt: newCasePrompt.trim(),
      expectedContains: newCaseExpected.split(',').map((s) => s.trim()).filter(Boolean),
      requireJson: newCaseRequireJson,
      ...(schemaTrimmed ? { jsonSchema: schemaTrimmed } : {}),
    };
    setCases((prev) => [...prev, tc]);
    setNewCaseName('');
    setNewCasePrompt('');
    setNewCaseExpected('');
    setNewCaseSchema('');
    setStatus(isEs ? `Caso agregado: ${tc.name}` : `Added test case: ${tc.name}`);
  }

  function handleDeleteCase(caseId: string) {
    if (cases.length <= 1) return;
    const nextCases = cases.filter((c) => c.id !== caseId);
    setCases(nextCases);
    setResults((prev) => prev.filter((r) => r.caseId !== caseId));
    setStatus(isEs ? `Caso eliminado (${nextCases.length} restantes)` : `Case deleted (${nextCases.length} remaining)`);
  }

  async function handleShareReport() {
    setSharing(true);
    try {
      const res = await fetch('/api/runs/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `SpecBench (${cases.length} cases)`,
          payload: { models, cases, results, summaries },
        }),
      });
      const data = (await res.json()) as { slug?: string; url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      const fullUrl = `${window.location.origin}${data.url}`;
      await navigator.clipboard?.writeText(fullUrl).catch(() => undefined);
      window.history.replaceState(null, '', data.url);
      setStatus(isEs ? `Enlace copiado: ${fullUrl}` : `Shared link copied: ${fullUrl}`);
    } catch (err) {
      setStatus(`Share failed: ${err instanceof Error ? err.message : 'network_error'}`);
    } finally {
      setSharing(false);
    }
  }

  async function handleCopyMarkdown() {
    const md = exportMarkdownReport(summaries);
    await navigator.clipboard?.writeText(md).catch(() => undefined);
    setStatus(isEs ? 'Reporte Markdown copiado al portapapeles' : 'Markdown report copied to clipboard');
  }

  return (
    <div className="wrap">
      <header className="topbar">
        <div className="brand">
          <div className="logo">SB</div>
          <div>
            <h1>SpecBench</h1>
            <p>
              {isEs
                ? 'Evaluador LLM & Prompts · Precisión, JSON Schema, p50/p95/p99 y Costo'
                : 'LLM & Prompt Benchmark Lab · Accuracy, JSON Schema, p50/p95/p99 & Cost'}
            </p>
          </div>
        </div>
        <div className="actions">
          <div className="segmented" role="group" aria-label="Language">
            <button type="button" className={locale === 'es' ? 'active' : ''} onClick={() => setLocale('es')}>
              ES
            </button>
            <button type="button" className={locale === 'en' ? 'active' : ''} onClick={() => setLocale('en')}>
              EN
            </button>
          </div>
          <label className="btn" style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}>
            {isEs ? 'Importar JSON/CSV' : 'Import JSON/CSV'}
            <input type="file" accept=".json,.csv,application/json,text/csv" onChange={handleImportFile} style={{ display: 'none' }} />
          </label>
          <button className="btn" onClick={handleDownloadBadge}>
            {isEs ? 'Badge SVG' : 'Export SVG Badge'}
          </button>
          <button className="btn" onClick={() => void handleCopyMarkdown()}>
            {isEs ? 'Copiar MD' : 'Copy Markdown'}
          </button>
          <button className="btn" disabled={sharing} onClick={() => void handleShareReport()}>
            {sharing ? (isEs ? 'Compartiendo…' : 'Sharing…') : isEs ? 'Compartir enlace' : 'Share Report Link'}
          </button>
          <button className="btn btn-primary" onClick={handleRunDemo}>
            {isEs ? 'Re-correr Demo' : 'Re-run Demo Suite'}
          </button>
        </div>
      </header>

      <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 0, marginBottom: 16 }}>
        {isEs ? 'Estado:' : 'Status:'} <strong style={{ color: '#6ee7b7' }}>{status}</strong> · {cases.length} {isEs ? 'casos' : 'test cases'}
      </p>

      <section className="grid-3">
        {summaries.map((s) => (
          <div key={s.modelId} className="card">
            <div className="model-head">
              <strong style={{ fontSize: 15 }}>
                <span className="dot" style={{ background: s.color }} />
                {s.label}
              </strong>
              <span className={`badge ${s.passRatePct >= 80 ? 'badge-ok' : 'badge-bad'}`}>
                {s.passRatePct}% pass
              </span>
            </div>
            <div className="stat-row">
              <div className="stat">
                <div className="v">{s.accuracyPct}%</div>
                <div className="k">{isEs ? 'Precisión' : 'Accuracy'}</div>
              </div>
              <div className="stat">
                <div className="v">{s.jsonValidPct}%</div>
                <div className="k">{isEs ? 'JSON válido' : 'JSON valid'}</div>
              </div>
              <div className="stat">
                <div className="v">${s.avgCostPer1kUsd.toFixed(3)}</div>
                <div className="k">{isEs ? 'Costo / 1k' : 'Cost / 1k'}</div>
              </div>
            </div>
            <div className="bar-wrap">
              <div className="bar-label">
                <span>{isEs ? 'Latencia p50 / p95 / p99' : 'Latency p50 / p95 / p99'}</span>
                <span className="mono">{s.p50Ms} / {s.p95Ms} / {s.p99Ms} ms</span>
              </div>
              <div className="bar-bg">
                <div
                  className="bar-fill"
                  style={{
                    transform: `scaleX(${Math.max(0.04, Math.min(1, s.p95Ms / maxLatency))})`,
                    background: s.color,
                  }}
                />
              </div>
            </div>
          </div>
        ))}
      </section>

      <section className="card" style={{ marginBottom: 18 }}>
        <div className="card-title">
          {isEs
            ? 'Opcional: Ejecutar contra tu endpoint (BYOK · Proxy anti-CORS · OpenAI & Anthropic)'
            : 'Optional: Run Against Your Own Endpoint (BYOK · Anti-CORS Proxy · OpenAI & Anthropic)'}
        </div>
        <div className="live-grid">
          <label className="field">
            Endpoint URL (allowlisted HTTPS)
            <input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} />
          </label>
          <label className="field">
            Model Name
            <input value={modelName} onChange={(e) => setModelName(e.target.value)} />
          </label>
          <label className="field">
            {isEs ? 'Slot destino (compara 3 modelos)' : 'Target Slot (compare 3 live models)'}
            <select value={targetSlotId} onChange={(e) => setTargetSlotId(e.target.value)}>
              {models.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Input $/1k tokens
            <input type="number" step="0.00005" min="0" value={inputPrice} onChange={(e) => setInputPrice(e.target.value)} />
          </label>
          <label className="field">
            Output $/1k tokens
            <input type="number" step="0.00005" min="0" value={outputPrice} onChange={(e) => setOutputPrice(e.target.value)} />
          </label>
          <label className="field">
            API Key ({isEs ? 'solo en memoria' : 'never stored'})
            <input type="password" placeholder="sk-..." value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          </label>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
            <button className="btn btn-primary" style={{ flex: 1 }} disabled={running} onClick={() => void handleRunLive()}>
              {running ? (isEs ? 'Corriendo…' : 'Running…') : isEs ? 'Correr Live' : 'Run Live Suite'}
            </button>
            {running && (
              <button type="button" className="btn btn-danger" onClick={handleCancelLive}>
                {isEs ? 'Cancelar' : 'Cancel'}
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="card" style={{ marginBottom: 18 }}>
        <div className="card-title">{isEs ? 'Gestionar casos de evaluación' : 'Add & Manage Eval Cases'}</div>
        <div className="live-grid">
          <label className="field">
            {isEs ? 'Nombre del caso' : 'Case Name'}
            <input placeholder="e.g. Extract date" value={newCaseName} onChange={(e) => setNewCaseName(e.target.value)} />
          </label>
          <label className="field">
            {isEs ? 'Keywords esperadas (coma)' : 'Expected keywords (comma-separated)'}
            <input placeholder="approved, 2027, !error" value={newCaseExpected} onChange={(e) => setNewCaseExpected(e.target.value)} />
          </label>
          <label className="field">
            Prompt
            <input placeholder="Return JSON with..." value={newCasePrompt} onChange={(e) => setNewCasePrompt(e.target.value)} />
          </label>
          <label className="field">
            JSON Schema ({isEs ? 'opcional' : 'optional'})
            <input
              placeholder='{"type":"object","required":["status"]}'
              value={newCaseSchema}
              onChange={(e) => setNewCaseSchema(e.target.value)}
            />
          </label>
          <label className="check-inline">
            <input
              type="checkbox"
              checked={newCaseRequireJson}
              onChange={(e) => setNewCaseRequireJson(e.target.checked)}
            />
            {isEs ? 'Exigir JSON válido' : 'Require valid JSON'}
          </label>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <button className="btn" style={{ width: '100%' }} onClick={handleAddCase}>
              {isEs ? '+ Agregar caso' : '+ Add Case'}
            </button>
          </div>
        </div>
        <div className="case-pills">
          {cases.map((tc) => (
            <span key={tc.id} className="case-pill">
              <span>{tc.name}</span>
              <button
                type="button"
                title={isEs ? 'Eliminar caso' : 'Delete case'}
                aria-label={`Delete ${tc.name}`}
                disabled={cases.length <= 1}
                onClick={() => handleDeleteCase(tc.id)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      </section>

      {history.length > 0 && (
        <section className="card" style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <div className="card-title" style={{ marginBottom: 0 }}>{isEs ? 'Historial local (localStorage)' : 'Recent Live Runs (localStorage)'}</div>
            <button
              className="btn"
              style={{ padding: '4px 10px', fontSize: 11.5 }}
              onClick={() => {
                setHistory([]);
                try {
                  localStorage.removeItem(HISTORY_KEY);
                } catch {
                  // Ignore
                }
              }}
            >
              {isEs ? 'Limpiar' : 'Clear'}
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{isEs ? 'Hora' : 'Time'}</th>
                  <th>Model</th>
                  <th>{isEs ? 'Casos' : 'Cases'}</th>
                  <th>Pass Rate</th>
                  <th>p95</th>
                  <th>Cost / 1k</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="mono">{h.ts}</td>
                    <td><strong>{h.label}</strong></td>
                    <td className="mono">{h.cases}</td>
                    <td className="mono">{h.passRatePct}%</td>
                    <td className="mono">{h.p95Ms} ms</td>
                    <td className="mono">${h.costPer1k.toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-title">
          {isEs ? `Matriz detallada de casos (${results.length} corridas)` : `Detailed Case Matrix (${results.length} runs)`}
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{isEs ? 'Caso' : 'Case'}</th>
                <th>Model</th>
                <th>{isEs ? 'Estado' : 'Status'}</th>
                <th>Score</th>
                <th>JSON</th>
                <th>Schema</th>
                <th>{isEs ? 'Latencia' : 'Latency'}</th>
                <th>{isEs ? 'Salida' : 'Output Preview'}</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r) => {
                const m = models.find((x) => x.id === r.modelId);
                const tc = cases.find((c) => c.id === r.caseId);
                const hasSchema = Boolean(tc?.jsonSchema?.trim());
                return (
                  <tr key={`${r.modelId}-${r.caseId}`}>
                    <td><strong>{r.caseName}</strong></td>
                    <td>{m?.label ?? r.modelId}</td>
                    <td>
                      <span className={`badge ${r.passed ? 'badge-ok' : 'badge-bad'}`}>
                        {r.error ? 'ERR' : r.passed ? 'PASS' : 'FAIL'}
                      </span>
                    </td>
                    <td className="mono">{r.accuracyScore}%</td>
                    <td>{r.jsonValid ? 'OK' : 'Invalid'}</td>
                    <td>{hasSchema ? (r.schemaValid === false ? 'Fail' : 'OK') : '—'}</td>
                    <td className="mono">{r.latencyMs} ms</td>
                    <td className="mono" style={{ maxWidth: 320, wordBreak: 'break-word', color: '#cbd5e1' }}>
                      {r.error ?? r.output}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
