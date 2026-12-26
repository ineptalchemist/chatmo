// Native rendezvous invite XRPC client (D38, D34). Calls the eight
// `space.chatmo.invite*` endpoints on the thin chatmo service with a
// per-NSID service-auth JWT minted by the member's PDS
// (`com.atproto.server.getServiceAuth`, aud = did:web:chatmo.space#chatmo,
// lxm = endpoint NSID). Tokens are cached for ~50 s per endpoint, sent as
// `Authorization: Bearer`, and never logged. Fetch, session and clock are
// injectable; tests never touch the network.
// Tests: native/test/data-invites.test.ts.
import type { FetchLike } from '../handle-resolver';
import { fetchWithTimeout } from './errors';

export const CHATMO_SERVICE_AUDIENCE = 'did:web:chatmo.space#chatmo';
export const DEFAULT_INVITE_SERVICE_ORIGIN = 'https://chatmo.space';
export const DEFAULT_INVITE_TIMEOUT_MS = 15_000;
export const DEFAULT_SERVICE_AUTH_TTL_MS = 50_000;
export const MAX_SERVICE_AUTH_CACHE_ENTRIES = 32;
export const MAX_INVITE_RESPONSE_CHARS = 64 * 1024;

export const INVITE_NSIDS = {
  create: 'space.chatmo.inviteCreate',
  list: 'space.chatmo.inviteList',
  claim: 'space.chatmo.inviteClaim',
  confirm: 'space.chatmo.inviteConfirm',
  abort: 'space.chatmo.inviteAbort',
  decline: 'space.chatmo.inviteDecline',
  cancel: 'space.chatmo.inviteCancel',
  ack: 'space.chatmo.inviteAck',
} as const;

export type InviteNsid = (typeof INVITE_NSIDS)[keyof typeof INVITE_NSIDS];
export type InviteAction = keyof typeof INVITE_NSIDS;

export type InviteStatus = 'pending' | 'accepting' | 'accepted' | 'declined';
export type InviteDirection = 'incoming' | 'outgoing' | 'all';

export interface InviteView {
  id: string;
  inviterDid: string;
  inviteeDid: string | null;
  status: InviteStatus;
  createdAt: string;
  expiresAt: string;
  respondedAt?: string;
  claimExpiresAt?: string;
  requiresSecret: boolean;
}

export interface InviteCreateInput {
  /** Omit or null for an open-link invite (native v1 only creates targeted). */
  inviteeDid?: string | null;
}

export interface InviteCreateResult {
  invite: InviteView;
  secret: string | null;
  reused: boolean;
}

export interface InviteListParams {
  direction?: InviteDirection;
  limit?: number;
  cursor?: string;
}

export interface InviteListPage {
  invites: InviteView[];
  nextCursor?: string;
}

export interface InviteRefInput {
  id: string;
  secret?: string;
}

export interface InviteIdInput {
  id: string;
}

export interface InviteResponse {
  invite: InviteView;
}

export interface InviteCancelResult {
  id: string;
  status: 'cancelled';
}

export interface InviteAckResult {
  id: string;
  acknowledged: true;
}

export type ServerInviteErrorCode =
  | 'InvalidRequest'
  | 'NotFound'
  | 'Conflict'
  | 'RateLimited'
  | 'Unauthorized'
  | 'ServiceUnavailable'
  | 'PayloadTooLarge'
  | 'MethodNotAllowed'
  | 'MethodNotFound'
  | 'InternalError';

export type ClientInviteErrorCode =
  | 'ServiceAuthError'
  | 'NetworkError'
  | 'RequestTimeout'
  | 'InvalidResponse';

export type InviteRpcErrorCode = ServerInviteErrorCode | ClientInviteErrorCode;

const SERVER_ERROR_CODES = new Set<string>([
  'InvalidRequest',
  'NotFound',
  'Conflict',
  'RateLimited',
  'Unauthorized',
  'ServiceUnavailable',
  'PayloadTooLarge',
  'MethodNotAllowed',
  'MethodNotFound',
  'InternalError',
]);

export class InviteRpcError extends Error {
  readonly code: InviteRpcErrorCode;
  readonly status?: number;
  readonly nsid?: InviteNsid;

  constructor(
    code: InviteRpcErrorCode,
    message: string,
    options: { status?: number; nsid?: InviteNsid; cause?: unknown } = {},
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'InviteRpcError';
    this.code = code;
    if (options.status !== undefined) this.status = options.status;
    if (options.nsid !== undefined) this.nsid = options.nsid;
  }
}

