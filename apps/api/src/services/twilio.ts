import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Config } from '../env.js';

export type SmsResult =
  | { status: 'sent'; sid: string }
  | { status: 'skipped_unverified' }
  | { status: 'not_configured' }
  | { status: 'failed'; code: string };

export interface Sms {
  send(to: string, body: string): Promise<SmsResult>;
}

/**
 * Twilio Messages API over fetch (no SDK). On a trial account Twilio rejects numbers that
 * are not verified, so those are skipped up front (TWILIO_VERIFIED_NUMBERS) and logged.
 */
export function makeTwilioSms(c: Pick<Config, 'TWILIO_ACCOUNT_SID' | 'TWILIO_AUTH_TOKEN' | 'TWILIO_FROM_NUMBER' |
  'TWILIO_MESSAGING_SERVICE_SID' | 'TWILIO_TRIAL' | 'TWILIO_VERIFIED_NUMBERS'>, fetcher: typeof fetch = fetch): Sms {
  return {
    async send(to, body) {
      if (!c.TWILIO_ACCOUNT_SID || !c.TWILIO_AUTH_TOKEN || (!c.TWILIO_FROM_NUMBER && !c.TWILIO_MESSAGING_SERVICE_SID)) {
        return { status: 'not_configured' };
      }
      if (c.TWILIO_TRIAL && !c.TWILIO_VERIFIED_NUMBERS.includes(to)) return { status: 'skipped_unverified' };
      const form = new URLSearchParams({ To: to, Body: body });
      if (c.TWILIO_MESSAGING_SERVICE_SID) form.set('MessagingServiceSid', c.TWILIO_MESSAGING_SERVICE_SID);
      else form.set('From', c.TWILIO_FROM_NUMBER);
      try {
        const res = await fetcher(`https://api.twilio.com/2010-04-01/Accounts/${c.TWILIO_ACCOUNT_SID}/Messages.json`, {
          method: 'POST',
          headers: {
            authorization: `Basic ${Buffer.from(`${c.TWILIO_ACCOUNT_SID}:${c.TWILIO_AUTH_TOKEN}`).toString('base64')}`,
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: form,
          signal: AbortSignal.timeout(10_000),
        });
        const json = (await res.json().catch(() => ({}))) as { sid?: string; code?: number };
        if (!res.ok || !json.sid) return { status: 'failed', code: String(json.code ?? res.status) };
        return { status: 'sent', sid: json.sid };
      } catch (e) {
        return { status: 'failed', code: (e as Error).name === 'TimeoutError' ? 'timeout' : 'network' };
      }
    },
  };
}

type TwilioKeys = Pick<Config, 'TWILIO_ACCOUNT_SID' | 'TWILIO_AUTH_TOKEN' | 'TWILIO_FROM_NUMBER' | 'TWILIO_TRIAL' | 'TWILIO_VERIFIED_NUMBERS'>;

export type CallResult =
  | { status: 'queued'; sid: string }
  | { status: 'skipped_unverified' }
  | { status: 'not_configured' }
  | { status: 'failed'; code: string };

export interface Calls {
  /** Place a call that plays `twiml`. statusCallback only when the API has a public https URL. */
  call(to: string, twiml: string, statusCallback?: string): Promise<CallResult>;
}

/**
 * Twilio voice calls with the TwiML passed inline (the `Twiml` parameter), so placing a call
 * needs no public URL; only the optional status callback does. Same trial rule as SMS.
 */
export function makeTwilioCalls(c: TwilioKeys, fetcher: typeof fetch = fetch): Calls {
  return {
    async call(to, twiml, statusCallback) {
      if (!c.TWILIO_ACCOUNT_SID || !c.TWILIO_AUTH_TOKEN || !c.TWILIO_FROM_NUMBER) return { status: 'not_configured' };
      if (c.TWILIO_TRIAL && !c.TWILIO_VERIFIED_NUMBERS.includes(to)) return { status: 'skipped_unverified' };
      const form = new URLSearchParams({ To: to, From: c.TWILIO_FROM_NUMBER, Twiml: twiml, Timeout: '30' });
      if (statusCallback) {
        form.set('StatusCallback', statusCallback);
        for (const e of ['initiated', 'ringing', 'answered', 'completed']) form.append('StatusCallbackEvent', e);
      }
      try {
        const res = await fetcher(`https://api.twilio.com/2010-04-01/Accounts/${c.TWILIO_ACCOUNT_SID}/Calls.json`, {
          method: 'POST',
          headers: {
            authorization: `Basic ${Buffer.from(`${c.TWILIO_ACCOUNT_SID}:${c.TWILIO_AUTH_TOKEN}`).toString('base64')}`,
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: form,
          signal: AbortSignal.timeout(10_000),
        });
        const json = (await res.json().catch(() => ({}))) as { sid?: string; code?: number };
        if (!res.ok || !json.sid) return { status: 'failed', code: String(json.code ?? res.status) };
        return { status: 'queued', sid: json.sid };
      } catch (e) {
        return { status: 'failed', code: (e as Error).name === 'TimeoutError' ? 'timeout' : 'network' };
      }
    },
  };
}

const xml = (s: string) => s.replace(/[<>&"']/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[ch]!);

/**
 * What the called phone hears, twice: a pre-made ElevenLabs clip (Storage call-audio bucket) when
 * there is one, else Twilio's own Indian-language voice reading the same text.
 */
export function callTwiml(o: { clipUrl?: string | null; text: string; lang: string }): string {
  const voiceLang = `${['ta', 'hi', 'mr', 'gu'].includes(o.lang) ? o.lang : 'en'}-IN`;
  const once = o.clipUrl
    ? `<Play>${xml(o.clipUrl)}</Play>`
    : `<Say language="${voiceLang}" voice="Google.${voiceLang}-Standard-A">${xml(o.text)}</Say>`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${once}<Pause length="1"/>${once}</Response>`;
}

/**
 * X-Twilio-Signature check for webhooks: base64 HMAC-SHA1 of the full URL followed by every
 * POST parameter (sorted by name, name+value), keyed with the auth token.
 */
export function twilioSignatureValid(authToken: string, url: string, params: Record<string, string | string[]>, signature: string | undefined): boolean {
  if (!authToken || !signature) return false;
  const data = Object.keys(params).sort().reduce((acc, k) => {
    const v = params[k];
    return acc + (Array.isArray(v) ? v.map((x) => k + x).join('') : k + (v ?? ''));
  }, url);
  const want = createHmac('sha1', authToken).update(Buffer.from(data, 'utf8')).digest();
  const got = Buffer.from(signature, 'base64');
  return got.length === want.length && timingSafeEqual(got, want);
}
