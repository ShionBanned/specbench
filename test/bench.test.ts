import { describe, expect, it } from 'vitest';
import { buildSvgBadge, computeCostUsd, exportMarkdownReport, isValidJsonOutput, parseImportedCases, percentile, scoreOutput, splitCsvLine, summarizeModel } from '../src/bench';
import { DEFAULT_CASES, DEFAULT_MODELS, runDemoBenchmark } from '../src/demoData';

describe('SpecBench scoring engine', () => {
  it('computes p50, p95, p99 percentiles accurately', () => {
    const vals = [100, 200, 300, 400, 500, 1000];
    expect(percentile(vals, 50)).toBe(300);
    expect(percentile(vals, 95)).toBe(1000);
    expect(percentile([], 95)).toBe(0);
  });

  it('validates raw and fenced JSON outputs', () => {
    expect(isValidJsonOutput('{"ok":true}')).toBe(true);
    expect(isValidJsonOutput('```json\n{"ok":true}\n```')).toBe(true);
    expect(isValidJsonOutput('plain text')).toBe(false);
  });

  it('penalizes non-JSON outputs when requireJson is enabled', () => {
    const tc = DEFAULT_CASES[0]!;
    const bad = scoreOutput(tc, 'Energía Valle 138400 2026-12-30');
    expect(bad.jsonValid).toBe(false);
    expect(bad.passed).toBe(false);
    expect(bad.accuracyScore).toBe(50);
  });

  it('calculates per-request cost and summarizes demo runs', () => {
    const cost = computeCostUsd(DEFAULT_MODELS[0]!, 1000, 1000);
    expect(cost).toBeCloseTo(0.0005, 6);

    const results = runDemoBenchmark(DEFAULT_MODELS, DEFAULT_CASES);
    const summary = summarizeModel(DEFAULT_MODELS[1]!, results);
    expect(summary.runs).toBe(DEFAULT_CASES.length);
    expect(summary.jsonValidPct).toBe(100);

    const md = exportMarkdownReport([summary]);
    expect(md).toContain('| Balanced Tier |');
  });

  it('parses imported JSON and CSV test case sets', () => {
    const jsonCases = parseImportedCases(
      JSON.stringify([{ name: 'Date parse', prompt: 'Extract date', expectedContains: ['2027'], requireJson: true }]),
      'suite.json',
    );
    expect(jsonCases).toHaveLength(1);
    expect(jsonCases[0]!.expectedContains).toEqual(['2027']);

    const csvCases = parseImportedCases('name,prompt,expected,require_json\nCheck,Return ok,ok|true,false', 'suite.csv');
    expect(csvCases).toHaveLength(1);
    expect(csvCases[0]!.requireJson).toBe(false);
    expect(csvCases[0]!.expectedContains).toEqual(['ok', 'true']);
  });

  it('handles quoted commas and negative assertions (!term)', () => {
    const parts = splitCsvLine('"Invoice, Q4","Extract total, tax for ""Acme""",total|!error,true');
    expect(parts).toEqual(['Invoice, Q4', 'Extract total, tax for "Acme"', 'total|!error', 'true']);

    const tc = { id: 'n1', name: 'No negation', prompt: 'p', expectedContains: ['approved', '!not approved'], requireJson: false };
    expect(scoreOutput(tc, 'Payment was not approved').passed).toBe(false);
    expect(scoreOutput(tc, 'Payment was approved').passed).toBe(true);
  });

  it('generates safe SVG badge markup', () => {
    const svg = buildSvgBadge('SpecBench', '100% pass', '#10b981');
    expect(svg).toContain('<svg');
    expect(svg).toContain('SpecBench');
    expect(svg).toContain('100% pass');
  });
});