/** The eight rendezvous operations FriendsService depends on. */
export interface InviteRendezvousClient {
  createInvite(input?: InviteCreateInput, options?: InviteCallOptions): Promise<InviteCreateResult>;
  listInvites(params?: InviteListParams, options?: InviteCallOptions): Promise<InviteListPage>;
  claimInvite(input: InviteRefInput, options?: InviteCallOptions): Promise<InviteResponse>;
  confirmInvite(input: InviteIdInput, options?: InviteCallOptions): Promise<InviteResponse>;
  abortInvite(input: InviteRefInput, options?: InviteCallOptions): Promise<InviteResponse>;
  declineInvite(input: InviteRefInput, options?: InviteCallOptions): Promise<InviteResponse>;
  cancelInvite(input: InviteIdInput, options?: InviteCallOptions): Promise<InviteCancelResult>;
  ackInvite(input: InviteIdInput, options?: InviteCallOptions): Promise<InviteAckResult>;
}

export interface InviteCallOptions {
  signal?: AbortSignal;
}

export interface InviteClientSession {
  fetchHandler(path: `/${string}`, init?: RequestInit): Promise<Response>;
}

export interface InviteClientOptions {
  session: InviteClientSession;
  fetch?: FetchLike;
  baseUrl?: string;
  now?: () => number;
  timeoutMs?: number;
  serviceAuthTtlMs?: number;
  maxTokenCacheEntries?: number;
}

interface TokenCacheEntry {
  token: string;
  expiresAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function parseInviteView(value: unknown): InviteView | null {
  if (!isRecord(value)) return null;
  if (!isNonEmptyString(value.id) || value.id.length > 512) return null;
  if (!isNonEmptyString(value.inviterDid) || !isNonEmptyString(value.expiresAt)) return null;
  if (value.inviteeDid !== null && !isNonEmptyString(value.inviteeDid)) return null;
  if (
    value.status !== 'pending' &&
    value.status !== 'accepting' &&
    value.status !== 'accepted' &&
    value.status !== 'declined'
  ) {
    return null;
  }
  if (!isNonEmptyString(value.createdAt)) return null;
  if (typeof value.requiresSecret !== 'boolean') return null;
  if (value.respondedAt !== undefined && !isNonEmptyString(value.respondedAt)) return null;
  if (value.claimExpiresAt !== undefined && !isNonEmptyString(value.claimExpiresAt)) return null;
  const view: InviteView = {
    id: value.id,
    inviterDid: value.inviterDid,
    inviteeDid: value.inviteeDid as string | null,
    status: value.status,
    createdAt: value.createdAt,
    expiresAt: value.expiresAt,
    requiresSecret: value.requiresSecret,
  };
  if (value.respondedAt !== undefined) view.respondedAt = value.respondedAt;
  if (value.claimExpiresAt !== undefined) view.claimExpiresAt = value.claimExpiresAt;
  return view;
}

function invalidResponse(nsid: InviteNsid): InviteRpcError {
  return new InviteRpcError('InvalidResponse', 'invite response was invalid', { nsid });
}

function parseCreateResult(nsid: InviteNsid, body: unknown): InviteCreateResult {
  if (!isRecord(body)) throw invalidResponse(nsid);
  const invite = parseInviteView(body.invite);
  if (!invite) throw invalidResponse(nsid);
  if (body.secret !== null && typeof body.secret !== 'string') throw invalidResponse(nsid);
  if (typeof body.reused !== 'boolean') throw invalidResponse(nsid);
  return { invite, secret: body.secret as string | null, reused: body.reused };
}

function parseListPage(nsid: InviteNsid, body: unknown): InviteListPage {
  if (!isRecord(body) || !Array.isArray(body.invites)) throw invalidResponse(nsid);
  const invites: InviteView[] = [];
  for (const raw of body.invites) {
    const invite = parseInviteView(raw);
    if (!invite) throw invalidResponse(nsid);
    invites.push(invite);
  }
  if (body.nextCursor !== undefined && !isNonEmptyString(body.nextCursor)) {
    throw invalidResponse(nsid);
  }
  return {
    invites,
    ...(body.nextCursor !== undefined ? { nextCursor: body.nextCursor as string } : {}),
  };
}

function parseInviteResponse(nsid: InviteNsid, body: unknown): InviteResponse {
  if (!isRecord(body)) throw invalidResponse(nsid);
  const invite = parseInviteView(body.invite);
  if (!invite) throw invalidResponse(nsid);
  return { invite };
}

function parseCancelResult(nsid: InviteNsid, body: unknown): InviteCancelResult {
  if (!isRecord(body) || !isNonEmptyString(body.id) || body.status !== 'cancelled') {
    throw invalidResponse(nsid);
  }
  return { id: body.id, status: 'cancelled' };
}

function parseAckResult(nsid: InviteNsid, body: unknown): InviteAckResult {
  if (!isRecord(body) || !isNonEmptyString(body.id) || body.acknowledged !== true) {
    throw invalidResponse(nsid);
  }
  return { id: body.id, acknowledged: true };
}

function fallbackCodeForStatus(status: number): ServerInviteErrorCode {
  if (status === 400) return 'InvalidRequest';
  if (status === 401 || status === 403) return 'Unauthorized';
  if (status === 404) return 'NotFound';
  if (status === 405) return 'MethodNotAllowed';
  if (status === 409) return 'Conflict';
  if (status === 413) return 'PayloadTooLarge';
  if (status === 429) return 'RateLimited';
  if (status === 503) return 'ServiceUnavailable';
  return 'InternalError';
}

function mapHttpError(nsid: InviteNsid, status: number, body: unknown): InviteRpcError {
  let code: ServerInviteErrorCode | null = null;
  if (isRecord(body) && typeof body.error === 'string' && SERVER_ERROR_CODES.has(body.error)) {
    code = body.error as ServerInviteErrorCode;
  }
  const resolved = code ?? fallbackCodeForStatus(status);
  return new InviteRpcError(resolved, `invite request failed (${resolved})`, { status, nsid });
}

function requireId(id: unknown, nsid: InviteNsid): string {
  if (!isNonEmptyString(id) || id.length > 512) {
    throw new InviteRpcError('InvalidRequest', 'invalid invite request', { nsid });
  }
  return id;
}

function optionalSecret(secret: unknown, nsid: InviteNsid): string | undefined {
  if (secret === undefined) return undefined;
  if (typeof secret !== 'string') {
    throw new InviteRpcError('InvalidRequest', 'invalid invite request', { nsid });
  }
  return secret;
}

function cancelBody(response: Response): void {
  try {
    void response.body?.cancel().catch(() => undefined);
  } catch {
    // ignore
  }
}

export class InviteClient implements InviteRendezvousClient {
  private readonly session: InviteClientSession;
  private readonly fetchFn: FetchLike;
  private readonly baseUrl: string;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly serviceAuthTtlMs: number;
  private readonly maxTokenCacheEntries: number;
  private readonly tokens = new Map<InviteNsid, TokenCacheEntry>();
  private readonly tokenRequests = new Map<InviteNsid, Promise<string>>();

