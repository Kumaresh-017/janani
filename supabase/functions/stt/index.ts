// stt – speech-to-text via Wispr Flow.
// Request:  { audio: base64 16 kHz mono 16-bit WAV, language: 'as'|'hi'|'en', dictionary?: string[] }
// Response: { text, confidence: null, detectedLanguage, latencyMs }
// Wispr Flow returns no confidence score, so confidence is always null and the app must read
// every answer back (CLAUDE.md hard rule 6). The API key comes from Supabase secrets only.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { z } from "zod";

const WISPR_URL = "https://platform-api.wisprflow.ai/api/v1/dash/api";

const requestSchema = z.object({
  audio: z.string().min(100),
  language: z.enum(["as", "hi", "en"]),
  dictionary: z.array(z.string().max(80)).max(200).optional(),
});

const wisprResponseSchema = z.object({
  text: z.string(),
  detected_language: z.string().nullish(),
});

export default {
  fetch: withSupabase({ auth: ["publishable", "secret"] }, async (req) => {
    const started = Date.now();
    const apiKey = Deno.env.get("WISPR_API_KEY");
    if (!apiKey) {
      return Response.json({ error: "missing_config" }, { status: 500 });
    }

    const parsed = requestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return Response.json(
        { error: "invalid_request", issues: parsed.error.issues },
        { status: 400 },
      );
    }
    const { audio, language, dictionary = [] } = parsed.data;

    const upstream = await fetch(WISPR_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        audio,
        language: [language],
        context: { dictionary_context: dictionary },
      }),
    });
    const upstreamMs = Date.now() - started;

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => "");
      console.error(
        `stt: wispr ${upstream.status} after ${upstreamMs} ms: ${detail.slice(0, 300)}`,
      );
      return Response.json(
        { error: "upstream_failed", upstreamStatus: upstream.status },
        { status: 502 },
      );
    }

    const result = wisprResponseSchema.safeParse(await upstream.json());
    if (!result.success) {
      console.error("stt: unexpected wispr response shape");
      return Response.json(
        { error: "upstream_invalid_response", upstreamStatus: upstream.status },
        { status: 502 },
      );
    }

    const latencyMs = Date.now() - started;
    console.log(
      `stt: ok lang=${language} audio_b64=${audio.length} wispr=${upstreamMs}ms total=${latencyMs}ms`,
    );
    return Response.json({
      text: result.data.text,
      confidence: null,
      detectedLanguage: result.data.detected_language ?? null,
      latencyMs,
    });
  }),
};
