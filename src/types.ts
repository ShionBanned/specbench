export interface TestCase {
  id: string;
  name: string;
  prompt: string;
  expectedContains: string[];
  requireJson: boolean;
  jsonSchema?: string;
}

export interface ModelConfig {
  id: string;
  label: string;
  provider: string;
  endpoint?: string;
  modelName: string;
  inputPer1kUsd: number;
  outputPer1kUsd: number;
  color: string;
}

export interface CaseResult {
  caseId: string;
  caseName: string;
  modelId: string;
  output: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  jsonValid: boolean;
  schemaValid?: boolean;
  accuracyScore: number; // 0..100
  passed: boolean;
  error?: string;
}

export interface ModelSummary {
  modelId: string;
  label: string;
  color: string;
  runs: number;
  accuracyPct: number;
  jsonValidPct: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  avgCostPer1kUsd: number;
  passRatePct: number;
}