  constructor(options: InviteClientOptions) {
    if (
      !options ||
      typeof options.session !== 'object' ||
      options.session === null ||
      typeof options.session.fetchHandler !== 'function'
    ) {
      throw new TypeError('An authenticated session is required');
    }
    const fetchFn = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (typeof fetchFn !== 'function') {
      throw new TypeError('A fetch implementation is required');
    }
    this.session = options.session;
    this.fetchFn = (input, init) => fetchFn(input, init);
    this.baseUrl = (options.baseUrl ?? DEFAULT_INVITE_SERVICE_ORIGIN).replace(/\/+$/, '');
    this.now = options.now ?? (() => Date.now());
    this.timeoutMs = options.timeoutMs ?? DEFAULT_INVITE_TIMEOUT_MS;
    this.serviceAuthTtlMs = options.serviceAuthTtlMs ?? DEFAULT_SERVICE_AUTH_TTL_MS;
    this.maxTokenCacheEntries =
      options.maxTokenCacheEntries ?? MAX_SERVICE_AUTH_CACHE_ENTRIES;
  }

  /** Drop every cached service-auth token (sign-out / auth failure). */
  clearServiceAuthCache(): void {
    this.tokens.clear();
    this.tokenRequests.clear();
  }

  private async mintServiceAuthToken(nsid: InviteNsid): Promise<string> {
    const params = new URLSearchParams();
    params.set('aud', CHATMO_SERVICE_AUDIENCE);
    params.set('lxm', nsid);
    const path = `/xrpc/com.atproto.server.getServiceAuth?${params.toString()}` as `/${string}`;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, Math.max(1, this.timeoutMs));
    let response: Response;
    try {
      response = await this.session.fetchHandler(path, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
    } catch (error) {
      if (timedOut) {
        throw new InviteRpcError('RequestTimeout', 'service auth request timed out', {
          nsid,
          cause: error,
        });
      }
      throw new InviteRpcError('ServiceAuthError', 'service auth request failed', {
        nsid,
        cause: error,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      cancelBody(response);
      throw new InviteRpcError('ServiceAuthError', 'service auth request failed', {
        ...(Number.isFinite(response.status) ? { status: response.status } : {}),
        nsid,
      });
    }
    let body: unknown;
    try {
      const text = await response.text();
      if (text.length === 0 || text.length > MAX_INVITE_RESPONSE_CHARS) {
        throw new Error('invalid service auth response');
      }
      body = JSON.parse(text);
    } catch (error) {
      throw new InviteRpcError('ServiceAuthError', 'service auth response was invalid', {
        nsid,
        cause: error,
      });
    }
    if (!isRecord(body) || !isNonEmptyString(body.token) || body.token.length > 8192) {
      throw new InviteRpcError('ServiceAuthError', 'service auth response was invalid', { nsid });
    }
    const token = body.token;
    this.storeToken(nsid, token);
    return token;
  }

  private storeToken(nsid: InviteNsid, token: string): void {
    const current = this.now();
    for (const [key, entry] of this.tokens) {
      if (entry.expiresAt <= current) this.tokens.delete(key);
    }
    this.tokens.delete(nsid);
    this.tokens.set(nsid, { token, expiresAt: current + this.serviceAuthTtlMs });
    while (this.tokens.size > Math.max(1, this.maxTokenCacheEntries)) {
      const oldest = this.tokens.keys().next().value;
      if (oldest === undefined) break;
      this.tokens.delete(oldest);
    }
  }

  private async serviceAuthToken(nsid: InviteNsid, forceRefresh = false): Promise<string> {
    if (!forceRefresh) {
      const cached = this.tokens.get(nsid);
      if (cached && cached.expiresAt > this.now()) return cached.token;
      if (cached) this.tokens.delete(nsid);
    }
    const pending = this.tokenRequests.get(nsid);
    if (pending && !forceRefresh) return pending;
    const request = this.mintServiceAuthToken(nsid).finally(() => {
      if (this.tokenRequests.get(nsid) === request) this.tokenRequests.delete(nsid);
    });
    this.tokenRequests.set(nsid, request);
    return request;
  }

  private endpointUrl(nsid: InviteNsid, query?: URLSearchParams): string {
    const url = new URL(`/xrpc/${nsid}`, this.baseUrl);
    if (query) {
      for (const [key, value] of query) url.searchParams.append(key, value);
    }
    return url.toString();
  }

  private async send(
    nsid: InviteNsid,
    method: 'GET' | 'POST',
    input: { query?: URLSearchParams; body?: Record<string, unknown> },
    options: InviteCallOptions,
  ): Promise<unknown> {
    const url = this.endpointUrl(nsid, input.query);
    const attempt = async (token: string): Promise<Response> => {
      const headers: Record<string, string> = {
        accept: 'application/json',
        authorization: `Bearer ${token}`,
      };
      const init: RequestInit = { method, headers };
      if (input.body !== undefined) {
        headers['content-type'] = 'application/json';
        init.body = JSON.stringify(input.body);
      }
      if (options.signal) init.signal = options.signal;
      try {
        return await fetchWithTimeout(this.fetchFn, url, init, {
          timeoutMs: this.timeoutMs,
          ...(options.signal ? { signal: options.signal } : {}),
        });
      } catch (error) {
        if (error instanceof Error && error.name === 'RequestTimeoutError') {
          throw new InviteRpcError('RequestTimeout', 'invite request timed out', {
            nsid,
            cause: error,
          });
        }
        if (error instanceof Error && error.name === 'DataLayerError') {
          const code = (error as { code?: unknown }).code;
          if (code === 'RequestTimeout') {
            throw new InviteRpcError('RequestTimeout', 'invite request timed out', {
              nsid,
              cause: error,
            });
          }
        }
        throw new InviteRpcError('NetworkError', 'invite request failed', { nsid, cause: error });
      }
    };

    let token = await this.serviceAuthToken(nsid);
    let response = await attempt(token);
    if (response.status === 401) {
      cancelBody(response);
      this.tokens.delete(nsid);
      token = await this.serviceAuthToken(nsid, true);
      response = await attempt(token);
    }
    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      cancelBody(response);
      throw new InviteRpcError('NetworkError', 'invite response failed', { nsid, cause: error });
    }
    if (text.length > MAX_INVITE_RESPONSE_CHARS) {
      throw invalidResponse(nsid);
    }
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }
    if (!response.ok) {
      throw mapHttpError(nsid, response.status, parsed);
    }
    if (!isRecord(parsed)) throw invalidResponse(nsid);
    return parsed;
  }

