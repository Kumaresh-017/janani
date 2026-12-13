import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig, secretValues } from '../src/env.js';
import { maskPhone } from '../src/lib/logger.js';

describe('config', () => {
  it('boots in development with missing keys and reports them by name', () => {
    const { config, missing } = loadConfig({ NODE_ENV: 'development' });
    expect(config.PORT).toBe(8080);
    expect(config.ELEVENLABS_STT_MODEL).toBe('scribe_v2');
    expect(config.ELEVENLABS_TTS_MODEL).toBe('eleven_flash_v2_5');
    expect(config.ANTHROPIC_MODEL).toBe('claude-opus-5-5');
    expect(missing).toContain('ELEVENLABS_API_KEY');
    expect(missing).toContain('DEMO_EMERGENCY_NUMBER');
  });

  it('refuses to start in production with missing keys', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/Missing required environment variables/);
  });

  it('parses lists and booleans', () => {
    const { config } = loadConfig({ NODE_ENV: 'test', TWILIO_VERIFIED_NUMBERS: '+919000000001, +919000000002', DEMO_MODE: 'false' });
    expect(config.TWILIO_VERIFIED_NUMBERS).toEqual(['+919000000001', '+919000000002']);
    expect(config.DEMO_MODE).toBe(false);
  });

  it('lists secret values for scrubbing', () => {
    const { config } = loadConfig({ NODE_ENV: 'test', ANTHROPIC_API_KEY: 'sk-ant-test-123456' });
    expect(secretValues(config)).toContain('sk-ant-test-123456');
  });

  it('masks phone numbers', () => {
    expect(maskPhone('+91 98765 43210')).toBe('••••3210');
  });
});

describe('GET /healthz', () => {
  it('answers and echoes the request id', async () => {
    const { config, missing } = loadConfig({ NODE_ENV: 'test' });
    const app = await buildApp(config, missing);
    const res = await app.inject({ method: 'GET', url: '/healthz', headers: { 'x-request-id': 'test-req-0001' } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-request-id']).toBe('test-req-0001');
    expect(res.json()).toMatchObject({ ok: true, service: 'janani-api', languages: 23, configured: false });
    expect(JSON.stringify(res.json())).not.toContain('ELEVENLABS_API_KEY');
    await app.close();
  });

  it('makes a fresh request id when the given one is unsafe', async () => {
    const { config } = loadConfig({ NODE_ENV: 'test' });
    const app = await buildApp(config);
    const res = await app.inject({ method: 'GET', url: '/healthz', headers: { 'x-request-id': 'bad id\n' } });
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    await app.close();
  });
});

describe('log scrubbing', () => {
  it('removes secrets and masks phone numbers in text and objects', async () => {
    const { scrubDeep, scrubText } = await import('../src/lib/scrub.js');
    expect(scrubText('called +91 98765 43210 with key abcdefgh12345', ['abcdefgh12345'])).toBe('called ••••3210 with key [secret]');
    expect(scrubDeep({ phone: '+919876543210', nested: { msg: 'tok abcdefgh12345' } }, ['abcdefgh12345']))
      .toEqual({ phone: '••••3210', nested: { msg: 'tok [secret]' } });
    const err = scrubDeep(new Error('bad abcdefgh12345'), ['abcdefgh12345']) as { message: string };
    expect(err.message).toBe('bad [secret]');
  });

  it('hides query values in request URLs but keeps the path and safe keys', async () => {
    const { scrubUrl } = await import('../src/lib/scrub.js');
    expect(scrubUrl('/onboarding/place?lat=10.0313&lng=78.3388')).toBe('/onboarding/place?lat=…&lng=…');
    expect(scrubUrl('/onboarding/file?kind=card')).toBe('/onboarding/file?kind=card');
    expect(scrubUrl('/onboarding/ashas?kind=x&lat=1&flag')).toBe('/onboarding/ashas?kind=x&lat=…&flag');
    expect(scrubUrl('/healthz')).toBe('/healthz');
  });

  it('logs requests without coordinates', async () => {
    const { serializeReq } = await import('../src/lib/logger.js');
    const out = serializeReq({ method: 'GET', url: '/onboarding/ashas?lat=10.0313&lng=78.3388', host: 'api', ip: '1.2.3.4' });
    expect(out).toEqual({ method: 'GET', url: '/onboarding/ashas?lat=…&lng=…', host: 'api', remoteAddress: '1.2.3.4', remotePort: undefined });
    expect(JSON.stringify(out)).not.toMatch(/10\.0313|78\.3388/);
  });
});
