#!/usr/bin/env node
// One-command visual snapshot + layout-overflow check for humans and agents.
// Usage:
//   pnpm design:snap
//   pnpm design:snap --only=landing,messages --palette=sunfade-light
//   pnpm design:snap --url=http://127.0.0.1:4321 --out=/tmp/opencode/chatmo-snaps
import { execSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const VALID_PALETTES = new Set(['pearl-dark', 'pearl-light', 'sunfade-dark', 'sunfade-light']);

function parseArgs(argv) {
  const opts = {
    url: 'http://127.0.0.1:4321',
    palette: 'pearl-dark',
    only: null,
    out: '/tmp/opencode/chatmo-snaps',
  };
  for (const arg of argv) {
    if (arg.startsWith('--url=')) opts.url = arg.slice(6).replace(/\/$/, '');
    else if (arg.startsWith('--palette=')) opts.palette = arg.slice(10);
    else if (arg.startsWith('--only=')) {
      opts.only = new Set(
        arg
          .slice(7)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      );
    } else if (arg.startsWith('--out=')) opts.out = arg.slice(6);
  }
  if (!VALID_PALETTES.has(opts.palette)) {
    throw new Error(`Invalid --palette=${opts.palette}. Expected one of: ${[...VALID_PALETTES].join(', ')}`);
  }
  return opts;
}

const TARGETS = [
  {
    name: 'landing',
    mobilePath: '/dev/landing?screen=mobile-landing',
    desktopPath: '/dev/landing?screen=desktop-landing',
  },
  { name: 'stories', mobilePath: '/stories', desktopPath: '/stories' },
  {
    name: 'carousel',
    mobilePath: '/dev/story-carousel?screen=mobile',
    desktopPath: '/dev/story-carousel?screen=desktop',
  },
  {
    name: 'carousel-expanded',
    mobilePath: '/dev/story-carousel?screen=mobile-expanded-chat',
    desktopPath: '/dev/story-carousel?screen=desktop-expanded-chat',
  },
  { name: 'messages', mobilePath: '/messages', desktopPath: '/messages' },
  {
    name: 'messages-proto',
    mobilePath: '/dev/messages-prototype?screen=mobile',
    desktopPath: '/dev/messages-prototype?screen=desktop',
  },
  {
    name: 'thread',
    mobilePath: '/messages/did:plc:k72mqx4v5tz2b3n7w6r4yf2a',
    desktopPath: '/messages/did:plc:k72mqx4v5tz2b3n7w6r4yf2a',
  },
  { name: 'profile', mobilePath: '/profile', desktopPath: '/profile' },
  {
    name: 'profile-proto',
    mobilePath: '/dev/profile-prototype?screen=mobile-populated',
    desktopPath: '/dev/profile-prototype?screen=desktop-populated',
  },
  { name: 'home', mobilePath: '/home/alice.test', desktopPath: '/home/alice.test' },
  { name: 'builder', mobilePath: '/profile/home', desktopPath: '/profile/home' },
  { name: 'settings', mobilePath: '/settings', desktopPath: '/settings' },
  { name: 'primitives', mobilePath: '/dev/primitives', desktopPath: '/dev/primitives' },
];

const VIEWPORTS = [
  { key: 'mobile', width: 390, height: 844 },
  { key: 'desktop', width: 1440, height: 900 },
];

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const outDir = path.join(opts.out, opts.palette);
  await mkdir(outDir, { recursive: true });

  const execPath =
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
    execSync('which chromium || which google-chrome || true').toString().trim();

  const browser = await chromium.launch(execPath ? { executablePath: execPath } : {});
  const originUrl = new URL(opts.url);
  const selected = opts.only ? TARGETS.filter((t) => opts.only.has(t.name)) : TARGETS;

  let overflowCount = 0;
  try {
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      await context.addCookies([
        {
          name: 'chatmo_palette',
          value: opts.palette,
          domain: originUrl.hostname,
          path: '/',
        },
      ]);
      const page = await context.newPage();

      for (const target of selected) {
        const routePath = vp.key === 'mobile' ? target.mobilePath : target.desktopPath;
        const fullUrl = `${opts.url}${routePath}`;
        await page.goto(fullUrl, { waitUntil: 'networkidle' });
        await page.evaluate((pal) => {
          document.documentElement.dataset.palette = pal;
        }, opts.palette);
        await page.waitForTimeout(120);

        const metrics = await page.evaluate(() => {
          const checks = [
            {
              label: 'document',
              overflowX: Math.max(
                0,
                document.documentElement.scrollWidth - document.documentElement.clientWidth,
              ),
            },
          ];

          // `.app-shell` and `body` lock overflow: hidden, so also inspect `.app-shell`,
          // `#main`, and non-horizontal-scrolling regions inside them for clipped overflow.
          const regions = document.querySelectorAll('.app-shell, .app-shell > *, #main, #main > *');
          for (const el of regions) {
            if (!(el instanceof HTMLElement)) continue;
            if (el.matches('.visually-hidden, .sr-only')) continue;
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') continue;
            if (style.overflowX === 'auto' || style.overflowX === 'scroll') continue;
            if (el.matches('[data-rail], .story-rail, .stories-rail')) continue;
            const diff = Math.max(0, el.scrollWidth - el.clientWidth);
            if (diff > 1) {
              const tag = el.tagName.toLowerCase();
              const cls = el.className && typeof el.className === 'string'
                ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
                : '';
              checks.push({ label: `${tag}${cls}`, overflowX: diff });
            }
          }

          checks.sort((a, b) => b.overflowX - a.overflowX);
          return {
            overflowX: checks[0]?.overflowX ?? 0,
            overflowTarget: checks[0]?.label ?? 'document',
            title: document.title,
          };
        });

        const file = path.join(outDir, `${target.name}-${vp.key}.png`);
        await page.screenshot({ path: file });

        const flag =
          metrics.overflowX > 1
            ? `OVERFLOW +${metrics.overflowX}px (${metrics.overflowTarget})`
            : 'ok';
        if (metrics.overflowX > 1) overflowCount += 1;
        console.log(`${target.name.padEnd(11)} ${vp.key.padEnd(8)} ${flag.padEnd(28)} ${file}`);
      }

      await context.close();
    }
  } finally {
    await browser.close();
  }

  console.log(`\nSaved ${selected.length * VIEWPORTS.length} snapshots in ${outDir} (overflows: ${overflowCount})`);
  if (overflowCount > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
