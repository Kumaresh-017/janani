// sos – SOS: create sos_event + urgent alert, push and SMS to ASHA and companion (SMS_MODE=mock logs only) (Phase 7).
// Not implemented yet. API keys for this function come from Supabase secrets only.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

export default {
  fetch: withSupabase({ auth: ["publishable", "secret"] }, () => {
    return Response.json(
      { error: "not_implemented", function: "sos" },
      { status: 501 },
    );
  }),
};
