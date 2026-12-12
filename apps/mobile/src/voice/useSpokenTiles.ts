import type { LangCode } from '@janani/shared';
import { useCallback, useEffect, useState } from 'react';

import { say, sayAll, stopSpeaking } from './player';

/**
 * Answer tiles that read themselves out: after the question, each tile's label is spoken in
 * turn while that tile is highlighted, so a mother who cannot read knows which picture is which.
 * Tapping a tile speaks just that one.
 */
export function useSpokenTiles(ids: readonly string[], lang: LangCode, opts: { intro?: string; autoplay?: boolean } = {}) {
  const [active, setActive] = useState(-1);
  const key = ids.join('|');

  const playAll = useCallback(() => {
    const seq = opts.intro ? [opts.intro, ...ids] : [...ids];
    const offset = opts.intro ? 1 : 0;
    void sayAll(seq, lang, (i) => setActive(i < 0 ? -1 : i - offset));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, lang, opts.intro]);

  const speakOne = useCallback((i: number) => {
    setActive(i);
    void say(ids[i]!, lang).finally(() => setActive((a) => (a === i ? -1 : a)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, lang]);

  useEffect(() => {
    if (opts.autoplay !== false) playAll();
    return () => stopSpeaking();
  }, [playAll, opts.autoplay]);

  return { active, playAll, speakOne };
}
