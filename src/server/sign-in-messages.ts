// Server-owned sign-in markers -> fixed messages (docs/design/landing.md section 8).
// Query values are never rendered: only these known codes map to fixed copy.
export const SIGN_IN_ERROR_MESSAGES = {
  handle: 'enter your handle to continue.',
  'handle-not-found': "couldn't find that handle — check the spelling.",
  signin: "we couldn't finish signing you in. try again.",
} as const;

export type SignInErrorCode = keyof typeof SIGN_IN_ERROR_MESSAGES;

export const SIGN_IN_PATHS = {
  error: (code: SignInErrorCode) => `/?error=${encodeURIComponent(code)}`,
  signedOut: '/?signedout=1',
} as const;

export function signInErrorMessage(code: string | null | undefined): string | null {
  if (!code || !Object.hasOwn(SIGN_IN_ERROR_MESSAGES, code)) return null;
  return SIGN_IN_ERROR_MESSAGES[code as SignInErrorCode];
}

export function isSignedOutMarker(value: string | null | undefined): boolean {
  return value === '1';
}
