// stt – speech-to-text via Sarvam AI (Saaras, synchronous REST).
// Request:  { audio: base64 16 kHz mono 16-bit WAV, language: 'as'|'hi'|'en', dictionary?: string[] }
// Response: { text, confidence: null, detectedLanguage, latencyMs }
// Sarvam returns no transcript confidence (only a language probability when auto-detecting), so
// confidence is always null and the app must read every answer back (CLAUDE.md hard rule 6).
// The API key comes from Supabase secrets only and is never logged.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { z } from "zod";

const SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text";
const DEFAULT_MODEL = "saaras:v4";

// Sarvam uses BCP-47 codes; Assamese is supported for speech-to-text.
const LANGUAGE_CODES = { as: "as-IN", hi: "hi-IN", en: "en-IN" } as const;

const requestSchema = z.object({
  audio: z.string().min(100),
  language: z.enum(["as", "hi", "en"]),
  // Sent as Sarvam `keyterms` (saaras:v4 only): at most 50 terms of 64 characters.
  dictionary: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
});

const sarvamResponseSchema = z.object({
  transcript: z.string(),
  language_code: z.string().nullish(),
  request_id: z.string().nullish(),
});

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export default {
  fetch: withSupabase({ auth: ["publishable", "secret"] }, async (req) => {
    const started = Date.now();
    const apiKey = Deno.env.get("SARVAM_API_KEY");
    if (!apiKey) {
      return Response.json({ error: "missing_config" }, { status: 500 });
    }
    const model = Deno.env.get("SARVAM_STT_MODEL") || DEFAULT_MODEL;

    const parsed = requestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return Response.json(
        { error: "invalid_request", issues: parsed.error.issues },
        { status: 400 },
      );
    }
    const { audio, language, dictionary = [] } = parsed.data;

    let wav: Uint8Array;
    try {
      wav = base64ToBytes(audio);
    } catch {
      return Response.json({ error: "invalid_audio" }, { status: 400 });
    }

    const form = new FormData();
    form.append("file", new Blob([wav], { type: "audio/wav" }), "speech.wav");
    form.append("model", model);
    form.append("mode", "transcribe");
    form.append("language_code", LANGUAGE_CODES[language]);
    if (dictionary.length > 0 && model === "saaras:v4") {
      form.append("keyterms", JSON.stringify(dictionary));
    }

    const upstream = await fetch(SARVAM_STT_URL, {
      method: "POST",
      headers: { "api-subscription-key": apiKey },
      body: form,
    });
    const upstreamMs = Date.now() - started;

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => "");
      console.error(
        `stt: sarvam ${upstream.status} after ${upstreamMs} ms: ${detail.slice(0, 300)}`,
      );
      return Response.json(
        { error: "upstream_failed", upstreamStatus: upstream.status },
        { status: 502 },
      );
    }

    const result = sarvamResponseSchema.safeParse(await upstream.json().catch(() => null));
    if (!result.success) {
      console.error("stt: unexpected sarvam response shape");
      return Response.json(
        { error: "upstream_invalid_response", upstreamStatus: upstream.status },
        { status: 502 },
      );
    }

    const latencyMs = Date.now() - started;
    console.log(
      `stt: ok lang=${language} model=${model} bytes=${wav.length} sarvam=${upstreamMs}ms total=${latencyMs}ms`,
    );
    return Response.json({
      text: result.data.transcript,
      confidence: null,
      detectedLanguage: result.data.language_code ?? null,
      latencyMs,
    });
  }),
};
