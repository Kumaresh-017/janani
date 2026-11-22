// stt – Speech-to-text: base64 16 kHz mono WAV + language -> {text, confidence|null} via Wispr Flow (Phase 1).
// Not implemented yet. API keys for this function come from Supabase secrets only.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

export default {
  fetch: withSupabase({ auth: ["publishable", "secret"] }, () => {
    return Response.json(
      { error: "not_implemented", function: "stt" },
      { status: 501 },
    );
  }),
};
