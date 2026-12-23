import { describe, expect, it, vi } from 'vitest';
import { OAuthCallbackError } from '@atproto/oauth-client-node';
import { logAuthFailure, sanitizeAuthError } from './auth-errors';

const SECRET_CODE = 'auth-code-SUPERSECRETCODE123';
const SECRET_STATE = 'state-SUPERSECRETSTATE456';
const SECRET_TOKEN = 'access-token-SUPERSECRETTOKEN789';
const SECRET_BEARER = 'bearer-SUPERSECRETBEARER999';

describe('sanitized auth failure logging (#71)', () => {
  it('logs safe callback error fields without codes, state or tokens', () => {
    const params = new URLSearchParams({
      error: 'invalid_grant',
      error_description: `code ${SECRET_CODE} was rejected (state=${SECRET_STATE})`,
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
          message: string;
          cause: { name: string; message: string };
          oauth: { error?: string; error_description?: string };
        };
      };

      expect(logged.stage).toBe('callback');
      expect(logged.error.name).toBe('OAuthCallbackError');
      expect(logged.error.message).toContain('[redacted]');
      expect(logged.error.cause.name).toBe('Error');
      expect(logged.error.cause.message).toContain('[redacted]');
      expect(logged.error.oauth.error).toBe('invalid_grant');
      expect(logged.error.oauth.error_description).toContain('[redacted]');

      for (const secret of [SECRET_CODE, SECRET_STATE, SECRET_TOKEN, SECRET_BEARER]) {
        expect(line).not.toContain(secret);
      }
      // A raw OAuthCallbackError would carry params (code/state) or state.
      expect(line).not.toContain('"code"');
      expect(line).not.toContain('"state"');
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

  it('keeps name, message and cause for a plain authorize failure', () => {
    const cause = new TypeError('failed to resolve handle');
    const error = new Error(`authorize failed for state=${SECRET_STATE}`, { cause });
    const summary = sanitizeAuthError(error);
    expect(summary?.name).toBe('Error');
    expect(summary?.message).toBe('authorize failed for state=[redacted]');
    expect(summary?.cause).toEqual({ name: 'TypeError', message: 'failed to resolve handle' });
    expect(summary?.oauth).toBeUndefined();
  });
});
