// Client IP for per-IP rate buckets: prefer Cloudflare's CF-Connecting-IP when
// it is a literal IP, else the adapter's socket address. Production runs behind
// a Cloudflare named tunnel that overwrites this header; a deployment without a
// trusted proxy must strip client-supplied CF-Connecting-IP before the app.
import { isIP } from 'node:net';

export function clientIp(
  headers: Headers,
  clientAddress?: string | null,
): string | null {
  const cfIp = headers.get('cf-connecting-ip');
  if (cfIp && isIP(cfIp)) return cfIp;
  return typeof clientAddress === 'string' && clientAddress.length > 0
    ? clientAddress
    : null;
}
