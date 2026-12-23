import { describe, expect, it, vi } from 'vitest';
import { OAuthCallbackError } from '@atproto/oauth-client-node';
import { logAuthFailure, sanitizeAuthError } from './auth-errors';

const SECRET_CODE = 'auth-code-SUPERSECRETCODE123';
const SECRET_STATE = 'state-SUPERSECRETSTATE456';
const SECRET_TOKEN = 'access-token-SUPERSECRETTOKEN789';
const SECRET_BEARER = 'bearer-SUPERSECRETBEARER999';
const DESCRIPTION_TEXT = 'authorization server explained the rejection in free text';

describe('sanitized auth failure logging (#71, #80)', () => {
  it('logs safe callback error fields without params, free text or descriptions', () => {
    const params = new URLSearchParams({
      error: 'invalid_grant',
      error_description: `${DESCRIPTION_TEXT}: code ${SECRET_CODE} was rejected (state=${SECRET_STATE})`,
      code: SECRET_CODE,
      state: SECRET_STATE,
      access_token: SECRET_TOKEN,
    });
    const cause = new Error(`PDS rejected code=${SECRET_CODE} Bearer ${SECRET_BEARER}`);
    const error = new OAuthCallbackError(
      params,
      `Unknown authorization session "${SECRET_STATE}" for code=${SECRET_CODE}; token=${SECRET_TOKEN}`,
      SECRET_STATE,
      cause,
    );

    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      logAuthFailure('callback', error);
      expect(spy).toHaveBeenCalledTimes(1);
      const line = String(spy.mock.calls[0]?.[0] ?? '');
      const payload = line.slice(line.indexOf('{'));
      const logged = JSON.parse(payload) as {
        stage: string;
        error: {
          name: string;
          cause: { name: string };
          oauth: { error?: string };
        };
      };

      expect(logged).toEqual({
        stage: 'callback',
        error: {
          name: 'OAuthCallbackError',
          cause: { name: 'Error' },
          oauth: { error: 'invalid_grant' },
        },
      });

      for (const secret of [SECRET_CODE, SECRET_STATE, SECRET_TOKEN, SECRET_BEARER]) {
        expect(line).not.toContain(secret);
      }
      // Raw OAuth text, messages and descriptions never reach the log line.
      expect(line).not.toContain(DESCRIPTION_TEXT);
      expect(line).not.toContain('Unknown authorization session');
      expect(line).not.toContain('PDS rejected');
      expect(line).not.toContain('error_description');
      expect(line).not.toContain('message');
      // A raw OAuthCallbackError would carry params (code/state) or state.
      expect(line).not.toContain('"code"');
      expect(line).not.toContain('"state"');
    } finally {
      spy.mockRestore();
    }
  });

  it('redacts a non-allowlisted OAuth error code', () => {
    const params = new URLSearchParams({
      error: `free text ${SECRET_TOKEN} not a code`,
      error_description: DESCRIPTION_TEXT,
    });
    const error = new OAuthCallbackError(params, 'callback failed', SECRET_STATE);

    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      logAuthFailure('callback', error);
      const line = String(spy.mock.calls[0]?.[0] ?? '');
      expect(line).not.toContain(SECRET_TOKEN);
      expect(line).not.toContain(DESCRIPTION_TEXT);
      expect(line).not.toContain('free text');
      const logged = JSON.parse(line.slice(line.indexOf('{')));
      expect(logged.error.oauth.error).toBe('[redacted]');
    } finally {
      spy.mockRestore();
    }
  });

  it('logs the stage for a missing/mismatched browser binding', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      logAuthFailure('callback-bind-missing-or-mismatch');
      expect(spy).toHaveBeenCalledTimes(1);
      const line = String(spy.mock.calls[0]?.[0] ?? '');
      expect(line).toContain('callback-bind-missing-or-mismatch');
      expect(JSON.parse(line.slice(line.indexOf('{')))).toEqual({
        stage: 'callback-bind-missing-or-mismatch',
        error: null,
      });
    } finally {
      spy.mockRestore();
    }
  });

  it('logs safe names only for a plain authorize failure', () => {
    const cause = new TypeError(`failed to resolve handle ${SECRET_STATE}`);
    const error = new Error(`authorize failed for state=${SECRET_STATE}`, { cause });
    const summary = sanitizeAuthError(error);
    expect(summary).toEqual({
      name: 'Error',
      cause: { name: 'TypeError' },
    });

    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      logAuthFailure('login-authorize', error);
      const line = String(spy.mock.calls[0]?.[0] ?? '');
      expect(line).not.toContain(SECRET_STATE);
      expect(line).not.toContain('authorize failed');
      expect(line).not.toContain('failed to resolve handle');
      expect(JSON.parse(line.slice(line.indexOf('{')))).toEqual({
        stage: 'login-authorize',
        error: { name: 'Error', cause: { name: 'TypeError' } },
      });
    } finally {
      spy.mockRestore();
    }
  });
});
