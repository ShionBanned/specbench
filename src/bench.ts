import type { CaseResult, ModelConfig, ModelSummary, TestCase } from './types';

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return Math.round(sorted[Math.max(0, Math.min(sorted.length - 1, idx))] ?? 0);
}

export function isValidJsonOutput(text: string): boolean {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  if (!cleaned) return false;
  try {
    JSON.parse(cleaned);
    return true;
  } catch {
    return false;
  }
}

export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

export function scoreOutput(tc: TestCase, output: string): { jsonValid: boolean; accuracyScore: number; passed: boolean } {
  const jsonValid = isValidJsonOutput(output);
  const lower = output.toLowerCase();
  const terms = tc.expectedContains.map((t) => t.trim().toLowerCase()).filter(Boolean);
  const hits = terms.length === 0 ? 1 : terms.filter((t) => lower.includes(t)).length / terms.length;

  let accuracyScore = Math.round(hits * 100);
  if (tc.requireJson && !jsonValid) {
    accuracyScore = Math.round(accuracyScore * 0.5);
  }
  const passed = accuracyScore >= 80 && (!tc.requireJson || jsonValid);
  return { jsonValid, accuracyScore, passed };
}

export function computeCostUsd(model: Pick<ModelConfig, 'inputPer1kUsd' | 'outputPer1kUsd'>, inputTokens: number, outputTokens: number): number {
  return (inputTokens / 1000) * model.inputPer1kUsd + (outputTokens / 1000) * model.outputPer1kUsd;
}

export function summarizeModel(model: ModelConfig, results: CaseResult[]): ModelSummary {
  const rows = results.filter((r) => r.modelId === model.id);
  if (rows.length === 0) {
    return {
      modelId: model.id,
      label: model.label,
      color: model.color,
      runs: 0,
      accuracyPct: 0,
      jsonValidPct: 0,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      avgCostPer1kUsd: 0,
      passRatePct: 0,
    };
  }
  const latencies = rows.map((r) => r.latencyMs);
  const avgAcc = rows.reduce((s, r) => s + r.accuracyScore, 0) / rows.length;
  const jsonPct = (rows.filter((r) => r.jsonValid).length / rows.length) * 100;
  const passPct = (rows.filter((r) => r.passed).length / rows.length) * 100;
  const avgCost = (rows.reduce((s, r) => s + r.costUsd, 0) / rows.length) * 1000;

  return {
    modelId: model.id,
    label: model.label,
    color: model.color,
    runs: rows.length,
    accuracyPct: Math.round(avgAcc),
    jsonValidPct: Math.round(jsonPct),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    avgCostPer1kUsd: Number(avgCost.toFixed(4)),
    passRatePct: Math.round(passPct),
  };
}

export function exportMarkdownReport(summaries: ModelSummary[]): string {
  const lines = [
    '# SpecBench Evaluation Report',
    '',
    '| Model | Accuracy | JSON Valid | Pass Rate | p50 | p95 | p99 | Cost / 1k calls |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];
  for (const s of summaries) {
    lines.push(
      `| ${s.label} | ${s.accuracyPct}% | ${s.jsonValidPct}% | ${s.passRatePct}% | ${s.p50Ms} ms | ${s.p95Ms} ms | ${s.p99Ms} ms | $${s.avgCostPer1kUsd.toFixed(4)} |`,
    );
  }
  return lines.join('\n');
}
