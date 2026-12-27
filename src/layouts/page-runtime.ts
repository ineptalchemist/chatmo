// Shared ClientRouter lifecycle registration: each key binds once per window.
// `setup` runs for the current document immediately and registers the given
// document events; Astro swaps replace DOM, not this module or its listeners.

export interface PageRuntimeEntry {
  bound: boolean;
}

interface PageRuntimeRegistry {
  entries: Map<string, PageRuntimeEntry>;
}

type PageRuntimeWindow = Window & {
  __chatmoPageRuntimes?: PageRuntimeRegistry;
};

export function registerPageRuntime(
  key: string,
  setup: (document: Document) => void,
  doc: Document = document,
): boolean {
  const win = doc.defaultView;
  if (!win) return false;
  const runtimeWindow = win as PageRuntimeWindow;
  const registry = (runtimeWindow.__chatmoPageRuntimes ??= { entries: new Map() });
  if (registry.entries.has(key)) return false;
  registry.entries.set(key, { bound: true });
  setup(doc);
  return true;
}
