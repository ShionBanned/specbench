export const ALLOWED_LLM_HOSTS = new Set<string>([
  'api.openai.com',
  'openrouter.ai',
  'api.groq.com',
  'api.anthropic.com',
  'generativelanguage.googleapis.com',
  'api.together.xyz',
  'api.fireworks.ai',
  'api.mistral.ai',
  'api.deepseek.com',
]);

export function validateProxyEndpoint(rawUrl: string): { ok: boolean; error?: string; url?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'invalid_endpoint_url' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'https_required' };
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_LLM_HOSTS.has(host)) {
    return { ok: false, error: `host_not_allowlisted:${host}` };
  }
  return { ok: true, url: parsed.toString() };
}

export function isAnthropicHost(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).hostname.toLowerCase() === 'api.anthropic.com';
  } catch {
    return false;
  }
}

export function buildAnthropicRequestBody(params: {
  model: string;
  messages: { role?: string; content?: string }[];
  temperature?: number;
  max_tokens?: number;
}): Record<string, unknown> {
  const systemParts: string[] = [];
  const filteredMessages: { role: 'user' | 'assistant'; content: string }[] = [];

  for (const m of params.messages) {
    const content = String(m.content ?? '');
    if (m.role === 'system') {
      systemParts.push(content);
    } else {
      filteredMessages.push({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content,
      });
    }
  }

  return {
    model: params.model,
    max_tokens: typeof params.max_tokens === 'number' && Number.isFinite(params.max_tokens) ? params.max_tokens : 1024,
    temperature: typeof params.temperature === 'number' ? params.temperature : 0,
    ...(systemParts.length > 0 ? { system: systemParts.join('\n\n') } : {}),
    messages: filteredMessages,
  };
}

export function normalizeAnthropicResponse(data: Record<string, unknown>): Record<string, unknown> {
  const blocks = Array.isArray(data.content) ? (data.content as { text?: string }[]) : [];
  const text = blocks.map((b) => b.text ?? '').join('');
  const usage = (data.usage ?? {}) as { input_tokens?: number; output_tokens?: number };
  return {
    choices: [{ message: { content: text } }],
    usage: {
      prompt_tokens: usage.input_tokens ?? 0,
      completion_tokens: usage.output_tokens ?? 0,
    },
  };
}

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}
