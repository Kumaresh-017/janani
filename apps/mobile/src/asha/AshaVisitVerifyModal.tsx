import {
  ASHA_VISIT_REQUIRED_FIELDS, colors, emptyVisitExtract, gravidaOrdinalLabel, headingFont,
  LANGS, mergeVisitExtract, normalizeRchNumber, normalizeVisitPhone, radius, rchTypeFromGravida,
  rchTypeLabel, resolveAshaVisitLine, scriptFontStyle, shadow, space, t, visitFieldLabel,
  type AshaVisitExtracted, type AshaVisitFieldKey, type LangCode,
} from '@janani/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, type AshaMotherSummary } from '@/lib/api';
import { FlaticonIcon } from '@/ui/FlaticonIcon';
import { BigButton, Field, lineText, MicButton, Prompt, type Mood } from '@/ui/kit';
import { speakText, stopSpeaking } from '@/voice/player';
import { useLiveSpeech } from '@/voice/useLiveSpeech';

type FlowStep = 'capture_visit_details' | 'missing_detail_followup' | 'readback_confirm' | 'verified_done';

function flowLine(id: string, lang: LangCode, params?: Record<string, string | number>): string {
  return resolveAshaVisitLine(id, lang, params)?.text ?? id;
}

export function AshaVisitVerifyModal({
  visible,
  mother,
  lang,
  initialValues,
  onClose,
  onVerified,
  onToast,
}: {
  visible: boolean;
  mother: AshaMotherSummary;
  lang: LangCode;
  initialValues?: Partial<AshaVisitExtracted>;
  onClose: () => void;
  onVerified: () => void;
  onToast: (msg: string) => void;
}) {
  const font = scriptFontStyle(lang);
  const motherName = mother.name?.trim() || 'Mother';

  const [step, setStep] = useState<FlowStep>('capture_visit_details');
  const [promptText, setPromptText] = useState('');
  const [transcript, setTranscript] = useState('');
  const [noteLog, setNoteLog] = useState<string[]>([]);
  const [extracted, setExtracted] = useState<AshaVisitExtracted>(emptyVisitExtract);
  const [missingFields, setMissingFields] = useState<AshaVisitFieldKey[]>([...ASHA_VISIT_REQUIRED_FIELDS]);
  const [editingField, setEditingField] = useState<AshaVisitFieldKey | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);

  const stepRef = useRef<FlowStep>(step);
  stepRef.current = step;
  const extractedRef = useRef<AshaVisitExtracted>(extracted);
  extractedRef.current = extracted;
  const runIdRef = useRef(0);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const handleVoiceFinalRef = useRef<(text: string | null) => void>(() => {});

  // Manual stop: mic stays open continuously until the ASHA taps the mic button to stop.
  const speech = useLiveSpeech({
    locale: LANGS[lang].locale,
    manualStop: true,
    onPartial: (partial) => {
      setTranscript(partial);
    },
    onFinal: (finalText) => {
      handleVoiceFinalRef.current(finalText);
    },
  });

  const stopAll = useCallback(() => {
    runIdRef.current += 1;
    clearCloseTimer();
    stopSpeaking();
    speech.cancel();
  }, [clearCloseTimer, speech]);

  const speakAndListen = useCallback(
    async (text: string) => {
      const id = ++runIdRef.current;
      setPromptText(text);
      speech.cancel();
      await speakText(text, lang);
      if (runIdRef.current !== id) return;
      await speech.start();
    },
    [lang, speech],
  );

  const speakOnly = useCallback(
    async (text: string) => {
      const id = ++runIdRef.current;
      setPromptText(text);
      speech.cancel();
      await speakText(text, lang);
      if (runIdRef.current !== id) return;
    },
    [lang, speech],
  );

  const runReadback = useCallback(
    (data: AshaVisitExtracted) => {
      setStep('readback_confirm');
      setEditingField(null);
      setTranscript('');

      const rchType = data.rchType ?? (data.gravida ? rchTypeFromGravida(data.gravida) : 'new');
      const line = flowLine('visit.readback.confirm', lang, {
        rch_id: data.rchNumber ?? '',
        rch_type_label: rchTypeLabel(rchType, lang),
        contact_phone: data.emergencyContactPhone ?? '',
        hospital: data.nearbyHospital ?? '',
        pregnancy_order: data.gravida ? gravidaOrdinalLabel(data.gravida, lang) : '',
      });
      void speakOnly(line);
    },
    [lang, speakOnly],
  );

  const runMissingFollowup = useCallback(
    (data: AshaVisitExtracted, missing: AshaVisitFieldKey[]) => {
      setStep('missing_detail_followup');
      setTranscript('');

      const captured = ASHA_VISIT_REQUIRED_FIELDS.filter((k) => data[k] !== null);
      const capturedNames = captured.map((k) => visitFieldLabel(k, lang)).join(', ');
      const missingNames = missing.map((k) => visitFieldLabel(k, lang)).join(', ');
      const line = captured.length > 0
        ? flowLine('visit.missing.reask', lang, { captured_fields: capturedNames, missing_fields: missingNames })
        : flowLine('visit.prompt.reask', lang);
      void speakAndListen(line);
    },
    [lang, speakAndListen],
  );

  const saveAndVerify = useCallback(async () => {
    const data = extractedRef.current;
    const normRch = normalizeRchNumber(data.rchNumber);
    const normPhone = normalizeVisitPhone(data.emergencyContactPhone);
    if (!normRch || !normPhone || !data.nearbyHospital?.trim() || !data.gravida) {
      const merged = mergeVisitExtract(data, {});
      setMissingFields(merged.missingFields);
      runMissingFollowup(merged.extracted, merged.missingFields);
      return;
    }
    if (saving) return;
    stopAll();
    setSaving(true);
    try {
      await api.closer(mother.id, {
        kind: 'verify_visit',
        rchNumber: normRch,
        emergencyContactPhone: normPhone.tenDigits,
        nearbyHospital: data.nearbyHospital.trim(),
        gravida: data.gravida,
        noteText: noteLog.join('\n').trim() || undefined,
        ashaLang: lang,
      });
      setStep('verified_done');
      const doneText = flowLine('visit.verified.done', lang, { mother_name: motherName });
      setPromptText(doneText);
      const id = ++runIdRef.current;
      await speakText(doneText, lang);
      if (runIdRef.current !== id) return;
      closeTimerRef.current = setTimeout(() => {
        if (runIdRef.current !== id) return;
        onVerified();
        onClose();
      }, 2000);
    } catch {
      onToast(lineText('common.tryAgain', lang));
    } finally {
      setSaving(false);
    }
  }, [lang, mother.id, motherName, noteLog, onClose, onToast, onVerified, runMissingFollowup, saving, stopAll]);

  const extractTranscript = useCallback(
    async (text: string, mode: 'initial' | 'followup' | 'correction') => {
      const clean = text.trim();
      if (!clean) return;
      stopAll();
      setExtracting(true);
      setNoteLog((prev) => [...prev, clean]);
      try {
        const res = await api.ashaVisitExtract(mother.id, {
          transcript: clean,
          lang,
          mode,
          existing: extractedRef.current,
        });
        setExtracted(res.extracted);
        setMissingFields(res.missingFields);
        setTranscript('');

        if (res.missingFields.length === 0) {
          if (mode === 'followup' && res.filledFields.length > 0) {
            const filledSummary = res.filledFields.map((k) => visitFieldLabel(k, lang)).join(', ');
            const ack = flowLine('visit.missing.filled', lang, { filled_summary: filledSummary });
            const id = ++runIdRef.current;
            setPromptText(ack);
            await speakText(ack, lang);
            if (runIdRef.current !== id) return;
          }
          runReadback(res.extracted);
        } else {
          runMissingFollowup(res.extracted, res.missingFields);
        }
      } catch {
        onToast(lineText('common.tryAgain', lang));
      } finally {
        setExtracting(false);
      }
    },
    [lang, mother.id, onToast, runMissingFollowup, runReadback, stopAll],
  );

  // Triggered ONLY when the ASHA taps the mic button to stop listening.
  handleVoiceFinalRef.current = (finalText: string | null) => {
    const currentStep = stepRef.current;
    if (currentStep === 'verified_done' || !finalText) return;

    if (currentStep === 'capture_visit_details') {
      void extractTranscript(finalText, 'initial');
    } else if (currentStep === 'missing_detail_followup') {
      void extractTranscript(finalText, 'followup');
    } else if (currentStep === 'readback_confirm') {
      void extractTranscript(finalText, 'correction');
    }
  };

  // Initialize flow whenever modal opens
  useEffect(() => {
    if (!visible) {
      stopAll();
      return;
    }
    const mergedInit = mergeVisitExtract(initialValues, {});
    setExtracted(mergedInit.extracted);
    setMissingFields(mergedInit.missingFields);
    setTranscript('');
    setNoteLog([]);
    setEditingField(null);
    setExtracting(false);
    setSaving(false);
    setStep('capture_visit_details');

    const intro = flowLine('visit.prompt.intro', lang, { mother_name: motherName });
    void speakAndListen(intro);

    return () => {
      stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, mother.id, lang]);

  const handleMicPress = () => {
    // If listening, tapping stops the mic and submits captured transcript for extraction.
    if (speech.phase === 'listening') {
      void speech.start();
      return;
    }
    // If speaking or idle, tapping stops speech and starts manual listening.
    runIdRef.current += 1;
    stopSpeaking();
    void speech.start();
  };

  const updateInlineField = (field: AshaVisitFieldKey, rawValue: string | number) => {
    stopAll();
    setExtracted((prev) => {
      const next: AshaVisitExtracted = { ...prev };
      if (field === 'rchNumber') {
        const digits = String(rawValue).replace(/[^0-9]/g, '').slice(0, 20);
        next.rchNumber = digits || null;
      } else if (field === 'emergencyContactPhone') {
        const digits = String(rawValue).replace(/[^0-9]/g, '').slice(0, 12);
        next.emergencyContactPhone = digits || null;
      } else if (field === 'nearbyHospital') {
        next.nearbyHospital = String(rawValue) || null;
      } else if (field === 'gravida') {
        const g = typeof rawValue === 'number' ? rawValue : Number.parseInt(String(rawValue), 10);
        next.gravida = Number.isInteger(g) && g >= 1 ? g : null;
        next.rchType = next.gravida !== null ? rchTypeFromGravida(next.gravida) : null;
      }
      const checked = mergeVisitExtract(next, {});
      setMissingFields(checked.missingFields);
      if (stepRef.current === 'missing_detail_followup' && checked.missingFields.length === 0) {
        setStep('readback_confirm');
      }
      return next;
    });
  };

  const avatarMood: Mood =
    step === 'verified_done'
      ? 'happy'
      : extracting || saving
        ? 'thinking'
        : speech.phase === 'listening'
          ? 'listening'
          : 'speaking';

  const micLabel =
    extracting || saving
      ? t('asha.dash.extracting', undefined, lang)
      : speech.phase === 'listening'
        ? t('talk.listening', undefined, lang)
        : t('talk.tapSpeak', undefined, lang);

  const canSave =
    Boolean(normalizeRchNumber(extracted.rchNumber)) &&
    Boolean(normalizeVisitPhone(extracted.emergencyContactPhone)) &&
    Boolean(extracted.nearbyHospital?.trim()) &&
    extracted.gravida !== null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => { stopAll(); onClose(); }}>
      <SafeAreaView style={st.safe} edges={['top', 'bottom']}>
        <View style={st.header}>
          <Pressable
            onPress={() => {
              stopAll();
              onClose();
            }}
            hitSlop={12}
            accessibilityRole="button"
            style={st.backBtn}
          >
            <FlaticonIcon name="angle-left" size={16} color={colors.white} />
            <Text style={st.backText}>{t('asha.dash.back', undefined, lang)}</Text>
          </Pressable>
          <Text style={[st.headerTitle, font]} numberOfLines={1}>
            {t('asha.dash.addMeetingNotes', undefined, lang)} · {motherName}
          </Text>
        </View>

        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView contentContainerStyle={st.body} keyboardShouldPersistTaps="handled">
            <Prompt
              small
              mood={avatarMood}
              text={promptText}
              onReplay={() => {
                if (promptText) void speakText(promptText, lang);
              }}
            />

            {step !== 'verified_done' ? (
              <View style={st.voiceSection}>
                <MicButton
                  phase={extracting || saving ? 'thinking' : speech.phase}
                  level={speech.level}
                  onPress={handleMicPress}
                  label={micLabel}
                />

                <View style={st.transcriptBox}>
                  <Field
                    value={transcript}
                    onChangeText={(txt) => {
                      if (speech.phase === 'listening') speech.cancel();
                      stopSpeaking();
                      setTranscript(txt);
                    }}
                    placeholder={t('asha.dash.notePlaceholder', undefined, lang)}
                    multiline
                    style={st.transcriptInput}
                  />
                  {transcript.trim().length > 0 && speech.phase !== 'listening' && !extracting ? (
                    <BigButton
                      label={t('asha.dash.submitNote', undefined, lang)}
                      kind="secondary"
                      onPress={() =>
                        void extractTranscript(
                          transcript,
                          step === 'capture_visit_details'
                            ? 'initial'
                            : step === 'readback_confirm'
                              ? 'correction'
                              : 'followup',
                        )
                      }
                    />
                  ) : null}
                </View>
              </View>
            ) : (
              <View style={st.doneCard}>
                <View style={st.doneBadge}>
                  <FlaticonIcon name="check" size={24} color={colors.white} />
                </View>
                <Text style={[st.doneTitle, font]}>{flowLine('visit.status.verified', lang)}</Text>
              </View>
            )}

            {extracting ? (
              <View style={st.busyRow}>
                <ActivityIndicator color={colors.saffron} />
                <Text style={[st.busyText, font]}>{t('asha.dash.extracting', undefined, lang)}</Text>
              </View>
            ) : null}

            {/* 4 Editable Fields in exact order: 1. RCH, 2. Emergency contact number, 3. Nearby hospital, 4. Pregnancy number */}
            {step !== 'verified_done' ? (
              <View style={st.cardsWrap}>
                <Text style={[st.editHint, font]}>{t('asha.dash.tapToEdit', undefined, lang)}</Text>

                {/* 1. RCH ID + derived New/Existing badge */}
                <EditableFieldCard
                  label={visitFieldLabel('rchNumber', lang)}
                  value={extracted.rchNumber}
                  missing={missingFields.includes('rchNumber')}
                  editing={editingField === 'rchNumber'}
                  badge={
                    extracted.gravida
                      ? rchTypeLabel(extracted.rchType ?? rchTypeFromGravida(extracted.gravida), lang)
                      : null
                  }
                  lang={lang}
                  onTap={() => {
                    stopAll();
                    setEditingField(editingField === 'rchNumber' ? null : 'rchNumber');
                  }}
                >
                  <TextInput
                    value={extracted.rchNumber ?? ''}
                    onChangeText={(v) => updateInlineField('rchNumber', v)}
                    keyboardType="number-pad"
                    placeholder="123456789012"
                    placeholderTextColor={colors.textFaint}
                    style={[st.inlineInput, font]}
                    autoFocus
                  />
                </EditableFieldCard>

                {/* 2. Emergency Contact Number */}
                <EditableFieldCard
                  label={visitFieldLabel('emergencyContactPhone', lang)}
                  value={extracted.emergencyContactPhone}
                  missing={missingFields.includes('emergencyContactPhone')}
                  editing={editingField === 'emergencyContactPhone'}
                  lang={lang}
                  onTap={() => {
                    stopAll();
                    setEditingField(editingField === 'emergencyContactPhone' ? null : 'emergencyContactPhone');
                  }}
                >
                  <TextInput
                    value={extracted.emergencyContactPhone ?? ''}
                    onChangeText={(v) => updateInlineField('emergencyContactPhone', v)}
                    keyboardType="phone-pad"
                    placeholder="9876543210"
                    placeholderTextColor={colors.textFaint}
                    style={[st.inlineInput, font]}
                    autoFocus
                  />
                </EditableFieldCard>

                {/* 3. Nearby Hospital */}
                <EditableFieldCard
                  label={visitFieldLabel('nearbyHospital', lang)}
                  value={extracted.nearbyHospital}
                  missing={missingFields.includes('nearbyHospital')}
                  editing={editingField === 'nearbyHospital'}
                  lang={lang}
                  onTap={() => {
                    stopAll();
                    setEditingField(editingField === 'nearbyHospital' ? null : 'nearbyHospital');
                  }}
                >
                  <TextInput
                    value={extracted.nearbyHospital ?? ''}
                    onChangeText={(v) => updateInlineField('nearbyHospital', v)}
                    placeholder={visitFieldLabel('nearbyHospital', lang)}
                    placeholderTextColor={colors.textFaint}
                    style={[st.inlineInput, font]}
                    autoFocus
                  />
                </EditableFieldCard>

                {/* 4. Pregnancy Number (Gravida) */}
                <EditableFieldCard
                  label={visitFieldLabel('gravida', lang)}
                  value={extracted.gravida ? gravidaOrdinalLabel(extracted.gravida, lang) : null}
                  missing={missingFields.includes('gravida')}
                  editing={editingField === 'gravida'}
                  lang={lang}
                  onTap={() => {
                    stopAll();
                    setEditingField(editingField === 'gravida' ? null : 'gravida');
                  }}
                >
                  <View style={st.gravidaRow}>
                    {[1, 2, 3, 4, 5].map((g) => {
                      const active = extracted.gravida === g;
                      return (
                        <Pressable
                          key={g}
                          onPress={() => {
                            updateInlineField('gravida', g);
                            setEditingField(null);
                          }}
                          style={[st.gravidaPill, active && st.gravidaPillOn]}
                        >
                          <Text style={[st.gravidaPillText, font, active && { color: colors.white }]}>
                            {gravidaOrdinalLabel(g, lang)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </EditableFieldCard>
              </View>
            ) : null}
          </ScrollView>

          {/* Persistent Save button at the bottom */}
          {step !== 'verified_done' ? (
            <View style={st.footer}>
              <BigButton
                label={t('asha.dash.save', undefined, lang)}
                onPress={() => void saveAndVerify()}
                disabled={!canSave || saving || extracting}
                busy={saving}
              />
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function EditableFieldCard({
  label,
  value,
  missing,
  editing,
  badge,
  lang,
  onTap,
  children,
}: {
  label: string;
  value: string | null;
  missing: boolean;
  editing: boolean;
  badge?: string | null;
  lang: LangCode;
  onTap: () => void;
  children: React.ReactNode;
}) {
  const font = scriptFontStyle(lang);
  return (
    <Pressable
      onPress={onTap}
      accessibilityRole="button"
      style={[st.fieldCard, missing && st.fieldCardMissing, editing && st.fieldCardEditing]}
    >
      <View style={st.fieldHeader}>
        <Text style={[st.fieldLabel, font]}>{label}</Text>
        {badge ? (
          <View style={st.rchBadge}>
            <Text style={[st.rchBadgeText, font]}>{badge}</Text>
          </View>
        ) : null}
      </View>
      {editing ? (
        <View style={{ marginTop: 6 }}>{children}</View>
      ) : (
        <Text style={[st.fieldVal, font, !value && { color: colors.amberText }]}>
          {value || t('asha.dash.notShared', undefined, lang)}
        </Text>
      )}
    </Pressable>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  header: {
    backgroundColor: colors.navy,
    paddingHorizontal: space.lg,
    paddingVertical: 14,
    gap: 6,
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  backText: { color: colors.white, fontSize: 15, fontWeight: '600' },
  headerTitle: { fontFamily: headingFont, fontSize: 19, fontWeight: '700', color: colors.white },
  body: { padding: space.lg, gap: space.md, paddingBottom: 24 },
  footer: {
    backgroundColor: colors.white,
    paddingHorizontal: space.lg,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.sand,
  },
  voiceSection: { alignItems: 'center', gap: space.md },
  transcriptBox: { width: '100%', gap: space.sm },
  transcriptInput: { minHeight: 76, textAlignVertical: 'top' },
  cardsWrap: { gap: space.sm },
  editHint: { fontSize: 13, color: colors.textMuted, textAlign: 'center', marginBottom: 2 },
  fieldCard: {
    backgroundColor: colors.white,
    borderRadius: radius.tile,
    padding: 14,
    borderWidth: 1.5,
    borderColor: colors.sandDeep,
    ...shadow.card,
  },
  fieldCardMissing: {
    borderColor: colors.saffron,
    backgroundColor: colors.amberLight,
  },
  fieldCardEditing: {
    borderColor: colors.navy,
  },
  fieldHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  fieldLabel: { fontSize: 13, fontWeight: '700', color: colors.textMuted },
  fieldVal: { fontSize: 16, fontWeight: '700', color: colors.navy, marginTop: 4 },
  rchBadge: {
    backgroundColor: colors.greenLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  rchBadgeText: { fontSize: 11, fontWeight: '700', color: colors.greenText },
  inlineInput: {
    minHeight: 44,
    borderWidth: 1.5,
    borderColor: colors.sandDeep,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 16,
    color: colors.navy,
    backgroundColor: colors.cream,
  },
  gravidaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gravidaPill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.sand,
  },
  gravidaPillOn: { backgroundColor: colors.navy },
  gravidaPillText: { fontSize: 13, fontWeight: '700', color: colors.navy },
  busyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  busyText: { fontSize: 14, fontWeight: '600', color: colors.navy },
  doneCard: { alignItems: 'center', gap: space.sm, paddingVertical: space.lg },
  doneBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneTitle: { fontFamily: headingFont, fontSize: 20, fontWeight: '700', color: colors.greenText },
});
