import rawFlow from '../../../../content/asha-visit-flow.json';
import { fill, resolveLine } from '../content/lines';
import type { LangCode } from '../langs';
import { spokenToDigits } from '../parse/answers';

export type AshaVisitFieldKey =
  | 'rchNumber'
  | 'emergencyContactPhone'
  | 'nearbyHospital'
  | 'gravida';

export type RchType = 'new' | 'existing';

export type AshaVisitExtracted = {
  rchNumber: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  nearbyHospital: string | null;
  gravida: number | null;
  rchType: RchType | null;
};

export type AshaVisitTileSpec = {
  key: string;
  labelLineId: string;
};

export type AshaVisitResponseSpec = {
  id: string;
  match: Record<string, unknown>;
  sayLineIds?: string[];
  action: string;
  next?: string;
};

export type AshaVisitStepSpec = {
  id: 'capture_visit_details' | 'missing_detail_followup' | 'readback_confirm' | 'verified_done';
  order: number;
  type: 'multi_field_voice_extract' | 'yes_no_or_inline_edit' | 'info';
  required: boolean;
  confirmModify: boolean;
  prompt: {
    lineIds: string[];
    params?: Record<string, string>;
    reaskLineId: string | null;
    explainFirstLineId: string | null;
  };
  input: {
    voice: boolean;
    autoListen?: boolean;
    tiles: AshaVisitTileSpec[];
    textField?: { enabled: boolean; keyboard?: string; multiline?: boolean; liveTranscript?: boolean };
    inlineEditableFields?: AshaVisitFieldKey[];
    parser?: string;
  };
  responses: AshaVisitResponseSpec[];
  edgeCases: { case: string; action: string }[];
  ui: {
    avatarMood: string;
    showEditableFields?: boolean;
    highlightMissingFields?: boolean;
    showConfirmButtons?: boolean;
  };
};

export type AshaVisitFlowSpec = {
  version: string;
  flow: string;
  defaults: {
    noSpeechMs: number;
    silenceMs: number;
    maxReasks: number;
    afterReasksExhausted: string;
    autoListenAfterPrompt: boolean;
    micButtonTappableFallback: boolean;
    liveTranscriptInField: boolean;
    confirm: {
      listenMs: number;
      onSilence: string;
      onYes: string;
      onNo: string;
    };
  };
  fields: {
    rchNumber: { required: boolean; type: string; normalize: string; translateForMother: boolean; saveTo: Record<string, unknown>; labels: Partial<Record<LangCode, string>> };
    rchType: { required: boolean; derivedFrom: string; rule: string; translateForMother: boolean; saveTo: Record<string, unknown>; labels: Partial<Record<LangCode, Record<RchType, string>>> };
    emergencyContactName: { required: boolean; type: string; translateForMother: boolean; saveTo: Record<string, unknown>; labels: Partial<Record<LangCode, string>> };
    emergencyContactPhone: { required: boolean; type: string; normalize: string; translateForMother: boolean; saveTo: Record<string, unknown>; labels: Partial<Record<LangCode, string>> };
    nearbyHospital: { required: boolean; type: string; translateForMother: boolean; saveTo: Record<string, unknown>; labels: Partial<Record<LangCode, string>> };
    gravida: {
      required: boolean;
      type: string;
      min: number;
      translateForMother: boolean;
      saveTo: Record<string, unknown>;
      labels: Partial<Record<LangCode, string>>;
      ordinals: Record<'1' | '2' | '3' | '4' | 'later', Partial<Record<LangCode, string>>>;
    };
  };
  lines: Record<string, Partial<Record<LangCode, string>> & { note?: string }>;
  steps: AshaVisitStepSpec[];
  openQuestions: string[];
};

export const ASHA_VISIT_FLOW = rawFlow as unknown as AshaVisitFlowSpec;

export const ASHA_VISIT_REQUIRED_FIELDS: readonly AshaVisitFieldKey[] = [
  'rchNumber',
  'emergencyContactPhone',
  'nearbyHospital',
  'gravida',
];

export function getAshaVisitStep(id: AshaVisitStepSpec['id'] | string): AshaVisitStepSpec | undefined {
  return ASHA_VISIT_FLOW.steps.find((s) => s.id === id);
}

/**
 * Resolves a spoken/UI line from asha-visit-flow.json first, falling back to content/lines/*.json.
 */
