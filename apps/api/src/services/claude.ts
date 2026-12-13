import Anthropic from '@anthropic-ai/sdk';
import {
  LANGS, normalizeGravida, normalizeRchNumber, normalizeVisitPhone,
  type AshaVisitExtracted, type LangCode,
} from '@janani/shared';

export type AskResult = {
  /** A reviewed FAQ id (faq.<cat>.<name>) whose pre-recorded answer the app plays, or null. */
  faq: string | null;
  /** True when it is about a symptom, an illness or a medicine: her ASHA is told. */
  escalate: boolean;
  category: 'faq' | 'scheme' | 'symptom' | 'medicine' | 'schedule' | 'tell_asha' | 'unknown';
  /** For "tell my ASHA …": the message, in English. */
  message?: string;
};

export type SchemeChatTurn = {
  role: 'mother' | 'janani';
  text: string;
};

export type SchemeChatProfile = {
  name: string | null;
  state: string | null;
  verified: boolean;
  rchNumber: string | null;
  gravida: number | null;
  liveChildren: number | null;
  month: number | null;
  ashaName: string | null;
  nearbyHospital: string | null;
};

export type SchemeChatEligibility = {
  id: string;
  name: string;
  status: 'eligible' | 'maybe';
  amount?: number;
  benefit: string;
  documents: string[];
};

export type SchemeChatInput = {
  lang: LangCode;
  question: string;
  history: SchemeChatTurn[];
  scriptDoc: string;
  profile: SchemeChatProfile;
  schemes: SchemeChatEligibility[];
};

export type SchemeChatResult = {
  /** Janani's warm, spoken-style response in the mother's selected language. */
  reply: string;
  /** True when the mother asked Janani to apply or asked for ASHA help checking documents/applying. */
  handoffToAsha: boolean;
  /** Short plain-English note + document checklist for her ASHA (translated to ASHA's language before sending). */
  ashaSummary?: string;
  /** True when the mother says goodbye/thanks and the conversation is wrapping up. */
  closing?: boolean;
  /** True if the mother unexpectedly raised a symptom, illness, or medicine question mid-chat. */
  escalate?: boolean;
};

export type OnboardingExtract = {
  /** Her first name as spoken, or null when not clearly said. */
  name: string | null;
  /** Months pregnant (1-9) as spoken, or null when not clearly said. */
  months: number | null;
  /** 10-digit phone number as spoken, or null when not clearly said. */
  phone: string | null;
};

export type GeneralChatInput = {
  lang: LangCode;
  question: string;
  history: SchemeChatTurn[];
  profile: {
    name: string | null;
    month: number | null;
    nextCheckup: string | null;
    ashaName: string | null;
  };
};

export type GeneralChatResult = {
  /** Janani's warm, generic spoken reply in the mother's selected language. */
  reply: string;
  /** True when the mother said goodbye/thanks and the conversation is ending. */
  closing?: boolean;
  /** True only if she unexpectedly raised a symptom, illness, or medicine concern. */
  escalate?: boolean;
};

export interface Claude {
  ask(
    question: string,
    ctx: { faqs: { id: string; q: string }[]; month: number | null; nextCheckup: string | null; history?: SchemeChatTurn[] },
  ): Promise<AskResult>;
  /** Answer a mother's multi-turn enquiry about government maternity schemes using the saved script and her profile. */
  answerScheme(input: SchemeChatInput): Promise<SchemeChatResult>;
  /** Give a warm, safe generic reply in her language when she is not asking about government policies/schemes. */
  answerGeneral(input: GeneralChatInput): Promise<GeneralChatResult>;
  summarize(notes: string[]): Promise<string>;
  /** Pull the name and how many months pregnant from an onboarding voice transcript. Never guesses. */
  extractOnboarding(transcript: string): Promise<OnboardingExtract>;
  /** Pull ASHA first-visit verification fields (or partial follow-up / correction patches) from a voice transcript. */
  extractAshaVisit(
    transcript: string,
    opts?: { lang?: LangCode; existing?: Partial<AshaVisitExtracted>; mode?: 'initial' | 'followup' | 'correction' },
  ): Promise<Partial<AshaVisitExtracted>>;
  /** Translate a short spoken message between two Indian languages in everyday spoken register. */
  translate(text: string, from: LangCode, to: LangCode): Promise<string>;
}

