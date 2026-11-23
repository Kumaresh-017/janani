// tts – text-to-speech via Bhashini (ULCA pipeline: config call, then compute call).
// Request:  { text, language: 'as'|'hi'|'en', gender?: 'female'|'male' }
// Response: { audioBase64 (WAV), mimeType: 'audio/wav', sampleRate, latencyMs }
// Credentials come from Supabase secrets only and are never logged.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { z } from "zod";

const CONFIG_URL =
  "https://meity-auth.ulcacontrib.org/ulca/apis/v0/model/getModelsPipeline";

const requestSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  language: z.enum(["as", "hi", "en"]),
  gender: z.enum(["female", "male"]).default("female"),
});

const configResponseSchema = z.object({
  pipelineResponseConfig: z.array(
    z.object({
      taskType: z.string(),
      config: z.array(
        z.object({
          serviceId: z.string(),
          language: z.object({ sourceLanguage: z.string() }),
        }),
      ),
    }),
  ),
  pipelineInferenceAPIEndPoint: z.object({
    callbackUrl: z.string().url(),
    inferenceApiKey: z.object({ name: z.string(), value: z.string() }),
  }),
});

const audioTaskSchema = z.object({
  taskType: z.string().optional(),
  config: z.object({ samplingRate: z.number().optional() }).passthrough().nullish(),
  audio: z.array(z.object({ audioContent: z.string().min(1) })).min(1),
});
const computeResponseSchema = z.union([
  z.object({ pipelineResponse: z.array(audioTaskSchema).min(1) }),
  audioTaskSchema,
]);

type Pipeline = {
  callbackUrl: string;
  authHeader: string;
  authValue: string;
  serviceId: string;
};

// Config responses are cached per language for the life of the function instance.
const pipelineCache = new Map<string, Pipeline>();

class UpstreamError extends Error {
  constructor(readonly step: string, readonly status: number) {
    super(`${step} failed with ${status}`);
  }
}

async function getPipeline(
  language: string,
  userId: string,
  apiKey: string,
  pipelineId: string,
): Promise<Pipeline> {
  const cached = pipelineCache.get(language);
  if (cached) return cached;

  const response = await fetch(CONFIG_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      userID: userId,
      ulcaApiKey: apiKey,
    },
    body: JSON.stringify({
      pipelineTasks: [
        { taskType: "tts", config: { language: { sourceLanguage: language } } },
      ],
      pipelineRequestConfig: { pipelineId },
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error(`tts: config ${response.status}: ${detail.slice(0, 300)}`);
    throw new UpstreamError("config", response.status);
  }
  const parsed = configResponseSchema.safeParse(await response.json());
  if (!parsed.success) throw new UpstreamError("config_shape", 200);

  const ttsTask = parsed.data.pipelineResponseConfig.find((t) => t.taskType === "tts");
  const service = ttsTask?.config.find((c) => c.language.sourceLanguage === language);
  if (!service) throw new UpstreamError("no_tts_service_for_language", 200);

  const endpoint = parsed.data.pipelineInferenceAPIEndPoint;
  const pipeline: Pipeline = {
    callbackUrl: endpoint.callbackUrl,
    authHeader: endpoint.inferenceApiKey.name,
    authValue: endpoint.inferenceApiKey.value,
    serviceId: service.serviceId,
  };
  pipelineCache.set(language, pipeline);
  return pipeline;
}

export default {
  fetch: withSupabase({ auth: ["publishable", "secret"] }, async (req) => {
    const started = Date.now();
    const userId = Deno.env.get("BHASHINI_USER_ID");
    const apiKey = Deno.env.get("BHASHINI_API_KEY");
    const pipelineId = Deno.env.get("BHASHINI_PIPELINE_ID");
    if (!userId || !apiKey || !pipelineId) {
      return Response.json({ error: "missing_config" }, { status: 500 });
    }

    const parsed = requestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return Response.json(
        { error: "invalid_request", issues: parsed.error.issues },
        { status: 400 },
      );
    }
    const { text, language, gender } = parsed.data;

    try {
      const pipeline = await getPipeline(language, userId, apiKey, pipelineId);
      const configMs = Date.now() - started;

      const response = await fetch(pipeline.callbackUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [pipeline.authHeader]: pipeline.authValue,
        },
        body: JSON.stringify({
          pipelineTasks: [
            {
              taskType: "tts",
              config: {
                language: { sourceLanguage: language },
                serviceId: pipeline.serviceId,
                gender,
              },
            },
          ],
          inputData: { input: [{ source: text }] },
        }),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        console.error(`tts: compute ${response.status}: ${detail.slice(0, 300)}`);
        if (response.status === 401 || response.status === 403) {
          pipelineCache.delete(language); // inference key may have rotated
        }
        throw new UpstreamError("compute", response.status);
      }
      const result = computeResponseSchema.safeParse(await response.json());
      if (!result.success) throw new UpstreamError("compute_shape", 200);

      const task = "pipelineResponse" in result.data
        ? result.data.pipelineResponse[0]
        : result.data;
      const latencyMs = Date.now() - started;
      console.log(
        `tts: ok lang=${language} chars=${text.length} config=${configMs}ms total=${latencyMs}ms`,
      );
      return Response.json({
        audioBase64: task.audio[0].audioContent,
        mimeType: "audio/wav",
        sampleRate: task.config?.samplingRate ?? 22050,
        latencyMs,
      });
    } catch (error) {
      if (error instanceof UpstreamError) {
        return Response.json(
          { error: `upstream_${error.step}`, upstreamStatus: error.status },
          { status: 502 },
        );
      }
      throw error;
    }
  }),
};