export function resolveAshaVisitLine(
  id: string,
  lang: LangCode,
  params?: Record<string, string | number>,
): { text: string; lang: LangCode } | null {
  const entry = ASHA_VISIT_FLOW.lines[id];
  if (entry) {
    const raw = entry[lang] ?? entry.en ?? Object.values(entry).find((v) => typeof v === 'string');
    if (raw) {
      const resolvedLang: LangCode = entry[lang] ? lang : entry.en ? 'en' : lang;
      return { text: params ? fill(raw, params) : raw, lang: resolvedLang };
    }
  }
  const fallback = resolveLine(id, lang, params);
  return fallback ? { text: fallback.text, lang: fallback.lang } : null;
}

export function visitFieldLabel(field: AshaVisitFieldKey, lang: LangCode): string {
  const labels = ASHA_VISIT_FLOW.fields[field].labels;
  return labels[lang] ?? labels.en ?? field;
}

export function rchTypeFromGravida(gravida: number): RchType {
  return gravida === 1 ? 'new' : 'existing';
}

export function rchTypeLabel(rchType: RchType, lang: LangCode): string {
  const labels = ASHA_VISIT_FLOW.fields.rchType.labels;
  return labels[lang]?.[rchType] ?? labels.en?.[rchType] ?? rchType;
}

export function gravidaOrdinalLabel(gravida: number, lang: LangCode): string {
  const ordinals = ASHA_VISIT_FLOW.fields.gravida.ordinals;
  const key = (gravida >= 1 && gravida <= 4 ? String(gravida) : 'later') as '1' | '2' | '3' | '4' | 'later';
  return ordinals[key][lang] ?? ordinals[key].en ?? String(gravida);
}

// Unicode zero code points for Indic and Arabic-Indic decimal digit blocks.
const UNICODE_ZERO_BASES = [
  0x0966, // Devanagari (Hindi / Marathi) ०-९
  0x0be6, // Tamil ௦-௯
  0x0ce6, // Kannada ೦-೯
  0x0c66, // Telugu ౦-౯
  0x0d66, // Malayalam ൦-൯
  0x09e6, // Bengali ০-৯
  0x0ae6, // Gujarati ૦-૯
  0x0a66, // Gurmukhi ੦-੯
  0x0b66, // Oriya ୦-୯
  0x0660, // Arabic-Indic ٠-٩
  0x06f0, // Extended Arabic-Indic ۰-۹
];

/** Converts Unicode/Indic numeral characters to ASCII 0-9 while preserving other characters. */
export function unicodeDigitsToAscii(raw: string): string {
  let out = '';
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    let mapped: string | null = null;
    for (const base of UNICODE_ZERO_BASES) {
      if (code >= base && code <= base + 9) {
        mapped = String(code - base);
        break;
      }
    }
    out += mapped ?? ch;
  }
  return out;
}

/**
 * Normalizes an RCH ID strictly to ASCII digits 0-9.
 * Converts Indic numerals and spoken number words; rejects values with fewer than 4 digits.
 */
export function normalizeRchNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const ascii = unicodeDigitsToAscii(raw);
  const directDigits = ascii.replace(/[^0-9]/g, '');
  if (directDigits.length >= 4 && directDigits.length <= 20) return directDigits;
  const spoken = spokenToDigits(ascii).replace(/[^0-9]/g, '');
  if (spoken.length >= 4 && spoken.length <= 20) return spoken;
  return null;
}

/**
 * Normalizes an Indian phone number to both 10 ASCII digits and E.164 (+91XXXXXXXXXX).
 */
export function normalizeVisitPhone(raw: string | null | undefined): { tenDigits: string; e164: string } | null {
  if (!raw) return null;
  const ascii = unicodeDigitsToAscii(raw);
  const extractTen = (digits: string): string | null => {
    let d = digits;
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    return /^[0-9]{10}$/.test(d) ? d : null;
  };
  const direct = extractTen(ascii.replace(/[^0-9]/g, ''));
  if (direct) return { tenDigits: direct, e164: `+91${direct}` };
  const spoken = extractTen(spokenToDigits(ascii).replace(/[^0-9]/g, ''));
  if (spoken) return { tenDigits: spoken, e164: `+91${spoken}` };
  return null;
}

export function normalizeGravida(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 15) return raw;
  if (typeof raw === 'string') {
    const ascii = unicodeDigitsToAscii(raw).trim();
    const n = Number.parseInt(ascii, 10);
    if (Number.isInteger(n) && n >= 1 && n <= 15) return n;
  }
  return null;
}

