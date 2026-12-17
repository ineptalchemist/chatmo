// Session and authorization-state stores. In-memory for the skeleton: state is
// lost on restart. Production should persist them (a database or key-value
// store) so members are not signed out on every deploy.
import type { NodeSavedSession, NodeSavedState } from '@atproto/oauth-client-node';

export interface MemoryStore<T> {
  map: Map<string, T>;
  get(key: string): Promise<T | undefined>;
  set(key: string, value: T): Promise<void>;
  del(key: string): Promise<void>;
  keys(): string[];
}

function createMemoryStore<T>(): MemoryStore<T> {
  const map = new Map<string, T>();
  return {
    map,
    async get(key) { return map.get(key); },
    async set(key, value) { map.set(key, value); },
    async del(key) { map.delete(key); },
    keys() { return [...map.keys()]; },
  };
}

export function createMemoryStateStore(): MemoryStore<NodeSavedState> {
  return createMemoryStore<NodeSavedState>();
}

export function createMemorySessionStore(): MemoryStore<NodeSavedSession> {
  return createMemoryStore<NodeSavedSession>();
}

export const stateStore = createMemoryStateStore();
export const sessionStore = createMemorySessionStore();