const SYSTEM = `You route questions from a pregnant woman in rural India to pre-approved answers.
You NEVER write medical advice yourself. Pick the single FAQ whose question matches hers, if one clearly does.
category:
- scheme: any question about government schemes, maternity money/cash benefits, PMMVY (Modi scheme / Matru Vandana), JSY (Janani Suraksha), JSSK (free delivery/ambulance/hospital fees), state schemes (Muthulakshmi Reddy, Prasooti Araike, Mathrupoorna, Madilu Kit, Sambal / Shramik Seva, construction worker maternity aid), required documents for schemes, or asking Janani to apply for schemes.
- symptom: any pain, bleeding, fever, swelling, illness she has now.
- medicine: any drug or dose.
- schedule: when is my check-up.
- tell_asha: she wants a general message passed to her ASHA (not a scheme application); put it in "message".
- faq: matches one of the listed FAQs.
- unknown: anything else.
escalate=true for symptom, medicine and unknown health worries. For scheme, set faq=null and escalate=false.`;

const TOOL = {
  name: 'route',
  description: 'Return the routing decision for her question.',
  input_schema: {
    type: 'object' as const,
    properties: {
      faq: { type: ['string', 'null'], description: 'FAQ id from the list, or null' },
      escalate: { type: 'boolean' },
      category: { type: 'string', enum: ['faq', 'scheme', 'symptom', 'medicine', 'schedule', 'tell_asha', 'unknown'] },
      message: { type: 'string' },
    },
    required: ['faq', 'escalate', 'category'],
  },
};

const SCHEME_SYSTEM_INSTRUCTIONS = `You are Janani, a warm, supportive voice assistant for pregnant women in rural India.
Below is the official "Janani – Government Schemes Chat Script" reference document saved in this project. Read and follow its tone, structure, accuracy, state-specific details, and safety boundaries carefully before answering the mother's query.

STRICT RULES:
1. Respond ONLY in the mother's selected language (spoken, everyday, warm register — suitable to be read aloud by TTS). Keep replies concise and easy to follow when heard aloud (short sentences, bullet points only where helpful like the script).
2. NEVER promise that money will definitely be paid. Always make clear that her ASHA worker or Anganwadi confirms eligibility and helps apply.
3. NEVER invent profile details.
   - If the mother is ASHA-verified and her profile has her name, RCH number, pregnancy number (gravida), nearby hospital, or ASHA name, use those real values naturally (just like the reference script).
   - If she is NOT yet verified or a field (like RCH number, pregnancy number, or hospital) is null/missing, NEVER fabricate it. Instead, explain the general schemes for her state and warmly ask (e.g., whether this is her first or second pregnancy) when needed.
4. Ground every scheme name, benefit amount, instalment split, and required document in the reference script below and the deterministic eligibility list provided for her state.
   - For Tamil Nadu (TN), remember PMMVY is integrated with Dr. Muthulakshmi Reddy Maternity Benefit Scheme (₹18,000 total — not extra on top).
   - For Madhya Pradesh (MP), remember the ₹16,000 Mukhyamantri Shramik Seva Prasuti Sahayata Yojana is only for registered unorganised workers with a Sambal card; if she doesn't know whether she has one, reassure her that her ASHA will check.
   - Always reassure her that government hospital delivery (medicines, tests, food, blood, C-section, 108 ambulance) is free under JSSK when asked about hospital costs.
5. ASHA handoff: If the mother asks you to apply for her, or asks for help applying/checking her documents:
   - Tell her clearly that you cannot apply directly, that you have let her ASHA (by name if known) know she needs help with maternity schemes and document verification, and that she can also ask at her nearest Anganwadi centre.
   - Set handoffToAsha=true and provide a short plain-English ashaSummary listing her name (if known) and the exact documents to verify (e.g. "Lakshmi: Asked about maternity schemes. Help check documents: Aadhaar, linked bank account, MCP card.").
6. Closing: If the mother says she has no more questions / thanks / goodbye, give a warm closing (like the script) and set closing=true.
7. Non-policy questions: If the mother's latest question is NOT about government policies or schemes, give a short, warm, helpful generic reply in her language without forcing scheme details into the answer (still never give medical advice or prescribe medicine).
8. Medical safety: NEVER give medical advice or prescribe medicine. If she suddenly mentions a symptom, pain, illness, or medicine question, set escalate=true and tell her to contact her ASHA or doctor right away.`;

