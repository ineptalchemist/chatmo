// Sanitized server logging for OAuth failures (#71, #80). Auth errors can carry
// authorization codes, state values or tokens in `params`, and arbitrary
// free-text messages or `error_description` values from the authorization
// server. Only safe, allowlisted fields are logged: the stage, error class
// names, and an allowlisted OAuth error code. Never pass these errors to
// logServerError(), which logs the whole error object.
import { OAuthCallbackError } from '@atproto/oauth-client-node';

const REDACTED = '[redacted]';
const SAFE_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_$.-]{0,64}$/;
// OAuth 2.0 error codes are short snake_case tokens (e.g. invalid_grant).
const SAFE_OAUTH_ERROR_PATTERN = /^[a-z_]{1,40}$/;

export interface AuthErrorCause {
  name: string;
}

export interface AuthErrorOAuthDetails {
  error?: string;
}

export interface AuthErrorSummary {
  name: string;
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

function safeName(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return SAFE_NAME_PATTERN.test(value) ? value : 'Error';
}

function errorName(error: unknown): string {
  if (error && typeof error === 'object') {
    const candidate = error as { name?: unknown; constructor?: { name?: unknown } };
    const ownName = safeName(typeof candidate.name === 'string' ? candidate.name : undefined);
    const ctorName = safeName(
      typeof candidate.constructor?.name === 'string' ? candidate.constructor.name : undefined,
    );
    if (ownName && ownName !== 'Error') return ownName;
    if (ctorName && ctorName !== 'Object') return ctorName;
    return ownName ?? ctorName ?? 'Error';
  }
  return typeof error;
}

// Extract only safe diagnostic fields from an error: class names and an
// allowlisted OAuth error code. Messages, causes' messages and
// `error_description` are never included, even redacted, because they are
// free text that may carry tainted values.
export function sanitizeAuthError(error: unknown): AuthErrorSummary | null {
  if (error === undefined || error === null) return null;

  const summary: AuthErrorSummary = {
    name: errorName(error),
  };

  const cause = error && typeof error === 'object' ? (error as { cause?: unknown }).cause : undefined;
  if (cause !== undefined && cause !== null) {
    summary.cause = { name: errorName(cause) };
  }

  const params = callbackParams(error);
  if (params) {
    const oauth: AuthErrorOAuthDetails = {};
    const oauthError = params.get('error');
    if (oauthError !== null) {
      oauth.error = SAFE_OAUTH_ERROR_PATTERN.test(oauthError) ? oauthError : REDACTED;
    }
    summary.oauth = oauth;
  }

  return summary;
}

// Emit one safe server log line naming the auth stage and upstream error.
export function logAuthFailure(stage: string, error?: unknown): void {
  const summary = sanitizeAuthError(error);
  console.error(`chatmo: auth failure: ${JSON.stringify({ stage, error: summary })}`);
}