  async createInvite(
    input: InviteCreateInput = {},
    options: InviteCallOptions = {},
  ): Promise<InviteCreateResult> {
    const nsid = INVITE_NSIDS.create;
    const body: Record<string, unknown> = {};
    if (input.inviteeDid !== undefined && input.inviteeDid !== null) {
      if (!isNonEmptyString(input.inviteeDid) || input.inviteeDid.length > 2048) {
        throw new InviteRpcError('InvalidRequest', 'invalid invite request', { nsid });
      }
      body.inviteeDid = input.inviteeDid;
    }
    const parsed = await this.send(nsid, 'POST', { body }, options);
    return parseCreateResult(nsid, parsed);
  }

  async listInvites(
    params: InviteListParams = {},
    options: InviteCallOptions = {},
  ): Promise<InviteListPage> {
    const nsid = INVITE_NSIDS.list;
    const query = new URLSearchParams();
    if (params.direction !== undefined) {
      if (
        params.direction !== 'incoming' &&
        params.direction !== 'outgoing' &&
        params.direction !== 'all'
      ) {
        throw new InviteRpcError('InvalidRequest', 'invalid invite request', { nsid });
      }
      query.set('direction', params.direction);
    }
    if (params.limit !== undefined) {
      if (
        !Number.isInteger(params.limit) ||
        params.limit < 1 ||
        params.limit > 100
      ) {
        throw new InviteRpcError('InvalidRequest', 'invalid invite request', { nsid });
      }
      query.set('limit', String(params.limit));
    }
    if (params.cursor !== undefined) {
      if (!isNonEmptyString(params.cursor) || params.cursor.length > 512) {
        throw new InviteRpcError('InvalidRequest', 'invalid invite request', { nsid });
      }
      query.set('cursor', params.cursor);
    }
    const parsed = await this.send(nsid, 'GET', { query }, options);
    return parseListPage(nsid, parsed);
  }

