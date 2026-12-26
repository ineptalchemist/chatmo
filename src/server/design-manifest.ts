// Dev-only reader for design/manifest.json and the committed screenshot
// baselines in e2e/__screenshots__: both are read at request time from the repo
// (never bundled into the production build). Powers /dev/design and the
// /dev/design-baseline/[name] route. Covered by design-manifest.unit.test.ts.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export interface DesignManifestEntry {
  id: string;
  surface: string;
  title: string;
  route: string;
  viewport: { width: number; height: number };
  theme: 'light' | 'dark';
  baseline: string;
  spec: string;
  test: { file: string; title: string };
  designRef?: string;
}

export interface DesignSurfaceGroup {
  surface: string;
  entries: DesignManifestEntry[];
}

export interface DesignManifest {
  version: number;
  entries: DesignManifestEntry[];
}

const MANIFEST_URL = new URL('../../design/manifest.json', import.meta.url);
const SCREENSHOT_DIR_URL = new URL('../../e2e/__screenshots__/', import.meta.url);
const BASELINE_NAME = /^[a-z0-9-]+\.png$/;

export async function loadDesignManifest(): Promise<DesignManifest> {
  try {
    const raw = await readFile(MANIFEST_URL, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DesignManifest>;
    return {
      version: typeof parsed.version === 'number' ? parsed.version : 0,
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
    };
  } catch {
    return { version: 0, entries: [] };
  }
}

export function groupManifestBySurface(entries: DesignManifestEntry[]): DesignSurfaceGroup[] {
  const groups: DesignSurfaceGroup[] = [];
  const bySurface = new Map<string, DesignSurfaceGroup>();
  for (const entry of entries) {
    let group = bySurface.get(entry.surface);
    if (!group) {
      group = { surface: entry.surface, entries: [] };
      bySurface.set(entry.surface, group);
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups;
}

export function baselineSrc(entry: DesignManifestEntry): string {
  return `/dev/design-baseline/${path.posix.basename(entry.baseline)}`;
}

export async function readDesignBaseline(name: string): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!BASELINE_NAME.test(name)) return null;
  const { entries } = await loadDesignManifest();
  if (!entries.some((entry) => entry.baseline === `e2e/__screenshots__/${name}`)) {
    return null;
  }
  try {
    return new Uint8Array(await readFile(new URL(name, SCREENSHOT_DIR_URL)));
  } catch {
    return null;
  }
}
