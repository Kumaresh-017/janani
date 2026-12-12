import Anthropic from '@anthropic-ai/sdk';
import { LANGS, type LangCode } from '@janani/shared';

export type AskResult = {
  /** A reviewed FAQ id (faq.<cat>.<name>) whose pre-recorded answer the app plays, or null. */
  faq: string | null;
  /** True when it is about a symptom, an illness or a medicine: her ASHA is told. */
  escalate: boolean;
  category: 'faq' | 'symptom' | 'medicine' | 'schedule' | 'tell_asha' | 'unknown';
  /** For "tell my ASHA …": the message, in English. */
  message?: string;
};

export type OnboardingExtract = {
  /** Her first name as spoken, or null when not clearly said. */
  name: string | null;
  /** Months pregnant (1-9) as spoken, or null when not clearly said. */
  months: number | null;
  /** 10-digit phone number as spoken, or null when not clearly said. */
  phone: string | null;
};

export interface Claude {
  ask(question: string, ctx: { faqs: { id: string; q: string }[]; month: number | null; nextCheckup: string | null }): Promise<AskResult>;
  summarize(notes: string[]): Promise<string>;
  /** Pull the name and how many months pregnant from an onboarding voice transcript. Never guesses. */
  extractOnboarding(transcript: string): Promise<OnboardingExtract>;
  /** Translate a short spoken message between two Indian languages in everyday spoken register. */
  translate(text: string, from: LangCode, to: LangCode): Promise<string>;
}

const SYSTEM = `You route questions from a pregnant woman in rural India to pre-approved answers.
You NEVER write medical advice yourself. Pick the single FAQ whose question matches hers, if one clearly does.
category: symptom (any pain, bleeding, fever, swelling, illness she has now), medicine (any drug or dose),
schedule (when is my check-up), tell_asha (she wants a message passed to her ASHA; put it in "message"), faq, unknown.
escalate=true for symptom, medicine and unknown health worries.`;

const TOOL = {
  name: 'route',
  description: 'Return the routing decision for her question.',
  input_schema: {
    type: 'object' as const,
    properties: {
      faq: { type: ['string', 'null'], description: 'FAQ id from the list, or null' },
      escalate: { type: 'boolean' },
      category: { type: 'string', enum: ['faq', 'symptom', 'medicine', 'schedule', 'tell_asha', 'unknown'] },
      message: { type: 'string' },
    },
    required: ['faq', 'escalate', 'category'],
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

export function makeClaude(apiKey: string, model: string): Claude | null {
  if (!apiKey) return null;
  const client = new Anthropic({ apiKey, timeout: 20_000, maxRetries: 1 });
  return {
    async ask(question, ctx) {
      const res = await client.messages.create({
        model,
        max_tokens: 400,
        system: SYSTEM,
        tools: [TOOL],
        tool_choice: { type: 'tool', name: 'route' },
        messages: [{
          role: 'user',
          content: `FAQs:\n${ctx.faqs.map((f) => `${f.id}: ${f.q}`).join('\n')}\n\nHer month: ${ctx.month ?? 'unknown'}. Next check-up: ${ctx.nextCheckup ?? 'none'}.\n\nHer question (translated to English):\n<question>${question}</question>`,
        }],
      });
      const block = res.content.find((b) => b.type === 'tool_use');
      const raw = (block && block.type === 'tool_use' ? block.input : {}) as Partial<AskResult>;
      const faq = typeof raw.faq === 'string' && ctx.faqs.some((f) => f.id === raw.faq) ? raw.faq : null;
      const category = raw.category ?? 'unknown';
      return { faq, escalate: !!raw.escalate || category === 'symptom' || category === 'medicine', category, message: raw.message };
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
