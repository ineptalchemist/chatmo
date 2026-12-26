const SUPPORTED_MODES = new Set(['fake', 'local', 'live']);
const STATE_NAMES = ['cold-browser-cold-bff', 'cold-browser-warm-bff', 'warm-browser-warm-bff'];
const SHAPE_QUERY_KEYS = new Set(['compose', 'carousel']);
const SENSITIVE_KEYS = /(?:^|_)(?:origin|host(?:name)?|cookie(?:s)?|authorization|access[_-]?token|refresh[_-]?token|token|sid|oauth|statepath|storagestate|handle(?:s)?|did|cid)(?:$|_)/i;
const DID_PATTERN = /did:[a-z0-9]+:[A-Za-z0-9._:%-]+/gi;
const CID_PATTERN = /baf[a-z0-9]{10,}/gi;
const OPAQUE_REQUEST_ID = /^[A-Za-z0-9_-]{8,128}$/;

function argumentValue(argv, index, name) {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} needs a value`);
  return value;
}

export function parsePerfArgs(argv = process.argv.slice(2), env = process.env) {
  const options = {
    mode: env.CHATMO_PERF_MODE ?? 'fake',
    samples: 3,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--mode') {
      options.mode = argumentValue(argv, index, '--mode');
      index += 1;
    } else if (arg.startsWith('--mode=')) {
      options.mode = arg.slice('--mode='.length);
    } else if (arg === '--samples') {
      options.samples = Number(argumentValue(argv, index, '--samples'));
      index += 1;
    } else if (arg.startsWith('--samples=')) {
      options.samples = Number(arg.slice('--samples='.length));
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (!SUPPORTED_MODES.has(options.mode)) {
    throw new Error(`mode must be one of: ${[...SUPPORTED_MODES].join(', ')}`);
  }
  if (!Number.isInteger(options.samples) || options.samples < 1 || options.samples > 20) {
    throw new Error('samples must be an integer from 1 to 20');
  }
  return options;
}

export function percentile(values, percent) {
  const finite = values.filter((value) => typeof value === 'number' && Number.isFinite(value));
  if (finite.length === 0) return null;
  const sorted = [...finite].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((Math.max(0, Math.min(100, percent)) / 100) * sorted.length));
  return sorted[rank - 1] ?? null;
}

function metricSummary(values) {
  return { p50: percentile(values, 50), p95: percentile(values, 95) };
}

export function aggregateSamples(samples) {
  return {
    sampleCount: samples.length,
    totalMs: metricSummary(samples.map((sample) => sample.totalMs)),
    documentDurationMs: metricSummary(samples.map((sample) => sample.document?.durationMs)),
    assetCount: metricSummary(samples.map((sample) => sample.assets?.count)),
  };
}

function redactPathname(pathname) {
  let result = pathname
    .replace(DID_PATTERN, ':did')
    .replace(CID_PATTERN, ':cid');
  if (result.startsWith('/home/')) result = '/home/:actor';
  return result;
}

export function normalizePerfUrl(value) {
  let url;
  let fallback;
  try {
    url = new URL(String(value), 'https://performance.invalid');
  } catch {
    fallback = String(value).split(/[?#]/, 1)[0] || '/';
    return redactPathname(fallback);
  }
  const pathname = redactPathname(url.pathname || '/');
  const query = [];
  for (const [key, rawValue] of url.searchParams) {
    const allowed = SHAPE_QUERY_KEYS.has(key) && rawValue === '1';
    query.push(`${encodeURIComponent(key)}=${allowed ? '1' : ':redacted'}`);
  }
  return `${pathname}${query.length > 0 ? `?${query.join('&')}` : ''}`;
}

function sanitizeString(value, key = '') {
  let out = String(value);
  if (key.toLowerCase().includes('url') || /^https?:\/\//i.test(out) || out.startsWith('/')) {
    return normalizePerfUrl(out);
  }
  return out
    .replace(DID_PATTERN, ':did')
    .replace(CID_PATTERN, ':cid')
    .replace(/@[A-Za-z0-9._-]+(?:\.[A-Za-z]{2,})+/g, ':handle')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer <redacted>');
}

export function sanitizeReport(value) {
  if (Array.isArray(value)) return value.map((item) => sanitizeReport(item));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      const folded = key.toLowerCase().replace(/[^a-z]/g, '');
      if (
        SENSITIVE_KEYS.test(key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)) ||
        /^(?:origin|hostname|host|cookie|cookies|authorization|token|sid|oauth|did|cid|handle|handles)$/.test(folded) ||
        folded.includes('storagestate') ||
        folded.includes('statepath') ||
        folded.endsWith('token')
      ) continue;
      out[key] = sanitizeReport(item, key);
    }
    return out;
  }
  if (typeof value === 'string') return sanitizeString(value);
  return value;
}

export function matchesSoftDocumentEntry(routePath, entryUrl) {
  const route = new URL(String(routePath), 'https://performance.invalid');
  const entry = new URL(String(entryUrl), 'https://performance.invalid');
  if (entry.pathname !== route.pathname) return false;
  return [...route.searchParams.keys()].every(
    (key) => entry.searchParams.has(key) && entry.searchParams.get(key) === route.searchParams.get(key),
  );
}

export function performanceDocumentTiming({ kind, soft, hard, fcpMs }) {
  if (kind === 'soft') {
    return {
      ttfbMs: soft?.ttfbMs ?? null,
      durationMs: soft?.durationMs ?? null,
      bytes: soft?.bytes ?? null,
      domContentLoadedMs: null,
      loadMs: null,
      fcpMs: null,
    };
  }
  return {
    ttfbMs: hard?.responseStart ?? null,
    durationMs: hard?.responseEnd ?? null,
    bytes: hard?.encodedBodySize ?? hard?.transferSize ?? null,
    domContentLoadedMs: hard?.domContentLoadedEventEnd ?? null,
    loadMs: hard?.loadEventEnd ?? null,
    fcpMs: fcpMs ?? null,
  };
}

function processStateText(state) {
  if (!state) return 'not recorded';
  const entries = Object.entries(state).map(([key, value]) => `${key}=${value}`);
  return entries.join(', ');
}

export function fixtureRuns({ samples, targets }) {
  const routes = ['stories', 'story', 'messages', 'thread', 'profile', 'builder', 'home']
    .map((name) => ({ name, path: targets[name] }))
    .filter((item) => item.path);
  const runs = [];
  for (const [stateIndex, state] of STATE_NAMES.entries()) {
    for (let index = 0; index < samples; index += 1) {
      runs.push({
        state,
        kind: stateIndex === 2 ? 'soft' : 'hard',
        warmup: stateIndex > 0,
        warmupScope: stateIndex === 1
          ? 'separate-browser-context'
          : stateIndex === 2
            ? 'measurement-browser-context'
            : 'none',
      });
    }
  }
  return { routes, runs };
}

export function dominantDelay(sample) {
  const categories = [
    ['browser-router', sample.browserMs ?? 0],
    ['assets', sample.assetsMs ?? 0],
    ['request-local-server', sample.serverLocalMs ?? 0],
    ['external-pds-space', sample.externalMs ?? 0],
    ['post-redirect-reread', sample.mutationMs ?? 0],
  ].sort((a, b) => b[1] - a[1]);
  const [category, totalMs] = categories[0] ?? ['unattributed', 0];
  return { category, totalMs };
}

export function formatMarkdownReport(input) {
  const report = sanitizeReport(input);
  const lines = [
    `# Web performance — ${report.mode}`,
    '',
    `commit \`${report.commit}\` · serverBuild \`${report.serverBuild}\` · fixture \`${report.fixture}\` · browser \`${report.browser}\``,
    `process state: ${processStateText(report.processState)}`,
    `samples requested: ${report.samplesRequested ?? Math.max(...(report.scenarios ?? []).map((item) => item.samples?.length ?? 0), 0)} per state`,
    '',
  ];
  for (const scenario of report.scenarios ?? []) {
    const aggregate = aggregateSamples(scenario.samples ?? []);
    const raws = (scenario.samples ?? []).map((sample) => sample.totalMs).join(',');
    const state = scenario.state ?? [...new Set((scenario.samples ?? []).map((sample) => sample.state).filter(Boolean))].join('/');
    lines.push(`- \`${scenario.route}\` · ${scenario.fixture ?? report.fixture} · ${state || 'unspecified'} · n=${aggregate.sampleCount}`);
    lines.push(
      `  raw=${raws} · p50=${roundMs(aggregate.totalMs.p50)}ms p95=${roundMs(aggregate.totalMs.p95)}ms · document p50=${roundMs(aggregate.documentDurationMs.p50)}ms p95=${roundMs(aggregate.documentDurationMs.p95)}ms`,
    );
    if (scenario.dominant) {
      lines.push(`  dominant: ${scenario.dominant.category} (${roundMs(scenario.dominant.totalMs)}ms)`);
    }
  }
  for (const mutation of report.mutations ?? []) {
    lines.push(`- POST→redirect→reread \`${mutation.route}\` · ${mutation.actorRole ?? 'actor not recorded'} · ${roundMs(mutation.mutation?.totalMs ?? mutation.totalMs)}ms`);
  }
  return `${lines.join('\n')}\n`;
}

function roundMs(value) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
}

export function validPerfRequestId(value) {
  return typeof value === 'string' && OPAQUE_REQUEST_ID.test(value) ? value : null;
}

export function perfUsage() {
  return `Usage: pnpm perf:web --mode fake|local|live [--samples N]

Emits sanitized raw JSON + Markdown under test-results/perf/. Live mode is
read-only and reports SKIP when CHATMO_LIVE_STATE_A is absent.

Options:
  --mode <mode>       fake, local, or live (default: fake)
  --samples <1..20>   samples per state/route (default: 3)
  -h, --help          show this help`;
}
