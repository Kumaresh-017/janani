import {
  colors, gravidaOrdinalLabel, radius, rchTypeFromGravida, rchTypeLabel, resolveAshaVisitLine,
  scriptFontStyle, shadow, space, t, visitFieldLabel, type LangCode,
} from '@janani/shared';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { classifyRisk, daysSince, formatShortDate, RISK_PALETTE } from '@/asha/risk';
import type { AshaMotherSummary } from '@/lib/api';
import { call } from '@/lib/telephony';
import { FlaticonIcon, type FlaticonName } from '@/ui/FlaticonIcon';

const RISK_ICON: Record<'red' | 'amber' | 'green', FlaticonName> = {
  red: 'exclamation',
  amber: 'flag',
  green: 'check',
};

export function MotherCard({
  mother,
  lang,
  onPress,
  onChat,
  unreadCount = 0,
}: {
  mother: AshaMotherSummary;
  lang: LangCode;
  onPress: () => void;
  onChat?: () => void;
  unreadCount?: number;
}) {
  const font = scriptFontStyle(lang);
  const risk = classifyRisk(mother, lang);
  const pal = RISK_PALETTE[risk.level];
  const weeks = mother.weeks ?? (mother.month ? Math.round(mother.month * 4.3) : 0);
  const pct = Math.max(5, Math.min(100, Math.round((weeks / 40) * 100)));
  const talkDays = daysSince(mother.lastTalkAt);
  const talkLabel =
    talkDays === null
      ? t('asha.dash.notShared', undefined, lang)
      : talkDays === 0
        ? t('asha.dash.today', undefined, lang)
        : `${talkDays}d`;
  const initial = (mother.name ?? '?').trim().slice(0, 1).toUpperCase();
  const isVerified = mother.status === 'verified';
  const statusLabel =
    resolveAshaVisitLine(isVerified ? 'visit.status.verified' : 'visit.status.pending', lang)?.text ??
    (isVerified ? 'Verified' : 'Pending ASHA visit');
  const rchType = mother.rchType ?? (mother.rchNumber && mother.gravida ? rchTypeFromGravida(mother.gravida) : null);
  const pregOrder = mother.gravida ? gravidaOrdinalLabel(mother.gravida, lang) : null;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        st.card,
        { borderLeftColor: pal.accent },
        pressed && { opacity: 0.92 },
      ]}
    >
      <View style={st.avatar}>
        <Text style={st.avatarText}>{initial}</Text>
      </View>

      <View style={st.mid}>
        <Text style={[st.name, font]} numberOfLines={1}>
          {mother.name ?? '—'}
          <Text style={st.meta}>
            {mother.age ? ` · ${mother.age}` : ''}
            {mother.village ? ` · ${mother.village}` : ''}
          </Text>
        </Text>

        <Text style={[st.sub, font]} numberOfLines={1}>
          {mother.month ? `${mother.month} ${t('asha.dash.month', undefined, lang)}` : '—'}
          {' · '}
          {t('asha.dash.due', undefined, lang)} {formatShortDate(mother.edd, lang)}
        </Text>

        <View style={st.barTrack}>
          <View style={[st.barFill, { width: `${pct}%` }]} />
        </View>

        <View style={st.chips}>
          <View style={[st.chip, { backgroundColor: isVerified ? colors.greenLight : colors.amberLight }]}>
            <FlaticonIcon name={isVerified ? 'check' : 'time-quarter-past'} size={11} color={isVerified ? colors.greenText : colors.amberText} />
            <Text style={[st.chipText, { color: isVerified ? colors.greenText : colors.amberText }]}>
              {statusLabel}
            </Text>
          </View>

          <View style={[st.chip, { backgroundColor: pal.chipBg }]}>
            <FlaticonIcon name={RISK_ICON[risk.level]} size={11} color={pal.chipText} />
            <Text style={[st.chipText, { color: pal.chipText }]}>
              {t(`asha.dash.${risk.level}`, undefined, lang)}
            </Text>
          </View>

          {mother.rchNumber ? (
            <View style={[st.chip, { backgroundColor: colors.greenLight }]}>
              <Text style={[st.chipText, { color: colors.greenText }]}>
                {visitFieldLabel('rchNumber', lang)}: {mother.rchNumber}
                {rchType ? ` · ${rchTypeLabel(rchType, lang)}` : ''}
              </Text>
            </View>
          ) : mother.rchStatus === 'none' ? (
            <View style={[st.chip, { backgroundColor: colors.amberLight }]}>
              <Text style={[st.chipText, { color: colors.amberText }]}>
                {t('asha.dash.noRch', undefined, lang)}
              </Text>
            </View>
          ) : null}

          {pregOrder ? (
            <View style={[st.chip, { backgroundColor: colors.sand }]}>
              <Text style={[st.chipText, { color: colors.navy }]}>
                {visitFieldLabel('gravida', lang)}: {pregOrder}
              </Text>
            </View>
          ) : null}

          <View style={[st.chip, { backgroundColor: colors.sand }]}>
            <Text style={[st.chipText, { color: colors.navy }]}>
              {t('asha.dash.plan', undefined, lang)} {mother.planCount}/5
            </Text>
          </View>
        </View>

        {mother.nearbyHospital ? (
          <Text style={[st.sub, font]} numberOfLines={1}>
            🏥 {mother.nearbyHospital}
          </Text>
        ) : null}

        {mother.primaryContact ? (
          <View style={st.contactRow}>
            <Text style={[st.sub, font, { flex: 1 }]} numberOfLines={1}>
              {visitFieldLabel('emergencyContactPhone', lang)}: {mother.primaryContact.phone}
            </Text>
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                void call(mother.primaryContact!.phone);
              }}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`${t('asha.call', undefined, lang)} ${mother.primaryContact.phone}`}
              style={({ pressed }) => [st.miniCallBtn, pressed && { opacity: 0.75 }]}
            >
              <FlaticonIcon name="phone-call" size={12} color={colors.green} />
            </Pressable>
          </View>
        ) : null}

        <Text style={[st.why, font, { color: pal.chipText }]} numberOfLines={2}>
          {risk.reasons.join(' + ')}
        </Text>

        <Text style={[st.sub, font]} numberOfLines={1}>
          {t('asha.dash.lastTalk', undefined, lang)}: {talkLabel}
        </Text>
      </View>

      <View style={st.actions}>
        {onChat ? (
          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              onChat();
            }}
            accessibilityRole="button"
            accessibilityLabel={`${t('asha.dash.chat', undefined, lang)} ${mother.name ?? ''}`}
            hitSlop={6}
            style={({ pressed }) => [st.chatBtn, pressed && { opacity: 0.75 }]}
          >
            <FlaticonIcon name="comment" size={18} color={colors.navy} />
            {unreadCount > 0 ? (
              <View style={st.unreadBadge}>
                <Text style={st.unreadText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}

        {mother.phone ? (
          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              void call(mother.phone!);
            }}
            accessibilityRole="button"
            accessibilityLabel={`${t('asha.call', undefined, lang)} ${mother.name ?? ''}`}
            hitSlop={6}
            style={({ pressed }) => [st.callBtn, pressed && { opacity: 0.75 }]}
          >
            <FlaticonIcon name="phone-call" size={18} color={colors.green} />
          </Pressable>
        ) : null}
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.tile,
    padding: 14,
    marginBottom: space.md,
    borderLeftWidth: 5,
    flexDirection: 'row',
    gap: space.md,
    ...shadow.card,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarText: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.navy,
  },
  mid: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.navy,
  },
  meta: {
    fontSize: 13,
    fontWeight: '400',
    color: colors.textMuted,
  },
  sub: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 1,
  },
  barTrack: {
    height: 6,
    backgroundColor: colors.sand,
    borderRadius: 6,
    marginVertical: 7,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    backgroundColor: colors.saffron,
    borderRadius: 6,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginBottom: 4,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 20,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  why: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  miniCallBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.greenLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  chatBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.sand,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  unreadBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: colors.redFilled,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: '800',
  },
  callBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.greenLight,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