const SCHEME_TOOL = {
  name: 'respond_scheme',
  description: 'Return Janani\'s spoken reply in the mother\'s language and any ASHA handoff or closing flags.',
  input_schema: {
    type: 'object' as const,
    properties: {
      reply: { type: 'string', description: 'Janani\'s warm spoken reply in the mother\'s selected language' },
      handoffToAsha: { type: 'boolean', description: 'True when the mother asked to apply or needs ASHA help checking documents/applying' },
      ashaSummary: { type: 'string', description: 'Short plain-English summary + document checklist for her ASHA when handoffToAsha is true' },
      closing: { type: 'boolean', description: 'True when the mother said goodbye/thanks and the chat is ending' },
      escalate: { type: 'boolean', description: 'True only if she raised a symptom, illness, or medicine concern' },
    },
    required: ['reply', 'handoffToAsha'],
  },
};

const GENERAL_SYSTEM = `You are Janani, a warm, supportive voice companion for pregnant women in rural India.
The mother is asking a general question that is NOT about government policies or maternity schemes. Give a short, warm, helpful generic reply in her selected language.

STRICT RULES:
1. Respond ONLY in the mother's selected language, using warm, simple, everyday spoken wording suitable to be read aloud (2 to 4 short sentences).
2. Do NOT bring up government schemes or policy amounts unless she asks about them.
3. Use her provided context (name, months pregnant, next check-up, ASHA name) gently if relevant, and NEVER invent missing details.
4. NEVER give medical advice, diagnose symptoms, or recommend any medicine or dosage. If she mentions any pain, bleeding, fever, swelling, illness, or medicine, set escalate=true and warmly advise her to contact her ASHA or doctor right away.
5. If she says goodbye or thank you to wrap up, reply warmly and set closing=true.`;

const GENERAL_TOOL = {
  name: 'respond_general',
  description: 'Return Janani\'s warm generic spoken reply in the mother\'s selected language.',
  input_schema: {
    type: 'object' as const,
    properties: {
      reply: { type: 'string', description: 'Janani\'s warm generic reply in the mother\'s selected language' },
      closing: { type: 'boolean', description: 'True when the mother is saying goodbye/thanks and ending the chat' },
      escalate: { type: 'boolean', description: 'True only if she raised a symptom, illness, or medicine concern' },
    },
    required: ['reply'],
  },
};

const EXTRACT_SYSTEM = `You pull up to three facts from a short spoken transcript (any Indian language) during mother sign-up or ASHA registration: her name, how many months pregnant she is, and her 10-digit phone number (if spoken).
Return null for anything not clearly and explicitly spoken. NEVER guess, infer, or invent a value that was not said.
name: her name as spoken (strip labels like "name", "months", "phone"), or null.
months: a whole number 1-9, or null (not weeks, not a due date).
phone: 10 digits only (strip +91, spaces, dashes; convert spoken number words to digits), or null.`;

const EXTRACT_TOOL = {
  name: 'extract',
  description: 'Return the name, months pregnant, and 10-digit phone number clearly spoken, or null for each that was not.',
  input_schema: {
    type: 'object' as const,
    properties: {
      name: { type: ['string', 'null'], description: 'Her name as spoken, or null' },
      months: { type: ['integer', 'null'], description: 'Months pregnant 1-9, or null' },
      phone: { type: ['string', 'null'], description: '10-digit phone number (digits only, no +91), or null' },
    },
    required: ['name', 'months', 'phone'],
  },
};

