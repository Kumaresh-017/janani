// converse – One conversation turn: rule-based safety check first, then Claude (LLM_MODEL) -> {reply, extracted, flags} (Phase 4).
// Not implemented yet. API keys for this function come from Supabase secrets only.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

export default {
  fetch: withSupabase({ auth: ["publishable", "secret"] }, () => {
    return Response.json(
      { error: "not_implemented", function: "converse" },
      { status: 501 },
    );
  }),
};
