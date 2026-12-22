import type { IncomingHttpHeaders } from 'node:http';

let hasReported = false;

/** The address seen by the outermost proxy we trust; entries before it could be forged. */
export function clientAddress(headers: IncomingHttpHeaders, direct: string | undefined, trustedProxies: number): string {
  const forwarded = String(headers['x-forwarded-for'] ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  if (!hasReported && forwarded.length > 0) {
    hasReported = true;
    // Helps to check TRUSTED_PROXIES after a deployment without logging anyone's address.
    console.log(`X-Forwarded-For has ${forwarded.length} entries; TRUSTED_PROXIES is ${trustedProxies}`);
  }
  return (trustedProxies > 0 && forwarded.at(-trustedProxies)) || direct || 'unknown';
}
