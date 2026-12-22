import type { IncomingHttpHeaders } from 'node:http';

/** The address seen by the outermost proxy we trust; entries before it could be forged. */
export function clientAddress(headers: IncomingHttpHeaders, direct: string | undefined, trustedProxies: number): string {
  const forwarded = String(headers['x-forwarded-for'] ?? '').split(',').map((part) => part.trim());
  return (trustedProxies > 0 && forwarded.at(-trustedProxies)) || direct || 'unknown';
}
