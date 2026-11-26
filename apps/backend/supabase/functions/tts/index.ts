// tts – text-to-speech via Sarvam AI (Bulbul).
// Request:  { text, language: 'as'|'hi'|'en' }
// Response: { audioBase64 (WAV), mimeType: 'audio/wav', sampleRate, latencyMs }
//           or 422 { error: 'language_not_supported', language } for Assamese.
// Sarvam's TTS has no Assamese voice (it covers bn, en, gu, hi, kn, ml, mr, od, pa, ta, te), so
// Assamese is refused for now and the app shows the text without speaking it.
// The API key comes from Supabase secrets only and is never logged.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { z } from "zod";

const SARVAM_TTS_URL = "https://api.sarvam.ai/text-to-speech";
const DEFAULT_MODEL = "bulbul:v3";
const DEFAULT_SPEAKER = "priya";
// 16 kHz keeps the reply small for slow rural networks; speech stays clear.
const SAMPLE_RATE = 16000;

const LANGUAGE_CODES: Record<"as" | "hi" | "en", string | null> = {
  as: null, // not supported by Sarvam TTS
  hi: "hi-IN",
  en: "en-IN",
};

const requestSchema = z.object({
  text: z.string().trim().min(1).max(2500),
  language: z.enum(["as", "hi", "en"]),
});

const sarvamResponseSchema = z.object({
  request_id: z.string().nullish(),
  audios: z.array(z.string().min(1)).min(1),
});

export default {
  fetch: withSupabase({ auth: ["publishable", "secret"] }, async (req) => {
    const started = Date.now();
    const apiKey = Deno.env.get("SARVAM_API_KEY");
    if (!apiKey) {
      return Response.json({ error: "missing_config" }, { status: 500 });
    }
    const model = Deno.env.get("SARVAM_TTS_MODEL") || DEFAULT_MODEL;
    const speaker = Deno.env.get("SARVAM_TTS_SPEAKER") || DEFAULT_SPEAKER;

    const parsed = requestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return Response.json(
        { error: "invalid_request", issues: parsed.error.issues },
        { status: 400 },
      );
    }
    const { text, language } = parsed.data;

    const languageCode = LANGUAGE_CODES[language];
    if (!languageCode) {
      return Response.json(
        { error: "language_not_supported", language },
        { status: 422 },
      );
    }

    const upstream = await fetch(SARVAM_TTS_URL, {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text,
        language_code: languageCode,
        model,
        speaker,
        speech_sample_rate: SAMPLE_RATE,
        output_audio_codec: "wav",
      }),
    });
    const upstreamMs = Date.now() - started;

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => "");
      console.error(
        `tts: sarvam ${upstream.status} after ${upstreamMs} ms: ${detail.slice(0, 300)}`,
      );
      return Response.json(
        { error: "upstream_failed", upstreamStatus: upstream.status },
        { status: 502 },
      );
    }

    const result = sarvamResponseSchema.safeParse(await upstream.json().catch(() => null));
    if (!result.success) {
      console.error("tts: unexpected sarvam response shape");
      return Response.json(
        { error: "upstream_invalid_response", upstreamStatus: upstream.status },
        { status: 502 },
      );
    }

    const latencyMs = Date.now() - started;
    console.log(
      `tts: ok lang=${language} model=${model} chars=${text.length} sarvam=${upstreamMs}ms total=${latencyMs}ms`,
    );
    return Response.json({
      audioBase64: result.data.audios[0],
      mimeType: "audio/wav",
      sampleRate: SAMPLE_RATE,
      latencyMs,
    });
  }),
};
