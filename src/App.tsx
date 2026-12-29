import { useMemo, useState } from 'react';
import { computeCostUsd, estimateTokens, exportMarkdownReport, scoreOutput, summarizeModel } from './bench';
import { DEFAULT_CASES, DEFAULT_MODELS, runDemoBenchmark } from './demoData';
import type { CaseResult, TestCase } from './types';

export function App() {
  const [cases, setCases] = useState<TestCase[]>(DEFAULT_CASES);
  const [results, setResults] = useState<CaseResult[]>(() => runDemoBenchmark(DEFAULT_MODELS, DEFAULT_CASES));
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('Sample benchmark loaded (no API key required)');

  // Optional BYOK (Bring Your Own Key) live OpenAI-compatible runner — runs strictly in browser.
  const [endpoint, setEndpoint] = useState('https://api.openai.com/v1/chat/completions');
  const [modelName, setModelName] = useState('gpt-4o-mini');
  const [apiKey, setApiKey] = useState('');
  const [newCaseName, setNewCaseName] = useState('');
  const [newCasePrompt, setNewCasePrompt] = useState('');
  const [newCaseExpected, setNewCaseExpected] = useState('');

  const summaries = useMemo(
    () => DEFAULT_MODELS.map((m) => summarizeModel(m, results)),
    [results],
  );
  const maxLatency = Math.max(1, ...summaries.map((s) => s.p95Ms));

  function handleRunDemo() {
    setResults(runDemoBenchmark(DEFAULT_MODELS, cases));
    setStatus('Demo benchmark refreshed');
  }

  async function handleRunLive() {
    if (!apiKey.trim()) {
      setStatus('Enter an API key first (stays strictly in your browser)');
      return;
    }
    setRunning(true);
    setStatus('Running live benchmark…');
    const liveModel = {
      id: 'm-fast',
      label: `Live: ${modelName}`,
      provider: 'BYOK',
      modelName,
      inputPer1kUsd: 0.00015,
      outputPer1kUsd: 0.0006,
      color: '#34d399',
    };
    const nextRows: CaseResult[] = [];
    for (const tc of cases) {
      const t0 = performance.now();
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey.trim()}`,
          },
          body: JSON.stringify({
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
        nextRows.push({
          caseId: tc.id,
          caseName: tc.name,
          modelId: liveModel.id,
          output: out,
          latencyMs,
          inputTokens: inTok,
          outputTokens: outTok,
          costUsd: computeCostUsd(liveModel, inTok, outTok),
          ...scoreOutput(tc, out),
        });
      } catch (err) {
        nextRows.push({
          caseId: tc.id,
          caseName: tc.name,
          modelId: liveModel.id,
          output: '',
          latencyMs: Math.round(performance.now() - t0),
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          jsonValid: false,
          accuracyScore: 0,
          passed: false,
          error: err instanceof Error ? err.message : 'network_error',
        });
      }
    }
    setResults((prev) => [...prev.filter((r) => r.modelId !== 'm-fast'), ...nextRows]);
    setRunning(false);
    setStatus(`Live run finished for ${modelName}`);
  }

  function handleAddCase() {
    if (!newCaseName.trim() || !newCasePrompt.trim()) return;
    const tc: TestCase = {
      id: `tc-${Date.now()}`,
      name: newCaseName.trim(),
      prompt: newCasePrompt.trim(),
      expectedContains: newCaseExpected.split(',').map((s) => s.trim()).filter(Boolean),
      requireJson: true,
    };
    setCases((prev) => [...prev, tc]);
    setNewCaseName('');
    setNewCasePrompt('');
    setNewCaseExpected('');
    setStatus(`Added test case: ${tc.name}`);
  }

  async function handleCopyMarkdown() {
    const md = exportMarkdownReport(summaries);
    await navigator.clipboard?.writeText(md).catch(() => undefined);
    setStatus('Markdown report copied to clipboard');
  }

  return (
    <div className="wrap">
      <header className="topbar">
        <div className="brand">
          <div className="logo">SB</div>
          <div>
            <h1>SpecBench</h1>
            <p>LLM &amp; Prompt Benchmark Lab · Accuracy, JSON Validity, p50/p95/p99 &amp; Cost</p>
          </div>
        </div>
        <div className="actions">
          <button className="btn" onClick={handleCopyMarkdown}>Copy Markdown Report</button>
          <button className="btn btn-primary" onClick={handleRunDemo}>Re-run Demo Suite</button>
        </div>
      </header>

      <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 0, marginBottom: 16 }}>
        Status: <strong style={{ color: '#6ee7b7' }}>{status}</strong> · {cases.length} test cases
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
                <div className="k">Accuracy</div>
              </div>
              <div className="stat">
                <div className="v">{s.jsonValidPct}%</div>
                <div className="k">JSON valid</div>
              </div>
              <div className="stat">
                <div className="v">${s.avgCostPer1kUsd.toFixed(3)}</div>
                <div className="k">Cost / 1k</div>
              </div>
            </div>
            <div className="bar-wrap">
              <div className="bar-label">
                <span>Latency p50 / p95 / p99</span>
                <span className="mono">{s.p50Ms} / {s.p95Ms} / {s.p99Ms} ms</span>
              </div>
              <div className="bar-bg">
                <div className="bar-fill" style={{ width: `${Math.round((s.p95Ms / maxLatency) * 100)}%`, background: s.color }} />
              </div>
            </div>
          </div>
        ))}
      </section>

      <section className="card" style={{ marginBottom: 18 }}>
        <div className="card-title">Optional: Run Against Your Own Endpoint (BYOK — Browser Only)</div>
        <div className="live-grid">
          <label className="field">
            Endpoint URL (OpenAI-compatible)
            <input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} />
          </label>
          <label className="field">
            Model Name
            <input value={modelName} onChange={(e) => setModelName(e.target.value)} />
          </label>
          <label className="field">
            API Key (never stored)
            <input type="password" placeholder="sk-..." value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          </label>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <button className="btn btn-primary" style={{ width: '100%' }} disabled={running} onClick={() => void handleRunLive()}>
              {running ? 'Running…' : 'Run Live Suite'}
            </button>
          </div>
        </div>
      </section>

      <section className="card" style={{ marginBottom: 18 }}>
        <div className="card-title">Add Custom Eval Case</div>
        <div className="live-grid">
          <label className="field">
            Case Name
            <input placeholder="e.g. Extract date" value={newCaseName} onChange={(e) => setNewCaseName(e.target.value)} />
          </label>
          <label className="field">
            Expected keywords (comma-separated)
            <input placeholder="approved, 2027" value={newCaseExpected} onChange={(e) => setNewCaseExpected(e.target.value)} />
          </label>
          <label className="field">
            Prompt
            <input placeholder="Return JSON with..." value={newCasePrompt} onChange={(e) => setNewCasePrompt(e.target.value)} />
          </label>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <button className="btn" style={{ width: '100%' }} onClick={handleAddCase}>+ Add Case</button>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-title">Detailed Case Matrix ({results.length} runs)</div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Case</th>
                <th>Model</th>
                <th>Status</th>
                <th>Score</th>
                <th>JSON</th>
                <th>Latency</th>
                <th>Output Preview</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r) => {
                const m = DEFAULT_MODELS.find((x) => x.id === r.modelId);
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
                    <td className="mono">{r.latencyMs} ms</td>
                    <td className="mono" style={{ maxWidth: 340, wordBreak: 'break-word', color: '#cbd5e1' }}>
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
