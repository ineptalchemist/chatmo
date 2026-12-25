// Hand-off helper for the advertised https native redirect
// (https://chatmo.space/native/callback -> space.chatmo:/callback). Reads only
// the OAuth response parameters code/state/iss and percent-encodes them; other
// query parameters are ignored. Never logs the values.
export const NATIVE_CALLBACK_PARAMS = ['code', 'state', 'iss'] as const;

export function nativeCallbackHandoff(searchParams: URLSearchParams): string | null {
  const forwarded: string[] = [];
  for (const key of NATIVE_CALLBACK_PARAMS) {
    const value = searchParams.get(key);
    if (value === null || value.length === 0) continue;
    forwarded.push(`${key}=${encodeURIComponent(value)}`);
  }
  if (forwarded.length === 0) return null;
  return `space.chatmo:/callback?${forwarded.join('&')}`;
}