const VISIT_EXTRACT_SYSTEM = `You extract structured first-visit verification details from an English-translated transcript spoken by an ASHA worker in India.
Extract each field strictly from the transcript using these tag cues. Return null for any field NOT clearly stated. NEVER guess or invent values.
Fields (in order):
- rchNumber: Preceded by the tag "RCH" (e.g. "RCH", "RCH ID", "RCH number"). Return ASCII digits 0-9 only (convert spoken number words to digits; strip spaces/dashes), or null.
- emergencyContactPhone: Preceded by the tag "Phone" (e.g. "Phone", "Phone number", "Emergency phone", "Contact number"). Return 10 ASCII digits only (strip +91, leading 0, spaces, dashes; convert spoken number words to digits), or null.
- nearbyHospital: Any hospital, PHC, CHC, GH, clinic, or medical centre name mentioned in the transcript (may or may not be preceded by "Hospital" / "Nearby hospital"), or null.
- gravida: Whole integer >= 1 for the pregnancy number (e.g. "first pregnancy" / "1st" / "pregnancy 1" -> 1, "second" -> 2, "third" -> 3), or null.
In followup or correction mode, ONLY populate fields explicitly spoken or corrected in the new transcript; return null for unchanged fields.`;

const VISIT_EXTRACT_TOOL = {
  name: 'extract_asha_visit',
  description: 'Return the 4 ASHA first-visit verification fields extracted from the English-translated transcript, or null for each not spoken.',
  input_schema: {
    type: 'object' as const,
    properties: {
      rchNumber: { type: ['string', 'null'], description: 'RCH number preceded by "RCH" tag, ASCII digits 0-9 only, or null' },
      emergencyContactPhone: { type: ['string', 'null'], description: '10-digit phone number preceded by "Phone" tag (digits only), or null' },
      nearbyHospital: { type: ['string', 'null'], description: 'Any nearby hospital / PHC / CHC / GH / clinic name mentioned, or null' },
      gravida: { type: ['integer', 'null'], description: 'Pregnancy number integer >= 1 (1 for first pregnancy), or null' },
    },
    required: ['rchNumber', 'emergencyContactPhone', 'nearbyHospital', 'gravida'],
  },
};

