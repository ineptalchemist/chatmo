import { describe, expect, it } from 'vitest';
import { nativeCallbackHandoff } from './native-callback';

describe('https native callback hand-off (#96)', () => {
  it('forwards only code, state and iss to the custom scheme', () => {
    const params = new URLSearchParams({
      code: 'abc.def-123',
      state: 'xyz',
      iss: 'https://bsky.social',
      error: 'ignored',
      extra: 'dropped',
    });
    expect(nativeCallbackHandoff(params)).toBe(
      'space.chatmo:/callback?code=abc.def-123&state=xyz&iss=https%3A%2F%2Fbsky.social',
    );
  });

  it('percent-encodes reserved characters and supports a subset of parameters', () => {
    expect(
      nativeCallbackHandoff(
        new URLSearchParams({
          code: 'a+b/c=d&e',
          state: 's t',
        }),
      ),
    ).toBe('space.chatmo:/callback?code=a%2Bb%2Fc%3Dd%26e&state=s%20t');
    expect(nativeCallbackHandoff(new URLSearchParams({ iss: 'https://pds.example' }))).toBe(
      'space.chatmo:/callback?iss=https%3A%2F%2Fpds.example',
    );
  });

  it('returns null when no sign-in response parameter is present', () => {
    expect(nativeCallbackHandoff(new URLSearchParams())).toBeNull();
    expect(nativeCallbackHandoff(new URLSearchParams({ code: '', state: '', error: 'denied' }))).toBeNull();
    expect(nativeCallbackHandoff(new URLSearchParams({ other: 'value' }))).toBeNull();
  });
});
