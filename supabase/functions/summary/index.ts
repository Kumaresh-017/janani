// summary – 30-second spoken summary of the plan, gaps and RCH status for the ASHA and companion (Phase 6).
// Not implemented yet. API keys for this function come from Supabase secrets only.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

export default {
  fetch: withSupabase({ auth: ["publishable", "secret"] }, () => {
    return Response.json(
      { error: "not_implemented", function: "summary" },
      { status: 501 },
    );
  }),
};
