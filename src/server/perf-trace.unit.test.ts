import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  normalizePerfUrl,
  perfCounter,
  perfSpan,
  withPerfRequest,
} from './perf-trace';

const originalTrace = process.env.CHATMO_PERF_TRACE;
const originalFile = process.env.CHATMO_PERF_TRACE_FILE;
let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'chatmo-perf-'));
  process.env.CHATMO_PERF_TRACE = '1';
  process.env.CHATMO_PERF_TRACE_FILE = join(directory, 'trace.ndjson');
});

afterEach(async () => {
  if (originalTrace === undefined) delete process.env.CHATMO_PERF_TRACE;
  else process.env.CHATMO_PERF_TRACE = originalTrace;
  if (originalFile === undefined) delete process.env.CHATMO_PERF_TRACE_FILE;
  else process.env.CHATMO_PERF_TRACE_FILE = originalFile;
  await rm(directory, { recursive: true, force: true });
});

describe('development performance trace', () => {
  it('redacts route identities and query values', () => {
    expect(
      normalizePerfUrl(
        'https://alice.test/home/did:plc:abcdefghijklmnopqrstuvwx?compose=1&story=did:plc:x/abc&secret=yes',
      ),
    ).toBe('/home/:actor?compose=1&story=:redacted&secret=:redacted');
    expect(normalizePerfUrl('/avatar/did:plc:abcdefghijklmnopqrstuvwx')).toBe('/avatar/:did');
  });

  it('echoes a valid opaque request id only', async () => {
    const response = await withPerfRequest(
      new Request('https://chatmo.test/stories', {
        headers: { 'x-chatmo-perf-req': 'opaque-req-123' },
      }),
      async () => new Response('ok'),
    );
    await response.text();
    expect(response.headers.get('x-chatmo-perf-req')).toBe('opaque-req-123');

    const rejected = await withPerfRequest(
      new Request('https://chatmo.test/stories', {
        headers: { 'x-chatmo-perf-req': 'did:plc:abcdefghijklmnopqrstuvwx' },
      }),
      async () => new Response('ok'),
    );
    expect(rejected.headers.get('x-chatmo-perf-req')).toBeNull();
  });

  it('flushes one stable, value-free record only after the streamed body ends', async () => {
    const path = process.env.CHATMO_PERF_TRACE_FILE as string;
    const response = await withPerfRequest(
      new Request('https://chatmo.test/messages/did:plc:abcdefghijklmnopqrstuvwx?compose=1', {
        method: 'GET',
        headers: { 'x-chatmo-perf-req': 'trace-after-body' },
      }),
      async () => {
        perfCounter('mutual.verify.hit');
        await perfSpan('session.oauth.restore', async () => {
          await new Promise((resolve) => setTimeout(resolve, 2));
          return 'restored';
        });
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('part one'));
              controller.enqueue(new TextEncoder().encode(' part two'));
              controller.close();
            },
          }),
          { status: 200 },
        );
      },
    );

    expect(await readdir(directory)).not.toContain('trace.ndjson');
    expect(await response.text()).toBe('part one part two');

    const lines = (await readFile(path, 'utf8')).trim().split('\n');
    expect(lines).toHaveLength(1);
    const record = JSON.parse(lines[0] as string);
    expect(record).toMatchObject({
      req: 'trace-after-body',
      method: 'GET',
      route: '/messages/:did?compose=1',
      status: 200,
      responseBytes: 17,
      counters: { 'mutual.verify.hit': 1 },
    });
    expect(record.spans['session.oauth.restore']).toMatchObject({ count: 1 });
    expect(record.spans['session.oauth.restore'].totalMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(record)).not.toMatch(/did:plc|alice\.test|token|cookie/i);
  });
});
