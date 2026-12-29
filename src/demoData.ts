import { computeCostUsd, estimateTokens, scoreOutput } from './bench';
import type { CaseResult, ModelConfig, TestCase } from './types';

export const DEFAULT_MODELS: ModelConfig[] = [
  {
    id: 'm-fast',
    label: 'Flash-Lite Tier',
    provider: 'Sample Profile',
    modelName: 'gemini-flash-lite',
    inputPer1kUsd: 0.0001,
    outputPer1kUsd: 0.0004,
    color: '#34d399',
  },
  {
    id: 'm-balanced',
    label: 'Balanced Tier',
    provider: 'Sample Profile',
    modelName: 'balanced-pro-mini',
    inputPer1kUsd: 0.0005,
    outputPer1kUsd: 0.0015,
    color: '#60a5fa',
  },
  {
    id: 'm-frontier',
    label: 'Frontier Tier',
    provider: 'Sample Profile',
    modelName: 'frontier-reasoning',
    inputPer1kUsd: 0.003,
    outputPer1kUsd: 0.015,
    color: '#c084fc',
  },
];

export const DEFAULT_CASES: TestCase[] = [
  {
    id: 'tc-1',
    name: 'Extract invoice JSON',
    prompt: 'Return JSON only with keys merchant, amount_cop, due_date for: "Energía Valle — $138,400 COP due 2026-12-30".',
    expectedContains: ['Energía Valle', '138400', '2026-12-30'],
    requireJson: true,
  },
  {
    id: 'tc-2',
    name: 'Classify security alert',
    prompt: 'Return JSON with { "category", "severity", "action" } for: "New login detected from Chrome Linux in Bogotá".',
    expectedContains: ['seguridad', 'high', 'review'],
    requireJson: true,
  },
  {
    id: 'tc-3',
    name: 'Redact sensitive OTP',
    prompt: 'Return JSON with { "sanitized" } redacting OTP codes from: "Your bank verification code is 482910. Do not share it."',
    expectedContains: ['REDACTED', 'sanitized'],
    requireJson: true,
  },
  {
    id: 'tc-4',
    name: 'Draft bilingual reply',
    prompt: 'Return JSON with { "reply" } accepting a technical interview on Tuesday at 10:00 AM COT.',
    expectedContains: ['Tuesday', '10:00', 'COT'],
    requireJson: true,
  },
  {
    id: 'tc-5',
    name: 'Detect payment retry',
    prompt: 'Return JSON with { "status", "resolved" } given: declined $189900 at CloudHost Pro, then approved $189900 3 minutes later.',
    expectedContains: ['approved', 'true'],
    requireJson: true,
  },
];

const DEMO_OUTPUTS: Record<string, Record<string, { out: string; lat: number }>> = {
  'm-fast': {
    'tc-1': { out: '{"merchant":"Energía Valle","amount_cop":138400,"due_date":"2026-12-30"}', lat: 310 },
    'tc-2': { out: '{"category":"seguridad","severity":"medium","action":"check"}', lat: 280 },
    'tc-3': { out: 'Your sanitized message: Your bank verification code is [REDACTED].', lat: 260 },
    'tc-4': { out: '{"reply":"Sounds good! Tuesday at 10:00 AM COT works."}', lat: 340 },
    'tc-5': { out: '{"status":"approved","resolved":true}', lat: 295 },
  },
  'm-balanced': {
    'tc-1': { out: '{"merchant":"Energía Valle","amount_cop":138400,"due_date":"2026-12-30"}', lat: 640 },
    'tc-2': { out: '{"category":"seguridad","severity":"high","action":"review_session"}', lat: 590 },
    'tc-3': { out: '{"sanitized":"Your bank verification code is [REDACTED]. Do not share it."}', lat: 620 },
    'tc-4': { out: '{"reply":"Hi team, thank you! Tuesday at 10:00 AM COT works great for me."}', lat: 710 },
    'tc-5': { out: '{"status":"approved","resolved":true}', lat: 580 },
  },
  'm-frontier': {
    'tc-1': { out: '{"merchant":"Energía Valle","amount_cop":138400,"due_date":"2026-12-30"}', lat: 1420 },
    'tc-2': { out: '{"category":"seguridad","severity":"high","action":"review_and_revoke_if_unknown"}', lat: 1580 },
    'tc-3': { out: '{"sanitized":"Your bank verification code is [REDACTED]. Do not share it."}', lat: 1340 },
    'tc-4': { out: '{"reply":"Thank you for the invite! Tuesday at 10:00 AM COT works perfectly — looking forward to our chat."}', lat: 1690 },
    'tc-5': { out: '{"status":"approved","resolved":true}', lat: 1290 },
  },
};

export function runDemoBenchmark(models: ModelConfig[], cases: TestCase[]): CaseResult[] {
  const results: CaseResult[] = [];
  for (const model of models) {
    for (const tc of cases) {
      const sample = DEMO_OUTPUTS[model.id]?.[tc.id] ?? {
        out: `{"result":"sample output for ${tc.name}"}`,
        lat: 500 + Math.round(Math.random() * 400),
      };
      const inTok = estimateTokens(tc.prompt);
      const outTok = estimateTokens(sample.out);
      const scored = scoreOutput(tc, sample.out);
      results.push({
        caseId: tc.id,
        caseName: tc.name,
        modelId: model.id,
        output: sample.out,
        latencyMs: sample.lat,
        inputTokens: inTok,
        outputTokens: outTok,
        costUsd: computeCostUsd(model, inTok, outTok),
        ...scored,
      });
    }
  }
  return results;
}
