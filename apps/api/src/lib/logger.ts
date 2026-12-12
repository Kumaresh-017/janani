import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyServerOptions } from 'fastify';
import { secretValues, type Config } from '../env.js';
import { scrubDeep, scrubUrl } from './scrub.js';

export { maskPhone } from './scrub.js';

/**
 * pino options for Fastify:
 * - JSON to stdout in production
 * - pretty to stdout AND JSON to <repo>/logs/api.log in development
 * - auth headers, Twilio signatures, cookies, OTPs and tokens are redacted
 * - every logged value passes through scrubDeep: secret values become [secret],
 *   phone numbers keep their last 4 digits only
 * - request URLs keep their path but hide query values (coordinates must not reach the logs)
 */
export function loggerOptions(config: Config): FastifyServerOptions['logger'] {
  const secrets = secretValues(config);
  const redact = {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-twilio-signature"]',
      'req.headers["x-jobs-secret"]',
      '*.otp', '*.token', '*.apiKey', '*.password',
    ],
    censor: '[redacted]',
  };
  const base = {
    level: config.LOG_LEVEL,
    redact,
    serializers: { req: serializeReq },
    hooks: {
      logMethod(this: unknown, args: unknown[], method: (...a: unknown[]) => void) {
        method.apply(this, args.map((a) => scrubDeep(a, secrets)));
      },
    },
  };

  if (config.NODE_ENV === 'test') return { ...base, level: 'silent' };
  if (config.NODE_ENV === 'production') return base;

  const logFile = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../logs/api.log');
  mkdirSync(dirname(logFile), { recursive: true });
  return {
    ...base,
    transport: {
      targets: [
        { target: 'pino-pretty', level: config.LOG_LEVEL, options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' } },
        { target: 'pino/file', level: config.LOG_LEVEL, options: { destination: logFile, append: true } },
      ],
    },
  };
}

type ReqLike = { method?: string; url?: string; host?: string; hostname?: string; ip?: string; socket?: { remotePort?: number } };

/** Fastify's default request fields, with the URL's query values hidden. */
export function serializeReq(req: ReqLike) {
  return {
    method: req.method,
    // Live-location tokens are keys to her position: never logged.
    url: req.url ? scrubUrl(req.url).replace(/\/loc\/[^/?]+/, '/loc/[token]') : req.url,
    host: req.host ?? req.hostname,
    remoteAddress: req.ip,
    remotePort: req.socket?.remotePort,
  };
}
