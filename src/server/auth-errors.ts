// Sanitized server logging for OAuth failures (#71). Auth errors can carry
// authorization codes, state values or tokens in `params`, messages or causes;
// only explicit, redacted fields are logged. Never pass these errors to
// logServerError(), which logs the whole error object.
import { OAuthCallbackError } from '@atproto/oauth-client-node';

const REDACTED = '[redacted]';
const MAX_TEXT_LENGTH = 500;

// Query/form parameters whose values must never appear in logs.
const SENSITIVE_KEYS = [
  'code',
  'state',
  'access_token',
  'refresh_token',
  'id_token',
  'token',
  'code_verifier',
  'response',
  'request_uri',
  'oauth_bind',
  'sid',
] as const;

export interface AuthErrorCause {
  name: string;
  message: string;
}

export interface AuthErrorOAuthDetails {
  error?: string;
  error_description?: string;
}

export interface AuthErrorSummary {
  name: string;
  message: string;
  cause?: AuthErrorCause;
  oauth?: AuthErrorOAuthDetails;
}

function callbackParams(error: unknown): URLSearchParams | undefined {
  if (error instanceof OAuthCallbackError) return error.params;
  if (error && typeof error === 'object') {
    const params = (error as { params?: unknown }).params;
    if (params instanceof URLSearchParams) return params;
  }
  return undefined;
}

function collectSecrets(error: unknown, secrets: Set<string>, depth = 0): void {
  if (!error || typeof error !== 'object' || depth > 4) return;
  const params = callbackParams(error);
  if (params) {
    for (const key of SENSITIVE_KEYS) {
      const value = params.get(key);
      if (value) secrets.add(value);
    }
  }
  const state = (error as { state?: unknown }).state;
  if (typeof state === 'string' && state) secrets.add(state);
  collectSecrets((error as { cause?: unknown }).cause, secrets, depth + 1);
}

function sanitizeText(value: string, secrets: string[]): string {
  let text = value;
  for (const secret of secrets) {
    if (!secret) continue;
    text = text.split(secret).join(REDACTED);
  }
  text = text.replace(
    /\b(code|state|access_token|refresh_token|id_token|token|code_verifier|response|request_uri|oauth_bind|sid)(\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s&,;)}]+)/gi,
    (_match, key: string, separator: string) => `${key}${separator}${REDACTED}`,
  );
  text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`);
  text = text.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, REDACTED);
  return text.length > MAX_TEXT_LENGTH ? `${text.slice(0, MAX_TEXT_LENGTH)}…` : text;
}

function errorName(error: unknown, secrets: string[]): string {
  if (error && typeof error === 'object') {
    const candidate = error as { name?: unknown; constructor?: { name?: unknown } };
    const ownName = typeof candidate.name === 'string' && candidate.name ? candidate.name : undefined;
    const ctorName =
      typeof candidate.constructor?.name === 'string' && candidate.constructor.name
        ? candidate.constructor.name
        : undefined;
    const name =
      ownName && ownName !== 'Error'
        ? ownName
        : ctorName && ctorName !== 'Object'
          ? ctorName
          : (ownName ?? ctorName ?? 'Error');
    return sanitizeText(name, secrets);
  }
  return typeof error;
}

function errorMessage(error: unknown, secrets: string[]): string {
  if (error && typeof error === 'object') {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return sanitizeText(message, secrets);
  }
  return '';
}

// Extract only the safe diagnostic fields from an error. Any value found in a
// sensitive OAuth parameter (or token-like pattern) is redacted from every
// field, including the message, description and cause.
export function sanitizeAuthError(error: unknown): AuthErrorSummary | null {
  if (error === undefined || error === null) return null;
  const secrets = new Set<string>();
  collectSecrets(error, secrets);
  const ordered = [...secrets].sort((a, b) => b.length - a.length);

  const summary: AuthErrorSummary = {
    name: errorName(error, ordered),
    message: errorMessage(error, ordered),
  };

  const cause = error && typeof error === 'object' ? (error as { cause?: unknown }).cause : undefined;
  if (cause !== undefined && cause !== null) {
    summary.cause = {
      name: errorName(cause, ordered),
      message: errorMessage(cause, ordered),
    };
  }

  const params = callbackParams(error);
  if (params) {
    const oauth: AuthErrorOAuthDetails = {};
    const oauthError = params.get('error');
    const oauthDescription = params.get('error_description');
    if (oauthError !== null) oauth.error = sanitizeText(oauthError, ordered);
    if (oauthDescription !== null) oauth.error_description = sanitizeText(oauthDescription, ordered);
    summary.oauth = oauth;
  }

  return summary;
}

// Emit one safe server log line naming the auth stage and upstream error.
export function logAuthFailure(stage: string, error?: unknown): void {
  const summary = sanitizeAuthError(error);
  console.error(`chatmo: auth failure: ${JSON.stringify({ stage, error: summary })}`);
}
