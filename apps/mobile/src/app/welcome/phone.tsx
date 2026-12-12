import { colors, normalizePhone } from '@janani/shared';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { api } from '@/lib/api';
import { logger } from '@/lib/log';
import { prefs } from '@/lib/prefs';
import { useLang } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useAsk } from '@/onboarding/useAsk';
import { BigButton, Field, lineText, Prompt, s, Screen } from '@/ui/kit';
import { say } from '@/voice/player';
import { detectPhoneNumber } from '../../../modules/phone-hint';

/**
 * Phone login (docs §1 ONB-02):
 *  - Auto-detects the device's SIM phone number and pre-fills the input.
 *  - When the user confirms, registers/signs in directly (skipping SMS OTP for now)
 *    with a genuine Supabase JWT + RLS session.
 */
export default function PhoneScreen() {
  const lang = useLang();
  const [digits, setDigits] = useState(() => (prefs.phone() ?? '').replace(/^\+91/, ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const triedHint = useRef(false);
  const q = useAsk({ lang, lines: [{ id: 'login.phone' }] });

  // Auto-detect SIM phone number and pre-fill so the user just confirms.
  useEffect(() => {
    if (triedHint.current || digits) return;
    triedHint.current = true;
    void (async () => {
      const detected = await detectPhoneNumber();
      const d = detected ? normalizePhone(detected) : null;
      if (d) setDigits(d);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Return passes the field's own text: state can still be a keystroke behind when she presses it.
  async function confirm(value = digits) {
    const d = normalizePhone(value);
    if (!d) { setError(lineText('onb.err.phone', lang)); return; }
    if (!supabase) { setError(lineText('common.tryAgain', lang)); logger.warn('app', 'login not configured (EXPO_PUBLIC_SUPABASE_URL)'); return; }
    setBusy(true); setError(null);
    try {
      const { access_token, refresh_token } = await api.directLogin(`+91${d}`);
      const { error: e } = await supabase.auth.setSession({ access_token, refresh_token });
      if (e) throw e;
      logger.info('app', 'logged in');
      prefs.setPhone(null);
      router.replace('/');
    } catch (e) {
      logger.warn('app', 'direct login failed', { error: String(e) });
      setError(lineText('common.tryAgain', lang));
      void say('common.tryAgain', lang);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen footer={<BigButton label={lineText('ui.next', lang)} icon="➜" onPress={() => void confirm()} busy={busy} disabled={!normalizePhone(digits)} />}>
      <Prompt text={lineText('login.phone', lang)} mood={q.speaking ? 'speaking' : 'idle'} onReplay={q.replay} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ fontSize: 24, fontWeight: '700', color: colors.navy }}>+91</Text>
        <Field big style={{ flex: 1 }} value={digits} onChangeText={(t) => { setDigits(t.replace(/[^\d ]/g, '').slice(0, 12)); setError(null); }} keyboardType="phone-pad"
          textContentType="telephoneNumber" autoComplete="tel" placeholder="98765 43210" autoFocus testID="phone" onSubmitEditing={(e) => void confirm(e.nativeEvent.text)} />
      </View>
      {error ? <Text style={[s.heard, { color: colors.redText }]}>{error}</Text> : null}
    </Screen>
  );
}