export function emptyVisitExtract(): AshaVisitExtracted {
  return {
    rchNumber: null,
    emergencyContactName: null,
    emergencyContactPhone: null,
    nearbyHospital: null,
    gravida: null,
    rchType: null,
  };
}

/**
 * Merges incoming partial extraction onto existing values, normalizes RCH digits & phone,
 * derives `rchType` from `gravida`, and returns missing/captured/newly-filled field keys.
 */
export function mergeVisitExtract(
  existing: Partial<AshaVisitExtracted> | null | undefined,
  incoming: Partial<AshaVisitExtracted> | null | undefined,
): {
  extracted: AshaVisitExtracted;
  missingFields: AshaVisitFieldKey[];
  capturedFields: AshaVisitFieldKey[];
  filledFields: AshaVisitFieldKey[];
} {
  const prev: AshaVisitExtracted = {
    rchNumber: normalizeRchNumber(existing?.rchNumber),
    emergencyContactName: existing?.emergencyContactName?.trim() || null,
    emergencyContactPhone: normalizeVisitPhone(existing?.emergencyContactPhone)?.tenDigits ?? null,
    nearbyHospital: existing?.nearbyHospital?.trim() || null,
    gravida: normalizeGravida(existing?.gravida),
    rchType: null,
  };
  prev.rchType = prev.gravida !== null ? rchTypeFromGravida(prev.gravida) : null;

  const incRch = incoming?.rchNumber !== undefined ? normalizeRchNumber(incoming.rchNumber) : null;
  const incName = typeof incoming?.emergencyContactName === 'string' && incoming.emergencyContactName.trim()
    ? incoming.emergencyContactName.trim().slice(0, 80)
    : null;
  const incPhone = incoming?.emergencyContactPhone !== undefined
    ? (normalizeVisitPhone(incoming.emergencyContactPhone)?.tenDigits ?? null)
    : null;
  const incHospital = typeof incoming?.nearbyHospital === 'string' && incoming.nearbyHospital.trim()
    ? incoming.nearbyHospital.trim().slice(0, 120)
    : null;
  const incGravida = incoming?.gravida !== undefined ? normalizeGravida(incoming.gravida) : null;

  const extracted: AshaVisitExtracted = {
    rchNumber: incRch ?? prev.rchNumber,
    emergencyContactName: incName ?? prev.emergencyContactName,
    emergencyContactPhone: incPhone ?? prev.emergencyContactPhone,
    nearbyHospital: incHospital ?? prev.nearbyHospital,
    gravida: incGravida ?? prev.gravida,
    rchType: null,
  };
  extracted.rchType = extracted.gravida !== null ? rchTypeFromGravida(extracted.gravida) : null;

  const filledFields: AshaVisitFieldKey[] = [];
  if (incRch && incRch !== prev.rchNumber) filledFields.push('rchNumber');
  if (incPhone && incPhone !== prev.emergencyContactPhone) filledFields.push('emergencyContactPhone');
  if (incHospital && incHospital !== prev.nearbyHospital) filledFields.push('nearbyHospital');
  if (incGravida !== null && incGravida !== prev.gravida) filledFields.push('gravida');

  const capturedFields = ASHA_VISIT_REQUIRED_FIELDS.filter((k) => extracted[k] !== null);
  const missingFields = ASHA_VISIT_REQUIRED_FIELDS.filter((k) => extracted[k] === null);

  return { extracted, missingFields, capturedFields, filledFields };
}

/**
 * Deterministic regex fallback when Claude is unavailable or fails.
 * Extracts strict RCH digits, 10-digit phone, nearby hospital, and gravida ordinal cues without guessing.
 */
