import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { makeAuthenticator, makeTokenVerifier, requireRole, type AuthUser } from '../src/lib/auth.js';
import { HttpError } from '../src/lib/errors.js';

const URL_ = 'https://proj.supabase.co';
const ISS = `${URL_}/auth/v1`;
let sign: (claims: Record<string, unknown>, opts?: { iss?: string; aud?: string; exp?: string; key?: CryptoKey }) => Promise<string>;
let verify: (t: string) => Promise<string>;
let otherKey: CryptoKey;

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  otherKey = (await generateKeyPair('ES256')).privateKey;
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256' };
  verify = makeTokenVerifier(URL_, createLocalJWKSet({ keys: [jwk] }));
  sign = (claims, o = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
      .setIssuer(o.iss ?? ISS)
      .setAudience(o.aud ?? 'authenticated')
      .setIssuedAt()
      .setExpirationTime(o.exp ?? '1h')
      .sign(o.key ?? privateKey);
});

const code = async (p: Promise<unknown>) => {
  try { await p; return 'ok'; } catch (e) { return e instanceof HttpError ? `${e.statusCode}:${e.code}` : String(e); }
};

describe('token verifier', () => {
  it('accepts a Supabase-shaped token and returns the user id', async () => {
    expect(await verify(await sign({ sub: 'user-1', role: 'authenticated' }))).toBe('user-1');
  });
  it('rejects the wrong issuer, audience, key, or an expired token', async () => {
    expect(await code(verify(await sign({ sub: 'u' }, { iss: 'https://evil.example/auth/v1' })))).toBe('401:unauthorized');
    expect(await code(verify(await sign({ sub: 'u' }, { aud: 'anon' })))).toBe('401:unauthorized');
    expect(await code(verify(await sign({ sub: 'u' }, { key: otherKey })))).toBe('401:unauthorized');
    expect(await code(verify(await sign({ sub: 'u' }, { exp: '-5m' })))).toBe('401:token_expired');
    expect(await code(verify('not.a.jwt'))).toBe('401:unauthorized');
  });
  it('rejects a token with no subject', async () => {
    expect(await code(verify(await sign({})))).toBe('401:unauthorized');
  });
});

describe('authenticator', () => {
  const asha: AuthUser = { id: 'u-asha', role: 'asha', lang: 'ta', ashaId: 'a1', motherId: null };
  const dir = async (id: string) => (id === 'u-asha' ? asha : null);
  const req = (h?: string) => ({ headers: h ? { authorization: h } : {} }) as never as Parameters<ReturnType<typeof makeAuthenticator>>[0];

  it('needs a bearer token', async () => {
    const auth = makeAuthenticator(async () => 'u-asha', dir);
    expect(await code(auth(req(), {} as never))).toBe('401:unauthorized');
    expect(await code(auth(req('Basic abc'), {} as never))).toBe('401:unauthorized');
  });
  it('attaches the user, or refuses a login with no profile', async () => {
    const r = req('Bearer t');
    await makeAuthenticator(async () => 'u-asha', dir)(r, {} as never);
    expect(r.user).toEqual(asha);
    expect(await code(makeAuthenticator(async () => 'u-x', dir)(req('Bearer t'), {} as never))).toBe('403:no_profile');
  });
  it('says so when login checking is not configured', async () => {
    expect(await code(makeAuthenticator(null, null)(req('Bearer t'), {} as never))).toBe('503:not_configured');
  });
  it('requireRole lets only that role through', async () => {
    expect(await code(requireRole('asha')({ user: asha } as never))).toBe('ok');
    expect(await code(requireRole('asha')({ user: { ...asha, role: 'mother' } } as never))).toBe('403:wrong_role');
  });
});
