import { ALLOWED_LLM_HOSTS, jsonResponse, validateProxyEndpoint } from './security';

interface FetcherLike {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  ASSETS?: FetcherLike;
}

interface ProxyChatBody {
  endpoint?: string;
  model?: string;
  messages?: unknown[];
  temperature?: number;
  max_tokens?: number;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!pathname.startsWith('/api/')) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
    }

    if (pathname === '/api/health' && request.method === 'GET') {
      return jsonResponse({
        ok: true,
        service: 'specbench',
        proxyEnabled: true,
        allowlistedHosts: [...ALLOWED_LLM_HOSTS],
      });
    }

    if (pathname === '/api/proxy/chat' && request.method === 'POST') {
      const authHeader = request.headers.get('Authorization') ?? '';
      if (!authHeader.toLowerCase().startsWith('bearer ') || authHeader.length < 12) {
        return jsonResponse({ error: 'missing_api_key' }, 401);
      }

      const body = (await request.json().catch(() => ({}))) as ProxyChatBody;
      const endpointCheck = validateProxyEndpoint(String(body.endpoint ?? ''));
      if (!endpointCheck.ok || !endpointCheck.url) {
        return jsonResponse({ error: endpointCheck.error }, 400);
      }
      if (!body.model || !Array.isArray(body.messages) || body.messages.length === 0) {
        return jsonResponse({ error: 'model_and_messages_required' }, 400);
      }

      // Forward in memory only — never log or persist Authorization header.
      const upstreamPayload: Record<string, unknown> = {
        model: String(body.model).trim(),
        messages: body.messages,
        temperature: typeof body.temperature === 'number' ? body.temperature : 0,
      };
      if (typeof body.max_tokens === 'number' && Number.isFinite(body.max_tokens)) {
        upstreamPayload.max_tokens = body.max_tokens;
      }

      const t0 = Date.now();
      try {
        const upstream = await fetch(endpointCheck.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: authHeader,
          },
          body: JSON.stringify(upstreamPayload),
        });
        const latencyMs = Date.now() - t0;
        const text = await upstream.text();
        return new Response(text, {
          status: upstream.status,
          headers: {
            'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json; charset=utf-8',
            'X-SpecBench-Latency-Ms': String(latencyMs),
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'no-store',
          },
        });
      } catch (err) {
        return jsonResponse(
          { error: 'upstream_fetch_failed', detail: err instanceof Error ? err.message : 'unknown' },
          502
        );
      }
    }

    return jsonResponse({ error: 'not_found' }, 404);
  },
};