export function extractAshaVisitFallback(transcript: string): Partial<AshaVisitExtracted> {
  const ascii = unicodeDigitsToAscii(transcript);
  const out: Partial<AshaVisitExtracted> = {};

  // Look for explicit "RCH" tag first (e.g. "RCH 123456789012" or "RCH ID: 12345678")
  const rchMatch = ascii.match(/rch(?:\s*(?:id|number|no\.?))?[\s:=-]*([0-9][0-9\s-]{3,24})/i);
  if (rchMatch?.[1]) {
    const n = normalizeRchNumber(rchMatch[1]);
    if (n) out.rchNumber = n;
  }

  // Look for explicit "Phone" tag first (e.g. "Phone 9876543210" or "Phone number: +91 98765 43210")
  const phoneTagMatch = ascii.match(/(?:phone|mobile|contact)(?:\s*(?:number|no\.?))?[\s:=-]*(\+?91[\s-]?)?([0-9][0-9\s-]{8,15}[0-9])/i);
  if (phoneTagMatch) {
    const p = normalizeVisitPhone(`${phoneTagMatch[1] ?? ''}${phoneTagMatch[2] ?? ''}`);
    if (p && p.tenDigits !== out.rchNumber) {
      out.emergencyContactPhone = p.tenDigits;
    }
  }

  // Fallback: extract any 10-digit Indian phone number (distinct from RCH number)
  if (!out.emergencyContactPhone) {
    const phoneCandidates = ascii.match(/(?:\+?91[\s-]?)?[6-9][0-9\s-]{8,13}[0-9]/g) ?? [];
    for (const cand of phoneCandidates) {
      const p = normalizeVisitPhone(cand);
      if (p && p.tenDigits !== out.rchNumber) {
        out.emergencyContactPhone = p.tenDigits;
        break;
      }
    }
  }

  // If RCH wasn't labelled explicitly, look for a 6-16 digit sequence not matching the phone
  if (!out.rchNumber) {
    const numRuns = ascii.match(/[0-9]{6,16}/g) ?? [];
    for (const run of numRuns) {
      if (run !== out.emergencyContactPhone && run !== `91${out.emergencyContactPhone ?? ''}`) {
        out.rchNumber = run;
        break;
      }
    }
  }

  // Nearby hospital name across all 5 languages (captures phrase around hospital/PHC/CHC/GH keywords)
  const hospMatch =
    ascii.match(/(?:nearby\s+hospital|hospital|பக்கத்து\s*ஆஸ்பத்திரி|ஆஸ்பத்திரி|மருத்துவமனை|अस्पताल|हॉस्पिटल|ಆಸ್ಪತ್ರೆ)[\s:=-]+([^\n,.;।0-9]{2,60})/iu) ??
    ascii.match(/([^\n,.;।0-9]{2,50}?(?:hospital|phc|chc|gh|clinic|medical\s*centre|ஆஸ்பத்திரி|மருத்துவமனை|अस्पताल|हॉस्पिटल|ಆಸ್ಪತ್ರೆ))/iu);
  if (hospMatch?.[1]) {
    const cleaned = hospMatch[1].replace(/\s+/g, ' ').trim();
    if (cleaned.length >= 2) out.nearbyHospital = cleaned.slice(0, 120);
  }

  // Gravida cues across all 5 languages
  if (/(?:first\s+pregnancy|1st\s+pregnancy|pregnancy\s*(?:number\s*)?1|gravida\s*1|முதல்\s*கர்ப்பம்|पहली\s*प्रेग्नेंसी|पहिलं\s*गरोदरपण|ಮೊದಲ\s*ಬಸಿರು|ಮೊದಲನೇ)/iu.test(ascii)) {
    out.gravida = 1;
  } else if (/(?:second\s+pregnancy|2nd\s+pregnancy|pregnancy\s*(?:number\s*)?2|gravida\s*2|ரெண்டாவது|இரண்டாவது|दूसरी\s*प्रेग्नेंसी|दुसरं|ಎರಡನೇ)/iu.test(ascii)) {
    out.gravida = 2;
  } else if (/(?:third\s+pregnancy|3rd\s+pregnancy|pregnancy\s*(?:number\s*)?3|gravida\s*3|மூணாவது|மூன்றாவது|तीसरी\s*प्रेग्नेंसी|तिसरं|ಮೂರನೇ)/iu.test(ascii)) {
    out.gravida = 3;
  } else if (/(?:fourth\s+pregnancy|4th\s+pregnancy|pregnancy\s*(?:number\s*)?4|gravida\s*4|நாலாவது|நான்காவது|चौथी\s*प्रेग्नेंसी|चौथं|ನಾಲ್ಕನೇ)/iu.test(ascii)) {
    out.gravida = 4;
  } else {
    const pregNum = ascii.match(/(?:pregnancy\s*(?:number|no\.?)?|gravida|கர்ப்பம்|प्रेग्नेंसी|गरोदरपण|ಬಸಿರು)[\s:=-]*([1-9])/iu);
    if (pregNum?.[1]) out.gravida = Number.parseInt(pregNum[1], 10);
  }

  return out;
}
