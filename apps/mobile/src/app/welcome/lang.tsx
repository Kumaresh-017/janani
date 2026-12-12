import { LANG_CODES, LANGS, nearestState, welcomeLangs, type LangCode, type StateCode } from '@janani/shared';
import { getLocales } from 'expo-localization';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text } from 'react-native';

import { env } from '@/lib/env';
import { logger } from '@/lib/log';
import { prefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import { lineText, Prompt, s, Screen, Tile, Tiles } from '@/ui/kit';
import { say, sayTile, sayTiles, stopSpeaking } from '@/voice/player';

/**
 * First screen. Tiles are ordered by where she is: a location the phone already has (we never
 * ask for location before she has chosen a language), else the demo state, then the phone's
 * language, Hindi and English. Each tile says its own name. "More" shows all 22.
 */
export default function LanguageScreen() {
  const { setLang } = useSession();
  const phoneLang = getLocales()[0]?.languageCode ?? null;
  const [state, setState] = useState<StateCode | null>((env.demoState as StateCode) || null);
  const [more, setMore] = useState(false);
  const [active, setActive] = useState(-1);
  const [chosen, setChosen] = useState<LangCode | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        const g = perm.granted ? perm : await Location.requestForegroundPermissionsAsync();
        if (!g.granted) return;
        const pos = await Location.getLastKnownPositionAsync({ maxAge: 7 * 24 * 3600_000 })
          ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
        const st = pos && nearestState(pos.coords.latitude, pos.coords.longitude);
        if (st) { logger.info('app', 'language tiles from location', { state: st }); setState(st); }
      } catch { /* no location: keep the default order */ }
    })();
  }, []);

  const suggested = useMemo(() => welcomeLangs(state, phoneLang), [state, phoneLang]);
  const tiles = more ? [...suggested, ...LANG_CODES.filter((c) => !suggested.includes(c))] : suggested;
  const top = suggested[0]!;

  useEffect(() => {
    if (more) return;
    void sayTiles('lang.ask', top, suggested, setActive);
    return () => stopSpeaking();
  }, [top, suggested, more]);

  async function choose(code: LangCode) {
    setChosen(code);
    setActive(-1);
    await sayTile(code);
    await say('lang.chosen', code);
    setLang(code);
    router.replace(prefs.consent() ? '/welcome/phone' : '/welcome/consent');
  }

  return (
    <Screen>
      <Prompt text={lineText('lang.ask', chosen ?? top)} mood="welcoming" onReplay={() => void sayTiles('lang.ask', top, suggested, setActive)} />
      <Tiles columns={2}>
        {tiles.map((code, i) => (
          <Tile key={code} testID={`lang-${code}`} label={LANGS[code].native} sub={LANGS[code].english}
            active={!more && active === i} selected={chosen === code} onPress={() => void choose(code)} />
        ))}
        {!more ? <Tile key="more" label={lineText('lang.more', top)} sub="More languages" icon="＋" onPress={() => { stopSpeaking(); setMore(true); void say('lang.more', top); }} /> : null}
      </Tiles>
      {more ? <Text style={s.heard}>{LANG_CODES.length - 1} Indian languages + English</Text> : null}
    </Screen>
  );
}
