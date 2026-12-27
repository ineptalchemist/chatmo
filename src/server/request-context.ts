// Request-scoped AsyncLocalStorage memoization (Slice 1, #156).
// Shares exact read promises only inside one HTTP request lifetime, keyed by
// scope object and viewer identifier. Executes directly with no caching outside
// an active request context.
// Tests: request-context.unit.test.ts, space-request-dedupe.unit.test.ts.
import { AsyncLocalStorage } from 'node:async_hooks';

type KeyMap = Map<string, Promise<unknown>>;
type RequestStore = Map<object, Map<string, KeyMap>>;

interface RequestMemoMatch {
  readonly scope: object;
  readonly viewer: string;
  readonly key: string;
}

const storage = new AsyncLocalStorage<RequestStore>();
const localsStores = new WeakMap<object, RequestStore>();

// Binds one store per Astro `context.locals` when provided so an internal
// `Astro.rewrite(...)` stays in the same request context while distinct HTTP
// requests remain isolated and garbage-collect with `locals`.
export function runWithRequestContext<T>(fn: () => Promise<T>, locals?: object): Promise<T> {
  if (!locals || typeof locals !== 'object') return storage.run(new Map(), fn);
  let store = localsStores.get(locals);
  if (!store) {
    store = new Map();
    localsStores.set(locals, store);
  }
  return storage.run(store, fn);
}

export function memoizeRequest<T>(
  scope: object,
  viewer: string,
  key: string,
  compute: () => Promise<T>,
): Promise<T> {
  const store = storage.getStore();
  if (!store) return compute();

  let viewerMap = store.get(scope);
  if (!viewerMap) store.set(scope, (viewerMap = new Map()));
  let keyMap = viewerMap.get(viewer);
  if (!keyMap) viewerMap.set(viewer, (keyMap = new Map()));

  const existing = keyMap.get(key);
  if (existing) return existing as Promise<T>;

  let promise: Promise<T>;
  try {
    promise = compute();
  } catch (error) {
    return Promise.reject(error);
  }

  const tracked = promise.catch((error: unknown) => {
    if (keyMap.get(key) === tracked) keyMap.delete(key);
    throw error;
  });
  keyMap.set(key, tracked);
  return tracked;
}

export function invalidateRequest(predicate: (match: RequestMemoMatch) => boolean): void {
  const store = storage.getStore();
  if (!store) return;

  for (const [scope, viewerMap] of store) {
    for (const [viewer, keyMap] of viewerMap) {
      for (const key of keyMap.keys()) {
        if (predicate({ scope, viewer, key })) keyMap.delete(key);
      }
      if (keyMap.size === 0) viewerMap.delete(viewer);
    }
    if (viewerMap.size === 0) store.delete(scope);
  }
}
