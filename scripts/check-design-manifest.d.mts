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

export interface DesignManifestCheckResult {
  errors: string[];
  entryCount: number;
  baselineCount: number;
}

export function slugifyHeading(text: string): string;
export function markdownAnchors(markdown: string): string[];
export function findScreenKeys(pageSource: string): string[];
export function parsePreviewRoute(
  route: string,
): { surface: string; screen: string; pageFile: string } | null;
export function checkDesignManifest(options?: { root?: string }): Promise<DesignManifestCheckResult>;