  async claimInvite(
    input: InviteRefInput,
    options: InviteCallOptions = {},
  ): Promise<InviteResponse> {
    const nsid = INVITE_NSIDS.claim;
    const id = requireId(input?.id, nsid);
    const secret = optionalSecret(input?.secret, nsid);
    const body: Record<string, unknown> = { id };
    if (secret !== undefined) body.secret = secret;
    const parsed = await this.send(nsid, 'POST', { body }, options);
    return parseInviteResponse(nsid, parsed);
  }

  async confirmInvite(
    input: InviteIdInput,
    options: InviteCallOptions = {},
  ): Promise<InviteResponse> {
    const nsid = INVITE_NSIDS.confirm;
    const id = requireId(input?.id, nsid);
    const parsed = await this.send(nsid, 'POST', { body: { id } }, options);
    return parseInviteResponse(nsid, parsed);
  }

  async abortInvite(
    input: InviteRefInput,
    options: InviteCallOptions = {},
  ): Promise<InviteResponse> {
    const nsid = INVITE_NSIDS.abort;
    const id = requireId(input?.id, nsid);
    const secret = optionalSecret(input?.secret, nsid);
    const body: Record<string, unknown> = { id };
    if (secret !== undefined) body.secret = secret;
    const parsed = await this.send(nsid, 'POST', { body }, options);
    return parseInviteResponse(nsid, parsed);
  }

  async declineInvite(
    input: InviteRefInput,
    options: InviteCallOptions = {},
  ): Promise<InviteResponse> {
    const nsid = INVITE_NSIDS.decline;
    const id = requireId(input?.id, nsid);
    const secret = optionalSecret(input?.secret, nsid);
    const body: Record<string, unknown> = { id };
    if (secret !== undefined) body.secret = secret;
    const parsed = await this.send(nsid, 'POST', { body }, options);
    return parseInviteResponse(nsid, parsed);
  }

  async cancelInvite(
    input: InviteIdInput,
    options: InviteCallOptions = {},
  ): Promise<InviteCancelResult> {
    const nsid = INVITE_NSIDS.cancel;
    const id = requireId(input?.id, nsid);
    const parsed = await this.send(nsid, 'POST', { body: { id } }, options);
    return parseCancelResult(nsid, parsed);
  }

  async ackInvite(
    input: InviteIdInput,
    options: InviteCallOptions = {},
  ): Promise<InviteAckResult> {
    const nsid = INVITE_NSIDS.ack;
    const id = requireId(input?.id, nsid);
    const parsed = await this.send(nsid, 'POST', { body: { id } }, options);
    return parseAckResult(nsid, parsed);
  }
}