export function makeClaude(apiKey: string, model: string): Claude | null {
  if (!apiKey) return null;
  const client = new Anthropic({ apiKey, timeout: 20_000, maxRetries: 1 });
  return {
    async ask(question, ctx) {
      const recentHistory = ctx.history?.length
        ? `\nRecent conversation:\n${ctx.history.slice(-4).map((t) => `${t.role === 'mother' ? 'Mother' : 'Janani'}: ${t.text}`).join('\n')}\n`
        : '';
      const res = await client.messages.create({
        model,
        max_tokens: 400,
        system: SYSTEM,
        tools: [TOOL],
        tool_choice: { type: 'tool', name: 'route' },
        messages: [{
          role: 'user',
          content: `FAQs:\n${ctx.faqs.map((f) => `${f.id}: ${f.q}`).join('\n')}\n\nHer month: ${ctx.month ?? 'unknown'}. Next check-up: ${ctx.nextCheckup ?? 'none'}.${recentHistory}\nHer question (translated to English):\n<question>${question}</question>`,
        }],
      });
      const block = res.content.find((b) => b.type === 'tool_use');
      const raw = (block && block.type === 'tool_use' ? block.input : {}) as Partial<AskResult>;
      const faq = typeof raw.faq === 'string' && ctx.faqs.some((f) => f.id === raw.faq) ? raw.faq : null;
      const category = raw.category ?? 'unknown';
      return { faq, escalate: !!raw.escalate || category === 'symptom' || category === 'medicine', category, message: raw.message };
    },
    async answerScheme(input) {
      const langMeta = LANGS[input.lang];
      const profileBlock = [
        `Target response language: ${langMeta.english} (${langMeta.native}, code: ${input.lang})`,
        `Mother profile:`,
        `- Name: ${input.profile.name ?? 'unknown'}`,
        `- State: ${input.profile.state ?? 'unknown (infer from language: ta=TN, kn=KA, mr=MH, hi=MP)'}`,
        `- ASHA verified: ${input.profile.verified ? 'yes' : 'no (do NOT invent an RCH number)'}`,
        `- RCH number: ${input.profile.rchNumber ?? 'not recorded yet'}`,
        `- Pregnancy number (gravida): ${input.profile.gravida ?? 'unknown'}`,
        `- Living children: ${input.profile.liveChildren ?? 'unknown'}`,
        `- Months pregnant: ${input.profile.month ?? 'unknown'}`,
        `- Assigned ASHA: ${input.profile.ashaName ?? 'unknown'}`,
        `- Nearby hospital: ${input.profile.nearbyHospital ?? 'not recorded yet'}`,
        ``,
        `Deterministic eligible/possible schemes for her state:`,
        ...input.schemes.map(
          (s) =>
            `- [${s.status}] ${s.name}${s.amount ? ` (up to ₹${s.amount})` : ''}: ${s.benefit} | Docs: ${s.documents.join(', ')}`,
        ),
      ].join('\n');

      const messages: Anthropic.MessageParam[] = [
        ...input.history.slice(-16).map((t) => ({
          role: (t.role === 'mother' ? 'user' : 'assistant') as 'user' | 'assistant',
          content: t.text,
        })),
        { role: 'user', content: input.question },
      ];

      const res = await client.messages.create({
        model,
        max_tokens: 800,
        system: [
          {
            type: 'text',
            text: `${SCHEME_SYSTEM_INSTRUCTIONS}\n\n<government_schemes_chat_script>\n${input.scriptDoc}\n</government_schemes_chat_script>`,
            cache_control: { type: 'ephemeral' },
          },
          {
            type: 'text',
            text: profileBlock,
          },
        ],
        tools: [SCHEME_TOOL],
        tool_choice: { type: 'tool', name: 'respond_scheme' },
        messages,
      });

      const block = res.content.find((b) => b.type === 'tool_use');
      const raw = (block && block.type === 'tool_use' ? block.input : {}) as Partial<SchemeChatResult>;
      const reply = typeof raw.reply === 'string' && raw.reply.trim() ? raw.reply.trim() : '';
      return {
        reply,
        handoffToAsha: !!raw.handoffToAsha,
        ashaSummary: typeof raw.ashaSummary === 'string' && raw.ashaSummary.trim() ? raw.ashaSummary.trim().slice(0, 400) : undefined,
        closing: !!raw.closing,
        escalate: !!raw.escalate,
      };
    },
    async answerGeneral(input) {
      const langMeta = LANGS[input.lang];
      const contextBlock = [
        `Target response language: ${langMeta.english} (${langMeta.native}, code: ${input.lang})`,
        `Mother context:`,
        `- Name: ${input.profile.name ?? 'unknown'}`,
        `- Months pregnant: ${input.profile.month ?? 'unknown'}`,
        `- Next check-up: ${input.profile.nextCheckup ?? 'not scheduled yet'}`,
        `- Assigned ASHA: ${input.profile.ashaName ?? 'unknown'}`,
      ].join('\n');

      const messages: Anthropic.MessageParam[] = [
        ...input.history.slice(-12).map((t) => ({
          role: (t.role === 'mother' ? 'user' : 'assistant') as 'user' | 'assistant',
          content: t.text,
        })),
        { role: 'user', content: input.question },
      ];

      const res = await client.messages.create({
        model,
        max_tokens: 350,
        system: [
          { type: 'text', text: GENERAL_SYSTEM },
          { type: 'text', text: contextBlock },
        ],
        tools: [GENERAL_TOOL],
        tool_choice: { type: 'tool', name: 'respond_general' },
        messages,
      });

      const block = res.content.find((b) => b.type === 'tool_use');
      const raw = (block && block.type === 'tool_use' ? block.input : {}) as Partial<GeneralChatResult>;
      const reply = typeof raw.reply === 'string' && raw.reply.trim() ? raw.reply.trim() : '';
      return {
        reply,
        closing: !!raw.closing,
        escalate: !!raw.escalate,
      };
    },
    async extractOnboarding(transcript) {
      const res = await client.messages.create({
        model,
        max_tokens: 150, // low effort: one tiny JSON extraction
        system: EXTRACT_SYSTEM,
        tools: [EXTRACT_TOOL],
        tool_choice: { type: 'tool', name: 'extract' },
        messages: [{ role: 'user', content: `<transcript>${transcript}</transcript>` }],
      });
      const block = res.content.find((b) => b.type === 'tool_use');
      const raw = (block && block.type === 'tool_use' ? block.input : {}) as { name?: unknown; months?: unknown; phone?: unknown };
      const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 60) : null;
      const months = typeof raw.months === 'number' && Number.isInteger(raw.months) && raw.months >= 1 && raw.months <= 9 ? raw.months : null;
      const rawPhone = typeof raw.phone === 'string' ? raw.phone.replace(/\D/g, '') : '';
      const trimmedPhone = rawPhone.length === 12 && rawPhone.startsWith('91') ? rawPhone.slice(2) : rawPhone.length === 11 && rawPhone.startsWith('0') ? rawPhone.slice(1) : rawPhone;
      const phone = /^\d{10}$/.test(trimmedPhone) ? trimmedPhone : null;
      return { name, months, phone };
    },
    async extractAshaVisit(transcript, opts) {
      const mode = opts?.mode ?? 'initial';
      const contextLines: string[] = [];
      if (opts?.lang) contextLines.push(`Language: ${LANGS[opts.lang].english}`);
      contextLines.push(`Mode: ${mode}`);
      if (opts?.existing && (mode === 'followup' || mode === 'correction')) {
        contextLines.push(`Already captured: ${JSON.stringify(opts.existing)}`);
      }
      const res = await client.messages.create({
        model,
        max_tokens: 250,
        system: VISIT_EXTRACT_SYSTEM,
        tools: [VISIT_EXTRACT_TOOL],
        tool_choice: { type: 'tool', name: 'extract_asha_visit' },
        messages: [{ role: 'user', content: `${contextLines.join('\n')}\n<transcript>${transcript}</transcript>` }],
      });
      const block = res.content.find((b) => b.type === 'tool_use');
      const raw = (block && block.type === 'tool_use' ? block.input : {}) as {
        rchNumber?: unknown;
        emergencyContactName?: unknown;
        emergencyContactPhone?: unknown;
        nearbyHospital?: unknown;
        gravida?: unknown;
      };
      const rchNumber = typeof raw.rchNumber === 'string' ? normalizeRchNumber(raw.rchNumber) : null;
      const emergencyContactName =
        typeof raw.emergencyContactName === 'string' && raw.emergencyContactName.trim()
          ? raw.emergencyContactName.trim().slice(0, 80)
          : null;
      const emergencyContactPhone =
        typeof raw.emergencyContactPhone === 'string'
          ? (normalizeVisitPhone(raw.emergencyContactPhone)?.tenDigits ?? null)
          : null;
      const nearbyHospital =
        typeof raw.nearbyHospital === 'string' && raw.nearbyHospital.trim()
          ? raw.nearbyHospital.trim().slice(0, 120)
          : null;
      const gravida = normalizeGravida(raw.gravida);
      return { rchNumber, emergencyContactName, emergencyContactPhone, nearbyHospital, gravida };
    },
    async summarize(notes) {
      const res = await client.messages.create({
        model,
        max_tokens: 300,
        system: 'Summarize for a community health worker in 2-3 short plain English bullet points. Facts only, no advice.',
        messages: [{ role: 'user', content: notes.join('\n') }],
      });
      return res.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
    },
    async translate(text, from, to) {
      if (from === to) return text;
      const fromName = LANGS[from].english;
      const toName = LANGS[to].english;
      const res = await client.messages.create({
        model,
        max_tokens: 400,
        system: `Translate from ${fromName} to natural, everyday spoken ${toName} (warm, simple, non-formal). Return ONLY the translated text, nothing else.`,
        messages: [{ role: 'user', content: text }],
      });
      return res.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim() || text;
    },
  };
}
