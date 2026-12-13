import { colors, headingFont, LANG_CODES, LANGS, radius, scriptFontStyle, space, t, type LangCode } from '@janani/shared';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { formatHeaderDate } from '@/asha/risk';
import { FlaticonIcon } from '@/ui/FlaticonIcon';

export const HARDCODED_ASHA = {
  name: 'Selvi',
  area: 'Koramangala · Bengaluru',
  block: 'Bengaluru Urban',
} as const;

export function AshaHeader({
  title,
  area = HARDCODED_ASHA.area,
  lang,
  onOpenLangPicker,
  onBack,
}: {
  title: string;
  area?: string;
  lang: LangCode;
  onOpenLangPicker: () => void;
  onBack?: () => void;
}) {
  const font = scriptFontStyle(lang);
  return (
    <View style={st.header}>
      <View style={st.top}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={t('asha.dash.back', undefined, lang)}
            style={({ pressed }) => [st.backBtn, pressed && { opacity: 0.75 }]}
          >
            <FlaticonIcon name="angle-left" size={16} color={colors.white} />
            <Text style={[st.backText, font]}>{t('asha.dash.back', undefined, lang)}</Text>
          </Pressable>
        ) : (
          <View style={st.logoRow}>
            <Text style={st.logo}>
              Janani<Text style={st.logoDot}>.</Text> ASHA
            </Text>
          </View>
        )}
        <Pressable
          onPress={onOpenLangPicker}
          accessibilityRole="button"
          accessibilityLabel={t('asha.dash.selectLang', undefined, lang)}
          style={({ pressed }) => [st.langBtn, pressed && { opacity: 0.75 }]}
        >
          <FlaticonIcon name="globe" size={14} color={colors.white} />
          <Text style={st.langText}>{LANGS[lang].native}</Text>
        </Pressable>
      </View>
      <Text style={[st.title, font]} numberOfLines={2}>
        {title}
      </Text>
      <Text style={[st.sub, font]} numberOfLines={1}>
        {formatHeaderDate(lang)}
      </Text>
    </View>
  );
}

export function LanguagePickerModal({
  visible,
  current,
  onSelect,
  onClose,
}: {
  visible: boolean;
  current: LangCode;
  onSelect: (code: LangCode) => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={st.backdrop} onPress={onClose}>
        <Pressable style={st.modal} onPress={(e) => e.stopPropagation()}>
          <View style={st.modalHead}>
            <Text style={st.modalTitle}>{t('asha.dash.selectLang', undefined, current)}</Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('asha.dash.cancel', undefined, current)}>
              <FlaticonIcon name="cross-small" size={20} color={colors.textMuted} />
            </Pressable>
          </View>
          {LANG_CODES.map((code) => {
            const meta = LANGS[code];
            const active = code === current;
            return (
              <Pressable
                key={code}
                onPress={() => {
                  onSelect(code);
                  onClose();
                }}
                accessibilityRole="button"
                style={({ pressed }) => [
                  st.langRow,
                  active && st.langRowActive,
                  pressed && { opacity: 0.8 },
                ]}
              >
                <View>
                  <Text style={[st.langNative, active && { color: colors.greenText }]}>{meta.native}</Text>
                  <Text style={st.langEng}>{meta.english}</Text>
                </View>
                {active ? <FlaticonIcon name="check-circle" size={20} color={colors.green} /> : null}
              </Pressable>
            );
          })}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const st = StyleSheet.create({
  header: {
    backgroundColor: colors.navy,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 22,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  top: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingRight: 8,
  },
  backText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '700',
  },
  logo: {
    fontFamily: headingFont,
    fontWeight: '700',
    fontSize: 20,
    color: colors.white,
  },
  logoDot: {
    color: colors.saffron,
  },
  langBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  langText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '600',
  },
  title: {
    fontFamily: headingFont,
    fontSize: 24,
    fontWeight: '700',
    color: colors.white,
    marginTop: 12,
  },
  sub: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 13,
    marginTop: 2,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(12,45,85,0.45)',
    justifyContent: 'center',
    padding: space.xl,
  },
  modal: {
    backgroundColor: colors.white,
    borderRadius: radius.card,
    padding: space.lg,
    gap: space.sm,
  },
  modalHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: space.xs,
  },
  modalTitle: {
    fontFamily: headingFont,
    fontSize: 19,
    fontWeight: '700',
    color: colors.navy,
  },
  langRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.sand,
    backgroundColor: colors.white,
  },
  langRowActive: {
    backgroundColor: colors.greenLight,
    borderColor: colors.greenRing,
  },
  langNative: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.navy,
  },
  langEng: {
    fontSize: 12,
    color: colors.textMuted,
  },
});
