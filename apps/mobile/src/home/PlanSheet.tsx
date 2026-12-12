import { colors, LINES, space, type LangCode, type PlanItem } from '@janani/shared';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton, Field, lineText, Prompt, Tile, Tiles } from '@/ui/kit';
import { sayLines, stopSpeaking } from '@/voice/player';

/**
 * One birth-plan item: Janani asks, she taps a picture (or types). The answer is stored as a
 * line id where there is one ("plan.opt.transport.ambulance"), so her ASHA reads it in her own
 * language; typed answers are stored as typed.
 */
const OPTIONS: Record<PlanItem, { id: string; icon: string; pending?: boolean }[]> = {
  transport: [
    { id: 'plan.opt.transport.ambulance', icon: '🚑' }, { id: 'plan.opt.transport.auto', icon: '🚕' },
    { id: 'plan.opt.transport.bike', icon: '🏍️' }, { id: 'plan.opt.transport.neighbour', icon: '🚗' },
  ],
  companion: [
    { id: 'onb.relation.husband', icon: '👨' }, { id: 'onb.relation.mother', icon: '👩‍🦳' },
    { id: 'onb.relation.motherInLaw', icon: '👵' }, { id: 'onb.relation.other', icon: '🧑' },
  ],
  money: [
    { id: 'plan.opt.money.scheme', icon: '🏛️' }, { id: 'plan.opt.money.savings', icon: '🏺' }, { id: 'plan.opt.money.family', icon: '👪' },
  ],
  hospital: [
    { id: 'plan.opt.hospital.phc', icon: '🏥' }, { id: 'plan.opt.hospital.district', icon: '🏨' }, { id: 'plan.opt.hospital.private', icon: '🏩' },
  ],
  bloodDonor: [
    { id: 'plan.opt.donor.husband', icon: '👨' }, { id: 'plan.opt.donor.brother', icon: '🧔' },
    { id: 'plan.opt.donor.neighbour', icon: '🧑' }, { id: 'plan.opt.donor.later', icon: '⏳', pending: true },
  ],
};

/** A stored plan value as she should read it. */
export function planValueText(v: string | null, lang: LangCode): string | null {
  if (!v) return null;
  return LINES[v] ? lineText(v, lang) : v;
}

export function PlanSheet({ item, lang, onClose, onSave }: {
  item: PlanItem | null; lang: LangCode; onClose: () => void;
  onSave: (item: PlanItem, status: 'pending' | 'confirmed', value: string) => Promise<void>;
}) {
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTyping(false);
    setText('');
    if (item) void sayLines([{ id: `plan.${item}.ask` }, { id: `plan.${item}.help` }], lang);
    return () => stopSpeaking();
  }, [item, lang]);

  if (!item) return null;
  const save = async (status: 'pending' | 'confirmed', value: string) => {
    if (busy) return;
    setBusy(true);
    try { await onSave(item, status, value); } finally { setBusy(false); }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }}>
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }} keyboardShouldPersistTaps="handled">
          <Pressable onPress={onClose} style={{ alignSelf: 'flex-end' }} hitSlop={12} accessibilityRole="button" accessibilityLabel={lineText('ui.close', lang)}>
            <Text style={{ fontSize: 28, color: colors.textMuted }}>✕</Text>
          </Pressable>
          <Prompt text={`${lineText(`plan.${item}.ask`, lang)} ${lineText(`plan.${item}.help`, lang)}`}
            onReplay={() => void sayLines([{ id: `plan.${item}.ask` }, { id: `plan.${item}.help` }], lang)} />
          <Tiles columns={2}>
            {OPTIONS[item].map((o) => (
              <Tile key={o.id} icon={o.icon} label={lineText(o.id, lang)} onPress={() => void save(o.pending ? 'pending' : 'confirmed', o.id)} />
            ))}
          </Tiles>
          {typing ? (
            <View style={{ gap: space.sm }}>
              <Field value={text} onChangeText={setText} autoFocus maxLength={80} returnKeyType="done"
                onSubmitEditing={(e) => { const t = e.nativeEvent.text.trim(); if (t) void save('confirmed', t); }} />
              <BigButton label={lineText('ui.next', lang)} busy={busy} disabled={!text.trim()} onPress={() => void save('confirmed', text.trim())} />
            </View>
          ) : (
            <BigButton kind="quiet" label={lineText('ui.typeInstead', lang)} onPress={() => setTyping(true)} />
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
