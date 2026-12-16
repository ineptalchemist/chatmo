// Session and authorization-state stores. In-memory for the skeleton: state is
// lost on restart. Production should persist them (a database or key-value
// store) so members are not signed out on every deploy.
import type { NodeSavedSession, NodeSavedState } from '@atproto/oauth-client-node';

export const stateStore = {
  map: new Map<string, NodeSavedState>(),
  async get(key: string) { return this.map.get(key); },
  async set(key: string, value: NodeSavedState) { this.map.set(key, value); },
  async del(key: string) { this.map.delete(key); },
};

export const sessionStore = {
  map: new Map<string, NodeSavedSession>(),
  async get(key: string) { return this.map.get(key); },
  async set(key: string, value: NodeSavedSession) { this.map.set(key, value); },
  async del(key: string) { this.map.delete(key); },
};
