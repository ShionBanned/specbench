import { validateJsonSchema, type SimpleJsonSchema } from './schema';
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

export function scoreOutput(
  tc: TestCase,
  output: string
): { jsonValid: boolean; schemaValid: boolean; accuracyScore: number; passed: boolean } {
  const jsonValid = isValidJsonOutput(output);
  const lower = output.toLowerCase();
  const terms = tc.expectedContains.map((t) => t.trim().toLowerCase()).filter(Boolean);
  const hits =
    terms.length === 0
      ? 1
      : terms.filter((t) => {
          if (t.startsWith('!')) {
            const forbidden = t.slice(1).trim();
            return forbidden ? !lower.includes(forbidden) : true;
          }
          return lower.includes(t);
        }).length / terms.length;

  let accuracyScore = Math.round(hits * 100);
  if (tc.requireJson && !jsonValid) {
    accuracyScore = Math.round(accuracyScore * 0.5);
  }
  let schemaValid = true;
  if (tc.jsonSchema && tc.jsonSchema.trim()) {
    if (!jsonValid) {
      schemaValid = false;
    } else {
      try {
        const cleaned = output.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
        const parsedOutput = JSON.parse(cleaned) as unknown;
        const schemaObj = JSON.parse(tc.jsonSchema) as SimpleJsonSchema;
        schemaValid = validateJsonSchema(parsedOutput, schemaObj).valid;
      } catch {
        schemaValid = false;
      }
    }
    if (!schemaValid) {
      accuracyScore = Math.round(accuracyScore * 0.5);
    }
  }
  const passed = accuracyScore >= 80 && (!tc.requireJson || jsonValid) && schemaValid;
  return { jsonValid, schemaValid, accuracyScore, passed };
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

export function buildSvgBadge(label: string, value: string, color = '#10b981'): string {
  const safeLabel = label.replace(/[<>&"]/g, '');
  const safeValue = value.replace(/[<>&"]/g, '');
  const lw = Math.max(60, safeLabel.length * 7 + 16);
  const vw = Math.max(54, safeValue.length * 7 + 16);
  const total = lw + vw;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="22" role="img" aria-label="${safeLabel}: ${safeValue}">
  <rect width="${lw}" height="22" rx="4" fill="#18181b"/>
  <rect x="${lw}" width="${vw}" height="22" rx="4" fill="${color}"/>
  <rect x="${lw}" width="6" height="22" fill="${color}"/>
  <text x="${lw / 2}" y="15" text-anchor="middle" fill="#f4f4f5" font-family="Verdana,sans-serif" font-size="11" font-weight="700">${safeLabel}</text>
  <text x="${lw + vw / 2}" y="15" text-anchor="middle" fill="#052e16" font-family="Verdana,sans-serif" font-size="11" font-weight="700">${safeValue}</text>
</svg>`;
}

/** Parses a single RFC 4180 CSV line supporting quoted commas and escaped double quotes. */
export function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur.trim());
  return fields;
}

/** Parses JSON array or RFC 4180 CSV (`name,prompt,expected_keywords_pipe_sep,require_json`) into TestCase[]. */
export function parseImportedCases(raw: string, filename: string): TestCase[] {
  const text = raw.trim();
  if (!text) return [];
  if (filename.toLowerCase().endsWith('.json') || text.startsWith('[')) {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) throw new Error('JSON must be an array of test cases');
    return parsed
      .map((item, i) => {
        const o = item as Record<string, unknown>;
        const prompt = typeof o.prompt === 'string' ? o.prompt.trim() : '';
        if (!prompt) return null;
        const expectedRaw = Array.isArray(o.expectedContains)
          ? o.expectedContains.map((x) => String(x))
          : typeof o.expected === 'string'
            ? o.expected.split(/[,|]/).map((s) => s.trim()).filter(Boolean)
            : [];
        return {
          id: typeof o.id === 'string' && o.id ? o.id : `imp-${Date.now()}-${i}`,
          name: typeof o.name === 'string' && o.name.trim() ? o.name.trim() : `Imported Case ${i + 1}`,
          prompt,
          expectedContains: expectedRaw,
          requireJson: o.requireJson !== false,
        } satisfies TestCase;
      })
      .filter((x): x is TestCase => x !== null);
  }

  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const startIdx = /name|prompt/i.test(lines[0]!) ? 1 : 0;
  return lines
    .slice(startIdx)
    .map((line, i) => {
      const parts = splitCsvLine(line);
      const name = parts[0] || `CSV Case ${i + 1}`;
      const prompt = parts[1] || '';
      if (!prompt) return null;
      const expectedContains = (parts[2] ?? '').split('|').map((s) => s.trim()).filter(Boolean);
      const requireJson = (parts[3] ?? 'true').toLowerCase() !== 'false';
      return { id: `csv-${Date.now()}-${i}`, name, prompt, expectedContains, requireJson } satisfies TestCase;
    })
    .filter((x): x is TestCase => x !== null);
}
