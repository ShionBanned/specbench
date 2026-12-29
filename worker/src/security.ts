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
