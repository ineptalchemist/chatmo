// Native session layer (D38): one AppSession per signed-in DID wrapping the
// D36 OAuth session into an authenticated @atproto/lex Client, its DID and an
// authenticated PDS fetch; SessionManager ties the lifecycle to restore and
// sign-out and runs clear hooks (credential caches) when a session ends.
// Tests: native/test/data-session.test.ts.
import { Client, type AccountAgent } from '@atproto/lex';
import { DataLayerError } from './errors';

/** Structural slice of @atproto/oauth-client OAuthSession used here. */
export interface SessionLike {
  readonly did?: string;
  readonly sub?: string;
  fetchHandler(path: `/${string}`, init?: RequestInit): Promise<Response>;
}

export function sessionDid(session: SessionLike): string {
  const did = session.did ?? session.sub;
  if (typeof did !== 'string' || did.length === 0) {
    throw new DataLayerError('scope-or-auth', 'session_invalid', 'Session has no DID');
  }
  return did;
}

export interface AppSessionOptions {
  createClient?: (oauthSession: SessionLike) => Client;
}

export class AppSession {
  readonly did: string;
  readonly oauthSession: SessionLike;
  readonly client: Client;

  constructor(oauthSession: SessionLike, options: AppSessionOptions = {}) {
    this.did = sessionDid(oauthSession);
    this.oauthSession = oauthSession;
    const createClient = options.createClient ?? ((source) => new Client(source as never));
    this.client = createClient(oauthSession);
  }

  /** Authenticated agent (the client's agent is an AccountAgent for this DID). */
  get agent(): AccountAgent {
    return this.client.agent as AccountAgent;
  }

  /**
   * Authenticated fetch towards the session's PDS. Only path-style inputs are
   * accepted so credentials never get attached to an arbitrary origin.
   */
  fetch(path: `/${string}`, init?: RequestInit): Promise<Response> {
    if (typeof path !== 'string' || !path.startsWith('/')) {
      return Promise.reject(
        new DataLayerError('unknown', 'invalid_fetch_path', 'Authenticated fetch requires a leading / path'),
      );
    }
    return this.oauthSession.fetchHandler(path, init);
  }
}

export type SessionClearHook = (did: string) => void | Promise<void>;

export interface SessionManagerOptions extends AppSessionOptions {
  createSession?: (oauthSession: SessionLike, options: AppSessionOptions) => AppSession;
}

export interface SessionRestoreSource {
  restoreSession(): Promise<SessionLike | null>;
}

export interface SessionSignOutSource {
  signOut(): Promise<unknown>;
}

export class SessionManager {
  private currentSession: AppSession | null = null;
  private readonly hooks = new Set<SessionClearHook>();
  private readonly options: SessionManagerOptions;

  constructor(options: SessionManagerOptions = {}) {
    this.options = options;
  }

  get current(): AppSession | null {
    return this.currentSession;
  }

  get did(): string | null {
    return this.currentSession?.did ?? null;
  }

  /**
   * Establish the signed-in session. One session object is kept per DID; a
   * different DID ends the previous session (running clear hooks) first.
   */
  async establish(oauthSession: SessionLike): Promise<AppSession> {
    const did = sessionDid(oauthSession);
    if (this.currentSession) {
      if (this.currentSession.did === did) return this.currentSession;
      const previousDid = this.currentSession.did;
      this.currentSession = null;
      await this.runHooks(previousDid);
    }
    const session = this.options.createSession
      ? this.options.createSession(oauthSession, this.options)
      : new AppSession(oauthSession, this.options);
    this.currentSession = session;
    return session;
  }

  requireSession(): AppSession {
    if (!this.currentSession) {
      throw new DataLayerError('scope-or-auth', 'session_missing', 'No signed-in session');
    }
    return this.currentSession;
  }

  /** Register a hook run on sign-out and when a different DID replaces a session. */
  onClear(hook: SessionClearHook): () => void {
    this.hooks.add(hook);
    return () => {
      this.hooks.delete(hook);
    };
  }

  /** End the current session (sign-out) and run every clear hook. */
  async clear(): Promise<void> {
    const did = this.currentSession?.did;
    this.currentSession = null;
    if (did) await this.runHooks(did);
  }

  /** Restore from the OAuth service's session store, if one is stored. */
  async restoreFrom(source: SessionRestoreSource): Promise<AppSession | null> {
    const oauthSession = await source.restoreSession();
    if (!oauthSession) return null;
    return this.establish(oauthSession);
  }

  /** Revoke/wipe at the OAuth service, then clear the local session state. */
  async signOutWith(source: SessionSignOutSource): Promise<void> {
    try {
      await source.signOut();
    } finally {
      await this.clear();
    }
  }

  private async runHooks(did: string): Promise<void> {
    for (const hook of [...this.hooks]) {
      await hook(did);
    }
  }
}
