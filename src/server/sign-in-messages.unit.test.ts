import { describe, expect, it } from 'vitest';
import {
  SIGN_IN_ERROR_MESSAGES,
  SIGN_IN_PATHS,
  isSignedOutMarker,
  signInErrorMessage,
} from './sign-in-messages';

describe('sign-in marker messages', () => {
  it('maps every known error code to its fixed friendly message', () => {
    expect(signInErrorMessage('handle')).toBe('enter your handle to continue.');
    expect(signInErrorMessage('handle-not-found')).toBe(
      "couldn't find that handle — check the spelling.",
    );
    expect(signInErrorMessage('signin')).toBe(
      "we couldn't finish signing you in. try again.",
    );
    expect(Object.keys(SIGN_IN_ERROR_MESSAGES)).toHaveLength(3);
  });

  it('never reflects arbitrary query text or prototype keys', () => {
    for (const value of [
      null,
      undefined,
      '',
      '<script>alert(1)</script>',
      'private',
      'confidential',
      'handle or anything',
      '__proto__',
      'constructor',
      'toString',
      'hasOwnProperty',
    ]) {
      expect(signInErrorMessage(value), String(value)).toBeNull();
    }
  });

  it('only treats signedout=1 as the signed-out marker', () => {
    expect(isSignedOutMarker('1')).toBe(true);
    expect(isSignedOutMarker('0')).toBe(false);
    expect(isSignedOutMarker('true')).toBe(false);
    expect(isSignedOutMarker('1<script>')).toBe(false);
    expect(isSignedOutMarker(null)).toBe(false);
  });

  it('builds the fixed marker paths used by login, callback and logout', () => {
    expect(SIGN_IN_PATHS.error('handle')).toBe('/?error=handle');
    expect(SIGN_IN_PATHS.error('handle-not-found')).toBe('/?error=handle-not-found');
    expect(SIGN_IN_PATHS.error('signin')).toBe('/?error=signin');
    expect(SIGN_IN_PATHS.signedOut).toBe('/?signedout=1');
  });
});
