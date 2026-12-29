import {
  ALLOWED_LLM_HOSTS,
  buildAnthropicRequestBody,
  isAnthropicHost,
  jsonResponse,
  normalizeAnthropicResponse,
  validateProxyEndpoint,
} from './security';

interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ success: boolean }>;
}

interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

interface FetcherLike {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  ASSETS?: FetcherLike;
  DB?: D1DatabaseLike;
}

interface ProxyChatBody {
  endpoint?: string;
  model?: string;
  messages?: unknown[];
  temperature?: number;
  max_tokens?: number;
}

const SLUG_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const MAX_SHARE_BYTES = 150 * 1024;

function generateSlug(length = 8): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let slug = '';
  for (const b of bytes) {
    slug += SLUG_ALPHABET[b % SLUG_ALPHABET.length];
  }
  return slug;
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
        dbBound: Boolean(env.DB),
        allowlistedHosts: [...ALLOWED_LLM_HOSTS],
      });
    }

    if (pathname === '/api/runs/share' && request.method === 'POST') {
      if (!env.DB) return jsonResponse({ error: 'd1_not_bound' }, 503);
      const raw = await request.text();
      if (new TextEncoder().encode(raw).length > MAX_SHARE_BYTES) {
        return jsonResponse({ error: 'payload_too_large' }, 413);
      }
      let body: { title?: string; payload?: unknown };
      try {
        body = JSON.parse(raw) as { title?: string; payload?: unknown };
      } catch {
        return jsonResponse({ error: 'invalid_json' }, 400);
      }
      if (!body.payload || typeof body.payload !== 'object') {
        return jsonResponse({ error: 'payload_required' }, 400);
      }
      const title = String(body.title ?? 'SpecBench Snapshot').trim().slice(0, 120) || 'SpecBench Snapshot';
      const payloadJson = JSON.stringify(body.payload);
      const createdAt = new Date().toISOString();
      const slug = generateSlug(8);

      await env.DB.prepare(
        'INSERT INTO shared_runs (slug, title, payload_json, created_at) VALUES (?1, ?2, ?3, ?4)'
      )
        .bind(slug, title, payloadJson, createdAt)
        .run();

      return jsonResponse({ slug, url: `/?share=${slug}`, createdAt }, 201);
    }

    const shareMatch = pathname.match(/^\/api\/runs\/([a-zA-Z0-9]{6,16})$/);
    if (shareMatch && request.method === 'GET') {
      if (!env.DB) return jsonResponse({ error: 'd1_not_bound' }, 503);
      const row = await env.DB.prepare(
        'SELECT slug, title, payload_json, created_at FROM shared_runs WHERE slug = ?1'
      )
        .bind(shareMatch[1])
        .first<{ slug: string; title: string; payload_json: string; created_at: string }>();

      if (!row) return jsonResponse({ error: 'share_not_found' }, 404);
      let payload: unknown = null;
      try {
        payload = JSON.parse(row.payload_json);
      } catch {
        return jsonResponse({ error: 'corrupt_snapshot' }, 500);
      }
      return jsonResponse({
        slug: row.slug,
        title: row.title,
        payload,
        createdAt: row.created_at,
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
      const anthropic = isAnthropicHost(endpointCheck.url);
      const apiKey = authHeader.replace(/^Bearer\s+/i, '').trim();
      const upstreamPayload: Record<string, unknown> = anthropic
        ? buildAnthropicRequestBody({
            model: String(body.model).trim(),
            messages: body.messages as { role?: string; content?: string }[],
            temperature: body.temperature,
            max_tokens: body.max_tokens,
          })
        : {
            model: String(body.model).trim(),
            messages: body.messages,
            temperature: typeof body.temperature === 'number' ? body.temperature : 0,
            ...(typeof body.max_tokens === 'number' && Number.isFinite(body.max_tokens)
              ? { max_tokens: body.max_tokens }
              : {}),
          };

      const t0 = Date.now();
      try {
        const upstream = await fetch(endpointCheck.url, {
          method: 'POST',
          signal: AbortSignal.timeout(25000),
          headers: anthropic
            ? {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01',
              }
            : {
                'Content-Type': 'application/json',
                Authorization: authHeader,
              },
          body: JSON.stringify(upstreamPayload),
        });
        const latencyMs = Date.now() - t0;
        const text = await upstream.text();
        let responseBody = text;
        if (anthropic && upstream.ok) {
          try {
            const parsed = JSON.parse(text) as Record<string, unknown>;
            responseBody = JSON.stringify(normalizeAnthropicResponse(parsed));
          } catch {
            // Leave raw body if upstream was not JSON
          }
        }
        return new Response(responseBody, {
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
