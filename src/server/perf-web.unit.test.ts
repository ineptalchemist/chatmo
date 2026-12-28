import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// Node-only harness helpers are JavaScript so the production Astro bundle never
// includes the runner. Keep their behavioral contract in Vitest.
import {
  aggregateSamples,
  dominantDelay,
  formatMarkdownReport,
  fixtureRuns,
  matchesSoftDocumentEntry,
  normalizePerfUrl,
  performanceDocumentTiming,
  parsePerfArgs,
  percentile,
  sanitizeReport,
} from '../../scripts/performance/core.mjs';

describe('performance harness core', () => {
  it('repeats the requested sample count independently per cache/process state', () => {
    const targets = { stories: '/stories', messages: '/messages' };
    expect(fixtureRuns({ samples: 3, targets }).runs.map((run) => run.state)).toEqual([
      'cold-browser-cold-bff',
      'cold-browser-cold-bff',
      'cold-browser-cold-bff',
      'cold-browser-warm-bff',
      'cold-browser-warm-bff',
      'cold-browser-warm-bff',
      'warm-browser-warm-bff',
      'warm-browser-warm-bff',
      'warm-browser-warm-bff',
    ]);
  });

  it('names the repeated state semantics without mixing cold and warm samples', () => {
    const { runs } = fixtureRuns({ samples: 2, targets: { stories: '/stories' } });
    expect(runs.every((run) => run.state === 'cold-browser-cold-bff' ? run.kind === 'hard' && !run.warmup : true)).toBe(true);
    expect(runs.filter((run) => run.state === 'cold-browser-warm-bff').every(
      (run) => run.warmup && run.warmupScope === 'separate-browser-context',
    )).toBe(true);
    expect(runs.filter((run) => run.state === 'warm-browser-warm-bff').every(
      (run) => run.kind === 'soft' && run.warmup && run.warmupScope === 'measurement-browser-context',
    )).toBe(true);
  });

  it('parses supported scenarios and defaults the sample count', () => {
    expect(parsePerfArgs(['--mode', 'fake'], {})).toMatchObject({ mode: 'fake', samples: 3 });
    expect(parsePerfArgs(['--mode=local', '--samples=5'], {})).toMatchObject({
      mode: 'local',
      samples: 5,
    });
  });

  it('rejects an unsupported mode or invalid sample count', () => {
    expect(() => parsePerfArgs(['--mode', 'production'], {})).toThrow(/mode/i);
    expect(() => parsePerfArgs(['--mode', 'fake', '--samples', '0'], {})).toThrow(/samples/i);
  });

  it('matches soft document entries with the same shape and required query values', () => {
    expect(matchesSoftDocumentEntry(
      '/stories?story=did%3Aplc%3Aalice%2Frkey&carousel=1',
      'https://chatmo.test/stories?story=did%3Aplc%3Aalice%2Frkey&carousel=1#story-slide-x',
    )).toBe(true);
    expect(matchesSoftDocumentEntry(
      '/stories?story=did%3Aplc%3Aalice%2Frkey&carousel=1',
      'https://chatmo.test/stories?story=did%3Aplc%3Aalice%2Frkey&carousel=0',
    )).toBe(false);
    expect(matchesSoftDocumentEntry('/messages?compose=1', '/messages?compose=0')).toBe(false);
  });

  it('uses route fetch timing and null document-load fields for soft navigation', () => {
    expect(performanceDocumentTiming({
      kind: 'soft',
      soft: { ttfbMs: 12, durationMs: 18, bytes: 345 },
      hard: { responseStart: 800, responseEnd: 900, domContentLoadedEventEnd: 1000, loadEventEnd: 1100 },
      fcpMs: 50,
    })).toEqual({
      ttfbMs: 12,
      durationMs: 18,
      bytes: 345,
      domContentLoadedMs: null,
      loadMs: null,
      fcpMs: null,
    });
  });

  it('calculates nearest-rank p50 and p95', () => {
    expect(percentile([10, 20, 30, 40], 50)).toBe(20);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
  });

  it('aggregates raw samples into count, p50 and p95', () => {
    expect(
      aggregateSamples([
        { totalMs: 10, document: { durationMs: 4 }, assets: { count: 2 } },
        { totalMs: 30, document: { durationMs: 8 }, assets: { count: 4 } },
        { totalMs: 20, document: { durationMs: 6 }, assets: { count: 3 } },
      ]),
    ).toEqual({
      sampleCount: 3,
      totalMs: { p50: 20, p95: 30 },
      documentDurationMs: { p50: 6, p95: 8 },
      assetCount: { p50: 3, p95: 4 },
    });
  });

  it('normalizes identity-bearing URLs and keeps only allowed query shapes', () => {
    expect(
      normalizePerfUrl(
        'https://alice.test/home/did:plc:abcdefghijklmnopqrstuvwx?compose=1&story=did:plc:x/abc&token=secret',
      ),
    ).toBe('/home/:actor?compose=1&story=:redacted&token=:redacted');
    expect(normalizePerfUrl('/media/did:plc:abcdefghijklmnopqrstuvwx/bafkreia1234567890')).toBe(
      '/media/:did/:cid',
    );
  });

  it('sanitizes state, identities and handles recursively without mutating input', () => {
    const input = {
      origin: 'https://alice.test',
      storageStatePath: '/home/me/.config/chatmo/live-state-a.json',
      cookie: 'sid=secret',
      did: 'did:plc:abcdefghijklmnopqrstuvwx',
      cid: 'bafkreia1234567890',
      handle: '@alice.test',
      nested: { token: 'abc', url: '/home/alice.test?story=secret' },
      requestId: 'perf-abcdefghijklmnopqrstuvwxyz-123456',
      samples: [{ value: 12 }],
    };
    const sanitized = sanitizeReport(input);
    expect(sanitized).toEqual({
      nested: { url: '/home/:actor?story=:redacted' },
      requestId: 'perf-abcdefghijklmnopqrstuvwxyz-123456',
      samples: [{ value: 12 }],
    });
    expect(input.cookie).toBe('sid=secret');
  });

  it('formats a compact report with run metadata, raw samples and percentiles', () => {
    const markdown = formatMarkdownReport({
      mode: 'fake',
      commit: 'abc1234',
      serverBuild: 'dev',
      fixture: 'fake-6-mutual-1-thread',
      browser: 'Chromium 123',
      processState: { browser: 'warm', bff: 'warm', pds: 'absent' },
      scenarios: [
        {
          state: 'warm-warm',
          route: '/messages',
          samples: [{ totalMs: 12, document: { durationMs: 4 }, assets: { count: 2 } }],
        },
      ],
      mutations: [{ route: '/messages/:did', totalMs: 18, mutation: { totalMs: 18 } }],
    });
    expect(markdown).toContain('# Web performance — fake');
    expect(markdown).toContain('commit `abc1234`');
    expect(markdown).toContain('serverBuild `dev`');
    expect(markdown).toContain('/messages');
    expect(markdown).toContain('raw=12');
    expect(markdown).toContain('p50=12ms p95=12ms');
    expect(markdown).toContain('POST→redirect→reread `/messages/:did`');
  });

  it('attributes the dominant delay to the largest measured category', () => {
    expect(
      dominantDelay({
        browserMs: 20,
        assetsMs: 5,
        serverLocalMs: 15,
        externalMs: 80,
        mutationMs: 2,
      }),
    ).toEqual({ category: 'external-pds-space', totalMs: 80 });
  });
});

describe('web responsiveness harness TLS', () => {
  const source = readFileSync(new URL('../../scripts/perf-web.mjs', import.meta.url), 'utf8');

  it('keeps Node and Chromium certificate validation enabled', () => {
    expect(source).not.toMatch(/\brejectUnauthorized\s*:/);
    expect(source).not.toContain('--ignore-certificate-errors');
    expect(source).not.toMatch(/ignoreHTTPSErrors\s*:\s*true/);
    expect(source).not.toContain('NODE_TLS_REJECT_UNAUTHORIZED');
  });

  it('configures the mkcert development CA for local TLS requests', () => {
    expect(source).toMatch(/\bCHATMO_DEV_CA\b/);
    expect(source).toMatch(/\bNODE_EXTRA_CA_CERTS\b/);
    expect(source).toMatch(/\bca\s*:/);
  });
});
