# -*- coding: utf-8 -*-
"""
Generate the pre-recorded voice files with Google Text-to-Speech (gTTS, female voice).

    pip install gTTS
    python3 apps/web/scripts/generate-audio.py          # only new or changed phrases
    python3 apps/web/scripts/generate-audio.py --all    # regenerate everything

For every phrase in SPOKEN and every language it reads the text from src/i18n/<lang>.ts,
writes public/audio/<lang>/<key>.mp3 and records a hash of the text in
src/voice/audioManifest.ts. At runtime the app only plays a file whose hash matches the
text currently on screen, so a changed string falls back to browser speech until this
script is run again (and the audio test fails, as a reminder).
"""
import json
import re
import sys
import time
from pathlib import Path

from gtts import gTTS

ROOT = Path(__file__).resolve().parent.parent
I18N = ROOT / 'src' / 'i18n'
AUDIO = ROOT / 'public' / 'audio'
MANIFEST = ROOT / 'src' / 'voice' / 'audioManifest.ts'

LANGS = {
    'en': {'lang': 'en', 'tld': 'co.in'},  # Indian English
    'hi': {'lang': 'hi'},
    'mr': {'lang': 'mr'},
    'gu': {'lang': 'gu'},
    'ta': {'lang': 'ta'},
}

# Phrases spoken by the app, with the fixed parameters they are spoken with.
SPOKEN = {
    # Meet
    'meet.intro': {},
    # Onboarding questions, hints, confirmations and errors
    'flow.ask.name': {}, 'onb.ask.phone': {}, 'onb.ask.pregnancy': {}, 'flow.ask.transport': {},
    'onb.ask.companionName': {}, 'onb.ask.companionRelation': {}, 'onb.ask.companionPhone.generic': {},
    'flow.ask.money': {}, 'flow.ask.hospital': {}, 'flow.ask.bloodDonor': {}, 'onb.why.bloodDonor': {},
    'onb.ask.rchHave': {}, 'onb.ask.rchNumber': {}, 'onb.confirm.title': {}, 'onb.required': {},
    'onb.err.name': {}, 'onb.err.phone': {}, 'onb.err.weeks': {}, 'onb.err.yesno': {},
    'onb.err.rch': {}, 'onb.err.text': {},
    # Safety (fixed messages, never generated)
    'safety.dangerSigns': {'number': '108'}, 'flow.lowMood': {}, 'flow.medical': {},
    # SOS
    'sos.title': {}, 'sos.sub': {}, 'sos.sent.title': {}, 'sos.sent.sub': {},
    # Scripted talk
    'flow.greeting': {}, 'flow.ask.feelingNoName': {}, 'flow.ask.pregnancy': {}, 'flow.ask.companion': {},
    'flow.help.name': {}, 'flow.help.pregnancy': {}, 'flow.help.transport': {}, 'flow.help.companion': {},
    'flow.help.money': {}, 'flow.help.hospital': {}, 'flow.help.bloodDonor': {},
    'flow.saved': {}, 'flow.feelingThanks': {}, 'flow.notHeard': {}, 'flow.yesOrNo': {}, 'flow.askAgain': {},
    'flow.pendingAsha': {}, 'flow.moveOn': {}, 'flow.waiting': {}, 'flow.sosOffer': {},
    'flow.readbackNo': {}, 'flow.done': {},
    # Quick-pick option labels
    'onb.opt.transport.auto': {}, 'onb.opt.transport.bike': {},
    'onb.opt.transport.ambulance': {}, 'onb.opt.transport.neighbour': {}, 'onb.opt.transport.car': {},
    'onb.opt.relation.husband': {}, 'onb.opt.relation.mother': {}, 'onb.opt.relation.motherInLaw': {},
    'onb.opt.relation.sister': {}, 'onb.opt.relation.father': {},
    'onb.opt.money.jsy': {}, 'onb.opt.money.savings': {}, 'onb.opt.money.family': {}, 'onb.opt.money.bank': {},
    'onb.opt.hospital.district': {}, 'onb.opt.hospital.phc': {}, 'onb.opt.hospital.chc': {}, 'onb.opt.hospital.private': {},
    'onb.opt.donor.husband': {}, 'onb.opt.donor.brother': {}, 'onb.opt.donor.father': {},
    'onb.opt.donor.neighbour': {}, 'onb.opt.donor.arrange': {},
}

ENTRY = re.compile(r"""^\s*'([^']+)':\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"),?\s*$""", re.M)


def load(lang: str) -> dict:
    text = (I18N / f'{lang}.ts').read_text(encoding='utf-8')
    out = {}
    for m in ENTRY.finditer(text):
        raw = m.group(2) if m.group(2) is not None else m.group(3)
        out[m.group(1)] = re.sub(r"\\(.)", r"\1", raw)
    return out


def fnv1a(text: str) -> str:
    """32-bit FNV-1a over UTF-8 bytes. Must match textHash() in src/voice/audioHash.ts."""
    h = 0x811C9DC5
    for b in text.encode('utf-8'):
        h ^= b
        h = (h * 0x01000193) & 0xFFFFFFFF
    return format(h, '08x')


def render(template: str, params: dict) -> str:
    for k, v in params.items():
        template = template.replace('{' + k + '}', str(v))
    return template


def main() -> None:
    force = '--all' in sys.argv
    old = {}
    if MANIFEST.exists():
        m = re.search(r'=\s*(\{.*\})\s*;', MANIFEST.read_text(encoding='utf-8'), re.S)
        if m:
            old = json.loads(m.group(1))
    en = load('en')
    manifest = {}
    made = 0
    for lang, opts in LANGS.items():
        strings = load(lang)
        manifest[lang] = {}
        (AUDIO / lang).mkdir(parents=True, exist_ok=True)
        for key, params in SPOKEN.items():
            if key not in strings:  # t() falls back to English text, so use the English audio
                if lang != 'en' and key in en:
                    print(f'  {lang}: {key} not translated, skipped')
                continue
            text = render(strings[key], params)
            h = fnv1a(text)
            path = AUDIO / lang / f'{key}.mp3'
            if not force and old.get(lang, {}).get(key) == h and path.exists():
                manifest[lang][key] = h
                continue
            for attempt in range(4):
                try:
                    gTTS(text=text, slow=False, **opts).save(str(path))
                    break
                except Exception as e:  # network hiccup or rate limit
                    if attempt == 3:
                        raise
                    print(f'  retry {lang}/{key}: {e}')
                    time.sleep(3 * (attempt + 1))
            manifest[lang][key] = h
            made += 1
            print(f'  {lang}/{key}.mp3')
            time.sleep(0.3)
    body = json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True)
    MANIFEST.write_text(
        '// Generated by scripts/generate-audio.py. Do not edit by hand.\n'
        '// lang -> i18n key -> hash of the exact text recorded in public/audio/<lang>/<key>.mp3\n'
        f'export const AUDIO_MANIFEST: Record<string, Record<string, string>> = {body};\n',
        encoding='utf-8',
    )
    print(f'{made} files generated, manifest written to {MANIFEST.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
