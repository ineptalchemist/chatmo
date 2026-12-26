// Development-only request performance trace. The middleware initializes one
// AsyncLocalStorage record per request and flushes it after the response stream
// finishes; production paths are gated out by import.meta.env.DEV.
// Unit tests: perf-trace.unit.test.ts.
import { AsyncLocalStorage } from 'node:async_hooks';
import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const DID_PATTERN = /did:[a-z0-9]+:[A-Za-z0-9._:%-]+/gi;
const CID_PATTERN = /baf[a-z0-9]{10,}/gi;
const OPAQUE_REQUEST_ID = /^[A-Za-z0-9_-]{8,128}$/;
const SHAPE_QUERY_KEYS = new Set(['compose', 'carousel']);

interface SpanAggregate {
  count: number;
  totalMs: number;
  maxMs: number;
}

interface PerfContext {
  startedAt: number;
  req: string | null;
  method: string;
  route: string;
  responseStatus: number | null;
  responseBytes: number;
  counters: Map<string, number>;
  spans: Map<string, SpanAggregate>;
  flushed: boolean;
}

const storage = new AsyncLocalStorage<PerfContext>();

function enabled(): boolean {
  return import.meta.env.DEV && Boolean(process.env.CHATMO_PERF_TRACE);
}

function now(): number {
  return performance.now();
}

function validRequestId(value: string | null): string | null {
  if (!value || !OPAQUE_REQUEST_ID.test(value)) return null;
  // Belt + suspenders: an opaque token must never accidentally look like an
  // account identifier even if the lexical rule changes later.
  if (DID_PATTERN.test(value) || CID_PATTERN.test(value)) return null;
  return value;
}

function normalizePathname(pathname: string): string {
  let normalized = pathname.replace(DID_PATTERN, ':did').replace(CID_PATTERN, ':cid');
  if (normalized.startsWith('/home/')) normalized = '/home/:actor';
  return normalized;
}

export function normalizePerfUrl(value: string | URL): string {
  let url: URL;
  try {
    url = value instanceof URL ? value : new URL(value, 'https://performance.invalid');
  } catch {
    return normalizePathname(String(value).split(/[?#]/, 1)[0] || '/');
  }
  const query: string[] = [];
  for (const [key, rawValue] of url.searchParams) {
    const allowed = SHAPE_QUERY_KEYS.has(key) && rawValue === '1';
    query.push(`${encodeURIComponent(key)}=${allowed ? '1' : ':redacted'}`);
  }
  return `${normalizePathname(url.pathname || '/')}${query.length > 0 ? `?${query.join('&')}` : ''}`;
}

export function perfCounter(name: string, amount = 1): void {
  if (!enabled()) return;
  const context = storage.getStore();
  if (!context || !/^[a-z][a-z0-9_.-]{0,95}$/i.test(name)) return;
  context.counters.set(name, (context.counters.get(name) ?? 0) + amount);
}

export async function perfSpan<T>(name: string, task: () => Promise<T>): Promise<T> {
  if (!enabled()) return task();
  const context = storage.getStore();
  if (!context || !/^[a-z][a-z0-9_.-]{0,95}$/i.test(name)) return task();
  const started = now();
  try {
    return await task();
  } finally {
    const elapsed = Math.max(0, now() - started);
    const aggregate = context.spans.get(name) ?? { count: 0, totalMs: 0, maxMs: 0 };
    aggregate.count += 1;
    aggregate.totalMs += elapsed;
    aggregate.maxMs = Math.max(aggregate.maxMs, elapsed);
    context.spans.set(name, aggregate);
  }
}

function rounded(value: number): number {
  return Math.round(value * 100) / 100;
}

function traceRecord(context: PerfContext): string {
  const spans = Object.fromEntries(
    [...context.spans.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, value]) => [
        name,
        { count: value.count, totalMs: rounded(value.totalMs), maxMs: rounded(value.maxMs) },
      ]),
  );
  const counters = Object.fromEntries([...context.counters.entries()].sort(([a], [b]) => a.localeCompare(b)));
  return `${JSON.stringify({
    ts: new Date().toISOString(),
    req: context.req,
    method: context.method,
    route: context.route,
    status: context.responseStatus,
    requestMs: rounded(Math.max(0, now() - context.startedAt)),
    responseBytes: context.responseBytes,
    spans,
    counters,
  })}\n`;
}

async function flush(context: PerfContext): Promise<void> {
  if (context.flushed) return;
  context.flushed = true;
  const record = traceRecord(context);
  const file = process.env.CHATMO_PERF_TRACE_FILE;
  try {
    if (file) {
      await mkdir(dirname(file), { recursive: true });
      await appendFile(file, record, 'utf8');
    } else {
      process.stderr.write(`[perf-trace] ${record}`);
    }
  } catch (error) {
    // Diagnostics must never change request behavior. Log only a stable code,
    // never a file path or request identity.
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'UNKNOWN';
    process.stderr.write(`[perf-trace] write failed (${code})\n`);
  }
}

function completeBody(context: PerfContext, response: Response): ReadableStream<Uint8Array> | null {
  const body = response.body;
  if (!body) return null;
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const chunk = await reader.read();
        if (chunk.done) {
          await flush(context);
          controller.close();
          return;
        }
        context.responseBytes += chunk.value?.byteLength ?? 0;
        if (chunk.value) controller.enqueue(chunk.value);
      } catch (error) {
        await flush(context);
        controller.error(error);
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } finally {
        await flush(context);
      }
    },
  });
}

export async function withPerfRequest(
  request: Request,
  next: () => Promise<Response>,
): Promise<Response> {
  if (!enabled()) return next();
  const req = validRequestId(request.headers.get('x-chatmo-perf-req'));
  const context: PerfContext = {
    startedAt: now(),
    req,
    method: request.method.toUpperCase(),
    route: normalizePerfUrl(request.url),
    responseStatus: null,
    responseBytes: 0,
    counters: new Map(),
    spans: new Map(),
    flushed: false,
  };
  return storage.run(context, async () => {
    let response: Response;
    try {
      response = await perfSpan('server.render', next);
      context.responseStatus = response.status;
    } catch (error) {
      context.responseStatus = 500;
      await flush(context);
      throw error;
    }
    const body = completeBody(context, response);
    if (!body) await flush(context);
    const headers = new Headers(response.headers);
    if (req) headers.set('x-chatmo-perf-req', req);
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  });
}
