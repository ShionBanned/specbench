import { describe, expect, it } from 'vitest';
import { validateJsonSchema } from '../src/schema';
import { validateProxyEndpoint } from '../worker/src/security';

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
});
