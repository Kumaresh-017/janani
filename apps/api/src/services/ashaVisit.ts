import {
  ASHA_VISIT_FLOW, isLangCode, normalizeGravida, normalizeRchNumber, normalizeVisitPhone, rchTypeFromGravida,
  type LangCode, type RchType,
} from '@janani/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from '../lib/errors.js';
import type { Claude } from './claude.js';
import type { ElevenLabsClient } from './elevenlabs.js';

export type VisitI18nMap = {
  nearbyHospital?: Partial<Record<LangCode, string>>;
  emergencyContactName?: Partial<Record<LangCode, string>>;
};

export type VerifyVisitInput = {
  motherId: string;
  ashaId: string;
  ashaLang: LangCode;
  motherLang: LangCode;
  existingFacts: Record<string, unknown> | null;
  rchNumber: string;
  emergencyContactName?: string | null;
  emergencyContactPhone: string;
  nearbyHospital: string;
  gravida: number;
  noteText?: string;
};

export type VerifyVisitResult = {
  rchNumber: string;
  rchType: RchType;
  gravida: number;
  emergencyContactName: string;
  emergencyContactPhone: string;
  nearbyHospital: string;
  motherEmergencyContactName: string;
  motherNearbyHospital: string;
  visitI18n: VisitI18nMap;
};

type TranslateDeps = {
  voice: Pick<ElevenLabsClient, 'translate'>;
  claude: Pick<Claude, 'translate'> | null;
  warn?: (msg: string, meta?: Record<string, unknown>) => void;
};

/**
 * Translates a free-text visit field (hospital name or emergency contact name) from the ASHA's
 * language into the mother's language using the primary translator, falling back to Claude, then original text.
 */
export async function translateVisitField(
  text: string,
  from: LangCode,
  to: LangCode,
  deps: TranslateDeps,
): Promise<string> {
  const clean = text.trim();
  if (!clean || from === to) return clean;
  try {
    const t = (await deps.voice.translate(clean, from, to)).trim();
    if (t) return t;
  } catch (err) {
    deps.warn?.('visit translate failed, trying claude fallback', { err: String(err).slice(0, 200), from, to });
  }
  if (deps.claude) {
    try {
      const t = (await deps.claude.translate(clean, from, to)).trim();
      if (t) return t;
    } catch (err) {
      deps.warn?.('claude visit translate failed, keeping original', { err: String(err).slice(0, 200), from, to });
    }
  }
  return clean;
}

/**
 * Resolves a localized visit field (`nearbyHospital` or `emergencyContactName`) from `mothers.facts.visitI18n`.
 */
