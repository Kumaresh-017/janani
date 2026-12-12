/**
 * Text normalisation for rule matching.
 *
 * FIX (janani_old bug): the old version removed everything that was not \p{L}\p{N}\s,
 * which also removed Indic vowel signs and viramas (\p{M}). खाना (food) and खून (blood)
 * both became "ख न", and दूर (far) / दौरा (seizure) both became "द र".
 * Now we keep \p{M} and strip only punctuation, symbols and invisible format characters.
 */
export function normalise(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    // nukta (Devanagari ़, Kannada ಼): speech-to-text is inconsistent about it (तेज़ / तेज)
    .replace(/[़಼]/gu, '')
    // zero-width joiners and other format characters
    .replace(/\p{Cf}/gu, '')
    .replace(/[\p{P}\p{S}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Words that negate the phrase right after them ("no bleeding", "not bleeding"). */
const NEGATE_BEFORE = ['no', 'not', 'without', 'never', 'stopped'];
/** Words that negate the phrase right before them in SOV languages ("खून नहीं", "இரத்தம் இல்லை", "ರಕ್ತ ಇಲ್ಲ"). */
const NEGATE_AFTER = ['नहीं', 'नही', 'नाही', 'ना', 'இல்லை', 'ಇಲ್ಲ', 'ಬೇಡ', 'ಅಲ್ಲ', 'illa', 'illai', 'nahi', 'nahin'];

/**
 * Clause separators: commas, full stops, exclamation/question marks, semicolons, the
 * Devanagari danda (।) and newlines. Negation must never cross one of these: "No, bleeding
 * started" is two clauses, so "No" cannot negate "bleeding".
 */
const CLAUSE_SEP = /[,.!?;।\n]+/u;

/**
 * Whether `phrase` occurs in `text` as whole words, at least once without a negation word next to it.
 * Phrases that themselves contain a negation word ("हिल नहीं रहा") are never treated as negated.
 *
 * A phrase ending in `*` is a stem: its last word may carry any ending. Tamil and Marathi
 * glue endings onto words, so spoken "வீங்கிருக்கு" (has swollen) needs the stem "வீங்கி*".
 *
 * Text is split into clauses on punctuation BEFORE matching, so a negation in one clause
 * cannot reach a danger word in the next.
 */
export function containsPhrase(text: string, phrases: readonly string[]): boolean {
  return text.split(CLAUSE_SEP).some((clause) => clauseContainsPhrase(clause, phrases));
}

function clauseContainsPhrase(text: string, phrases: readonly string[]): boolean {
  const n = normalise(text);
  if (!n) return false;
  const tokens = n.split(' ');
  return phrases.some((p) => {
    const stem = p.trimEnd().endsWith('*');
    const np = normalise(stem ? p.trimEnd().slice(0, -1) : p);
    if (!np) return false;
    const re = new RegExp(`(?:^|\\s)${escapeRegExp(np)}${stem ? '\\S*' : ''}(?=\\s|$)`, 'gu');
    const phraseTokens = np.split(' ');
    const phraseHasNegation = phraseTokens.some((t) => NEGATE_BEFORE.includes(t) || NEGATE_AFTER.includes(t));
    let m: RegExpExecArray | null;
    while ((m = re.exec(n)) !== null) {
      if (phraseHasNegation) return true;
      const start = m.index + (m[0].startsWith(' ') ? 1 : 0);
      const before = n.slice(0, start).trim().split(' ').filter(Boolean);
      const startToken = before.length;
      const prev = tokens[startToken - 1];
      const next = tokens[startToken + phraseTokens.length];
      const negated = (prev !== undefined && NEGATE_BEFORE.includes(prev)) || (next !== undefined && NEGATE_AFTER.includes(next));
      if (!negated) return true;
    }
    return false;
  });
}
