import { describe, expect, it } from 'vitest';
import { makeTwilioSms } from '../src/services/twilio.js';

const base = { TWILIO_ACCOUNT_SID: 'AC_test', TWILIO_AUTH_TOKEN: 'tok', TWILIO_FROM_NUMBER: '+15005550006', TWILIO_MESSAGING_SERVICE_SID: '',
  TWILIO_TRIAL: true, TWILIO_VERIFIED_NUMBERS: ['+919876543210'] };

describe('twilio sms', () => {
  it('trial: skips numbers that are not verified, without calling Twilio', async () => {
    let called = false;
    const sms = makeTwilioSms(base, (async () => { called = true; return new Response('{}'); }) as typeof fetch);
    expect(await sms.send('+919000000000', 'hi')).toEqual({ status: 'skipped_unverified' });
    expect(called).toBe(false);
  });
  it('sends to a verified number through the messaging service when set', async () => {
    let form = '';
    const sms = makeTwilioSms({ ...base, TWILIO_MESSAGING_SERVICE_SID: 'MG1' }, (async (_u: string, init: RequestInit) => {
      form = String(init.body);
      return new Response(JSON.stringify({ sid: 'SM1' }), { status: 201 });
    }) as unknown as typeof fetch);
    expect(await sms.send('+919876543210', 'hi')).toEqual({ status: 'sent', sid: 'SM1' });
    expect(form).toContain('MessagingServiceSid=MG1');
    expect(form).not.toContain('From=');
  });
  it('reports Twilio errors and missing keys', async () => {
    const fail = makeTwilioSms(base, (async () => new Response(JSON.stringify({ code: 21608 }), { status: 400 })) as typeof fetch);
    expect(await fail.send('+919876543210', 'hi')).toEqual({ status: 'failed', code: '21608' });
    expect(await makeTwilioSms({ ...base, TWILIO_AUTH_TOKEN: '' }).send('+919876543210', 'hi')).toEqual({ status: 'not_configured' });
  });
});
