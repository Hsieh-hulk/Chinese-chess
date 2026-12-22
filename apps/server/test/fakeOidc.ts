import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

export const CLIENT = { clientId: 'client', clientSecret: 'client-secret' };

/** A minimal OpenID provider on this computer. It signs in whoever `subject` names, without asking. */
export async function startFakeOidc(port = 0) {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const codes = new Map<string, URLSearchParams>();
  const settings = { subject: 'google-user', nonce: undefined as string | undefined };

  const server = createServer(async (request, response) => {
    const issuer = `http://localhost:${(server.address() as AddressInfo).port}`;
    const url = new URL(request.url ?? '/', issuer);
    const json = (body: unknown, status = 200) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (url.pathname === '/.well-known/openid-configuration') {
      return json({
        issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`, response_types_supported: ['code'], subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'], code_challenge_methods_supported: ['S256'],
      });
    }
    if (url.pathname === '/jwks') return json({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k', alg: 'RS256' }] });
    if (url.pathname === '/authorize') {
      const code = randomUUID();
      codes.set(code, url.searchParams);
      const back = new URL(url.searchParams.get('redirect_uri')!);
      back.search = String(new URLSearchParams({ code, state: url.searchParams.get('state')! }));
      return response.writeHead(302, { Location: String(back) }).end();
    }
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const form = new URLSearchParams(Buffer.concat(chunks).toString());
    const asked = codes.get(form.get('code') ?? '');
    codes.delete(form.get('code') ?? '');
    const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
    if (!asked || challenge !== asked.get('code_challenge')) return json({ error: 'invalid_grant' }, 400);
    const idToken = await new SignJWT({ nonce: settings.nonce ?? asked.get('nonce') })
      .setProtectedHeader({ alg: 'RS256', kid: 'k' })
      .setIssuer(issuer).setAudience(CLIENT.clientId).setSubject(settings.subject)
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    return json({ access_token: 'a', token_type: 'Bearer', id_token: idToken });
  });
  await new Promise<void>((resolve) => server.listen(port, resolve));
  return {
    issuer: `http://localhost:${(server.address() as AddressInfo).port}`,
    settings,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
