import type { SupabaseClient } from '@supabase/supabase-js';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { createRemoteJWKSet, errors as joseErrors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { forbidden, HttpError, notConfigured, unauthorized } from './errors.js';

/** Who is calling, as the database sees them. */
export type AuthUser = {
  id: string;
  role: 'mother' | 'asha';
  lang: string | null;
  /** ashas.id when role is asha */
  ashaId: string | null;
  /** mothers.id when she has a mother record */
  motherId: string | null;
};

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

/**
 * Checks a Supabase access token against the project's published signing keys (JWKS).
 * The API never sees the private key; keys are fetched once and cached.
 */
export function makeTokenVerifier(supabaseUrl: string, getKey?: JWTVerifyGetKey) {
  const issuer = `${supabaseUrl.replace(/\/$/, '')}/auth/v1`;
  const keys = getKey ?? createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), {
    cacheMaxAge: 10 * 60_000,
    cooldownDuration: 30_000,
    timeoutDuration: 5_000,
  });
  return async (token: string): Promise<string> => {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer,
        audience: 'authenticated',
        algorithms: ['ES256', 'RS256', 'EdDSA'],
        clockTolerance: 30,
      });
      if (!payload.sub) throw unauthorized('token has no subject');
      return payload.sub;
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (e instanceof joseErrors.JWTExpired) throw new HttpError(401, 'token_expired', 'login expired');
      if (e instanceof joseErrors.JOSEError) throw unauthorized(`token rejected: ${e.code}`);
      throw e; // network trouble fetching keys: a 500, not the caller's fault
    }
  };
}

export type Directory = (userId: string) => Promise<AuthUser | null>;

/** Looks up role and linked records for a user id. Results are cached for a minute. */
export function makeDirectory(db: SupabaseClient, ttlMs = 60_000): Directory {
  const cache = new Map<string, { at: number; user: AuthUser | null }>();
  return async (userId) => {
    const hit = cache.get(userId);
    if (hit && Date.now() - hit.at < ttlMs) return hit.user;
    const [profile, asha, mother] = await Promise.all([
      db.from('profiles').select('id, role, lang').eq('id', userId).maybeSingle(),
      db.from('ashas').select('id').eq('user_id', userId).eq('active', true).maybeSingle(),
      db.from('mothers').select('id').eq('user_id', userId).maybeSingle(),
    ]);
    for (const r of [profile, asha, mother]) if (r.error) throw new Error(`directory lookup failed: ${r.error.message}`);
    const user: AuthUser | null = profile.data
      ? {
          id: userId,
          role: profile.data.role === 'asha' && asha.data ? 'asha' : 'mother',
          lang: profile.data.lang ?? null,
          ashaId: asha.data?.id ?? null,
          motherId: mother.data?.id ?? null,
        }
      : null;
    cache.set(userId, { at: Date.now(), user });
    if (cache.size > 5000) cache.delete(cache.keys().next().value!);
    return user;
  };
}

export type Authenticator = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

/** Fastify preHandler: requires a valid login and attaches req.user. */
export function makeAuthenticator(verify: ((t: string) => Promise<string>) | null, directory: Directory | null): Authenticator {
  return async (req) => {
    if (!verify || !directory) throw notConfigured('login checking');
    const h = req.headers.authorization;
    const token = typeof h === 'string' && h.startsWith('Bearer ') ? h.slice(7).trim() : '';
    if (!token) throw unauthorized();
    const userId = await verify(token);
    const user = await directory(userId);
    if (!user) throw forbidden('no_profile', 'login has no profile row');
    req.user = user;
  };
}

/** preHandler that allows only the given role. Use after the authenticator. */
export function requireRole(role: AuthUser['role']) {
  return async (req: FastifyRequest) => {
    if (req.user?.role !== role) throw forbidden('wrong_role', `needs role ${role}`);
  };
}
