// Lazy production singletons for the thin invite rendezvous (#98).
import { RendezvousStore, getRendezvousDatabase } from './rendezvous';
import { ServiceAuthVerifier } from './service-auth';
import type { RendezvousVerifierLike } from './rendezvous-xrpc';

const PRUNE_INTERVAL_MS = 10 * 60 * 1000;

let store: RendezvousStore | undefined;
let verifier: RendezvousVerifierLike | undefined;
let pruneTimer: NodeJS.Timeout | undefined;

function ensurePruner(active: RendezvousStore): void {
  if (pruneTimer) return;
  pruneTimer = setInterval(() => {
    try {
      active.prune();
    } catch {
      // A failed prune is retried on the next tick; invite operations prune
      // their own expired rows as well.
    }
  }, PRUNE_INTERVAL_MS);
  pruneTimer.unref?.();
}

export function getRendezvousStore(): RendezvousStore {
  if (!store) {
    const active = new RendezvousStore({ db: getRendezvousDatabase() });
    active.prune();
    store = active;
    ensurePruner(active);
  }
  return store;
}

export function getServiceAuthVerifier(): RendezvousVerifierLike {
  verifier ??= new ServiceAuthVerifier();
  return verifier;
}