export function resolveLocalizedVisitValue(
  facts: Record<string, unknown> | null | undefined,
  field: 'nearbyHospital' | 'emergencyContactName',
  lang: string,
  fallback: string | null,
): string | null {
  const i18n = facts?.visitI18n as VisitI18nMap | undefined;
  const map = i18n?.[field];
  if (map && isLangCode(lang) && typeof map[lang] === 'string' && map[lang]!.trim()) {
    return map[lang]!.trim();
  }
  return fallback;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ok(res: { data: unknown; error: { message: string } | null }): any {
  if (res.error) throw new HttpError(502, 'db_error', res.error.message);
  return res.data;
}

/**
 * Normalizes, translates cross-language fields, and persists an ASHA first-visit verification
 * across `birth_plan`, `emergency_contacts`, `visits`, and `mothers` (updated last so a partial
 * failure never marks the mother verified prematurely).
 */
export async function persistVerifiedVisit(
  db: SupabaseClient,
  deps: TranslateDeps,
  input: VerifyVisitInput,
): Promise<VerifyVisitResult> {
  const rchNumber = normalizeRchNumber(input.rchNumber);
  if (!rchNumber) throw new HttpError(400, 'invalid_rch', 'RCH number must contain 4 to 20 digits');

  const phone = normalizeVisitPhone(input.emergencyContactPhone);
  if (!phone) throw new HttpError(400, 'invalid_phone', 'Emergency contact phone must be 10 digits');

  const gravida = normalizeGravida(input.gravida);
  if (gravida === null) throw new HttpError(400, 'invalid_gravida', 'Gravida must be an integer >= 1');

  const rchType = rchTypeFromGravida(gravida);
  const ashaHospital = input.nearbyHospital.trim();
  if (!ashaHospital) throw new HttpError(400, 'invalid_hospital', 'Nearby hospital is required');

  const contactLabels = ASHA_VISIT_FLOW.fields.emergencyContactName.labels;
  const rawContactName = input.emergencyContactName?.trim() || '';
  const ashaContactName = rawContactName || contactLabels[input.ashaLang] || contactLabels.en || 'Immediate contact';

  const [motherHospital, motherContactName] = await Promise.all([
    translateVisitField(ashaHospital, input.ashaLang, input.motherLang, deps),
    rawContactName
      ? translateVisitField(rawContactName, input.ashaLang, input.motherLang, deps)
      : Promise.resolve(contactLabels[input.motherLang] || contactLabels.en || 'Immediate contact'),
  ]);

  const prevI18n = (input.existingFacts?.visitI18n ?? {}) as VisitI18nMap;
  const visitI18n: VisitI18nMap = {
    nearbyHospital: {
      ...(prevI18n.nearbyHospital ?? {}),
      [input.ashaLang]: ashaHospital,
      [input.motherLang]: motherHospital,
    },
    emergencyContactName: {
      ...(prevI18n.emergencyContactName ?? {}),
      [input.ashaLang]: ashaContactName,
      [input.motherLang]: motherContactName,
    },
  };

  const nowIso = new Date().toISOString();

  // 1. Birth plan: hospital confirmed (mother's language for mother-facing default)
  ok(
    await db.from('birth_plan').upsert({
      mother_id: input.motherId,
      item: 'hospital',
      status: 'confirmed',
      value: motherHospital,
      updated_at: nowIso,
    }),
  );

  // 2. Emergency contact: upsert priority-1 contact (mother's language name + E.164 phone)
  const existingPrimary = ok(
    await db
      .from('emergency_contacts')
      .select('id')
      .eq('mother_id', input.motherId)
      .eq('priority', 1)
      .limit(1)
      .maybeSingle(),
  ) as { id: string } | null;

  if (existingPrimary?.id) {
    ok(
      await db
        .from('emergency_contacts')
        .update({ name: motherContactName, phone: phone.e164 })
        .eq('id', existingPrimary.id),
    );
  } else {
    ok(
      await db.from('emergency_contacts').insert({
        mother_id: input.motherId,
        name: motherContactName,
        phone: phone.e164,
        priority: 1,
      }),
    );
  }

  // 3. Visit log entry with structured summary and translations
  const summaryText =
    `Verified first visit: RCH ${rchNumber} (${rchType}), gravida ${gravida}, ` +
    `contact ${ashaContactName} (${phone.e164}), hospital ${ashaHospital}.`;
  ok(
    await db.from('visits').insert({
      mother_id: input.motherId,
      asha_id: input.ashaId,
      note_text: input.noteText?.trim() || summaryText,
      summary: {
        text: summaryText,
        extracted: {
          rchNumber,
          rchType,
          gravida,
          emergencyContactName: ashaContactName,
          emergencyContactPhone: phone.e164,
          nearbyHospital: ashaHospital,
        },
        translations: visitI18n,
      },
    }),
  );

  // 4. Update mothers last so partial failures never mark a mother verified prematurely
  const nextFacts = {
    ...(input.existingFacts ?? {}),
    rchType,
    visitI18n,
  };
  ok(
    await db
      .from('mothers')
      .update({
        rch_number: rchNumber,
        rch_status: 'registered',
        gravida,
        edd_verified: true,
        status: 'verified',
        facts: nextFacts,
      })
      .eq('id', input.motherId),
  );

  return {
    rchNumber,
    rchType,
    gravida,
    emergencyContactName: ashaContactName,
    emergencyContactPhone: phone.e164,
    nearbyHospital: ashaHospital,
    motherEmergencyContactName: motherContactName,
    motherNearbyHospital: motherHospital,
    visitI18n,
  };
}
