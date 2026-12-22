import type { RequestListener, ServerResponse } from 'node:http';
import sirv from 'sirv';
import type { GoogleLogin } from './googleLogin.ts';

const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "font-src 'self' data:",
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
};

const HASHED_ASSET = /^\/assets\//;

function setCaching(response: ServerResponse, path: string): void {
  const isHashed = HASHED_ASSET.test(path);
  response.setHeader('Cache-Control', isHashed ? 'public, max-age=31536000, immutable' : 'no-cache');
}

/** Health check, plus the built web app when there is one. */
export function createHttpHandler(webRoot: string | undefined, googleLogin: GoogleLogin | null): RequestListener {
  const serveWeb = webRoot === undefined ? null : sirv(webRoot, { single: true, etag: true, setHeaders: setCaching });

  return async (request, response) => {
    // Pages and fonts are always sent whole; sirv crashes on some malformed ranges.
    delete request.headers.range;
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value);
    const notFound = () => {
      response.statusCode = 404;
      response.end('Not found');
    };
    try {
      if (request.url === '/healthz') response.end('ok');
      else if (await googleLogin?.handle(request, response)) return;
      else if (serveWeb) serveWeb(request, response, notFound);
      else notFound();
    } catch (error) {
      console.error(`Failed to serve ${request.url}`, error);
      if (!response.headersSent) response.statusCode = 500;
      response.end('Internal error');
    }
  };
}
