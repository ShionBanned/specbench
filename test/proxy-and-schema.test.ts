import { describe, expect, it } from 'vitest';
import { scoreOutput } from '../src/bench';
import { validateJsonSchema } from '../src/schema';
import {
  buildAnthropicRequestBody,
  isAnthropicHost,
  normalizeAnthropicResponse,
  validateProxyEndpoint,
} from '../worker/src/security';

describe('SpecBench anti-CORS proxy & JSON Schema validator', () => {
  it('allows only HTTPS requests to allowlisted LLM providers', () => {
    expect(validateProxyEndpoint('https://api.openai.com/v1/chat/completions').ok).toBe(true);
    expect(validateProxyEndpoint('https://openrouter.ai/api/v1/chat/completions').ok).toBe(true);
    expect(validateProxyEndpoint('https://api.groq.com/openai/v1/chat/completions').ok).toBe(true);
    expect(validateProxyEndpoint('http://api.openai.com/v1/chat/completions').ok).toBe(false);
    expect(validateProxyEndpoint('https://169.254.169.254/latest/meta-data').ok).toBe(false);
    expect(validateProxyEndpoint('https://evil.example.com/v1/chat/completions').ok).toBe(false);
  });

  it('validates required fields, types, enums, and numeric minimums', () => {
    const schema = {
      type: 'object' as const,
      required: ['intent', 'confidence'],
      properties: {
        intent: { type: 'string' as const, enum: ['refund', 'status', 'cancel'] },
        confidence: { type: 'number' as const, minimum: 0.5 },
      },
    };

    expect(validateJsonSchema({ intent: 'refund', confidence: 0.92 }, schema).valid).toBe(true);
    expect(validateJsonSchema({ intent: 'unknown', confidence: 0.92 }, schema).valid).toBe(false);
    expect(validateJsonSchema({ intent: 'refund', confidence: 0.2 }, schema).valid).toBe(false);
    expect(validateJsonSchema({ intent: 'refund' }, schema).valid).toBe(false);
  });

  it('enforces optional tc.jsonSchema inside scoreOutput', () => {
    const tc = {
      id: 'tc-schema',
      name: 'Schema check',
      prompt: 'Return JSON',
      expectedContains: ['refund'],
      requireJson: true,
      jsonSchema: JSON.stringify({
        type: 'object',
        required: ['intent', 'confidence'],
        properties: {
          intent: { type: 'string', enum: ['refund'] },
          confidence: { type: 'number', minimum: 0.7 },
        },
      }),
    };

    const validOut = scoreOutput(tc, '{"intent":"refund","confidence":0.95}');
    expect(validOut.jsonValid).toBe(true);
    expect(validOut.passed).toBe(true);
    expect(validOut.accuracyScore).toBe(100);

    const invalidOut = scoreOutput(tc, '{"intent":"refund","confidence":0.3}');
    expect(invalidOut.jsonValid).toBe(true);
    expect(invalidOut.schemaValid).toBe(false);
    expect(invalidOut.passed).toBe(false);
    expect(invalidOut.accuracyScore).toBe(50);
  });

  it('translates Anthropic native requests and responses to OpenAI shape', () => {
    expect(isAnthropicHost('https://api.anthropic.com/v1/messages')).toBe(true);
    expect(isAnthropicHost('https://api.openai.com/v1/chat/completions')).toBe(false);

    const req = buildAnthropicRequestBody({
      model: 'claude-sonnet-4-20250514',
      messages: [
        { role: 'system', content: 'Respond in JSON only.' },
        { role: 'user', content: 'Classify refund request.' },
      ],
      temperature: 0,
    });
    expect(req.system).toBe('Respond in JSON only.');
    expect(Array.isArray(req.messages)).toBe(true);
    expect((req.messages as unknown[]).length).toBe(1);

    const norm = normalizeAnthropicResponse({
      content: [{ text: '{"intent":"refund"}' }],
      usage: { input_tokens: 42, output_tokens: 18 },
    });
    expect((norm.choices as { message: { content: string } }[])[0].message.content).toBe('{"intent":"refund"}');
    expect((norm.usage as { prompt_tokens: number; completion_tokens: number }).prompt_tokens).toBe(42);
    expect((norm.usage as { prompt_tokens: number; completion_tokens: number }).completion_tokens).toBe(18);
  });
});
