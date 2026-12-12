# Handoff: Janani — voice-first pregnancy companion (mother app + ASHA dashboard)

## Overview
Janani is a voice-first web app for rural pregnant women in India. The mother talks to an animated avatar ("Janani", a caring elder sister) in her own language. Weekly conversations build a 5-point **birth plan** (transport, companion, money, hospital, blood donor), remind her of check-ups, and end with a fixed safety message. A red **SOS** alerts the ambulance (108), her family and her **ASHA** (village health worker). The ASHA uses an English dashboard that lists mothers (urgent first), plan status, alerts and voice-note summaries.

Build target: a **mobile-first web app** (works in a phone browser at 390px wide), started with one command via `docker compose up`, and fully usable **without any API keys** (see "Keyless mode").

## About the design files
The files in this bundle are **design references created in HTML** (a streaming "Design Component" format; open `Janani Prototype Tamil.dc.html` in a browser, `support.js` must sit next to it). They show the intended look, copy and behaviour. They are **not production code**. Recreate them in a real codebase. No codebase exists yet, so use the recommended stack below.

**Primary reference: `Janani Prototype Tamil.dc.html`** (Tamil). `Janani Prototype.dc.html` is the same flow in Hindi. `Janani Style Guide.dc.html` documents tokens, components and voice/tone.

## Fidelity
**High-fidelity.** Final colours, type, spacing, copy, avatar expressions and interaction timing. Recreate pixel-accurately. The phone frame, status bar and the dark side panel ("prototype flow" list) are **presentation chrome only** — don't build them; the app itself is the 390×798 content inside the frame.

## Recommended stack
- **Frontend:** React + Vite + TypeScript, Tailwind (or CSS modules). Mobile-first, max-width 480px centred on desktop.
- **Backend:** Node (Express/Fastify) + Postgres (or SQLite) in `docker-compose.yml`, seeded on start.
- **Speech-to-text:** Wispr Flow API when `WISPR_API_KEY` is set; otherwise the browser **Web Speech API** (`webkitSpeechRecognition`, `lang: 'ta-IN' | 'hi-IN' | 'mr-IN' | 'bn-IN'`).
- **Conversation:** Claude via server when `ANTHROPIC_API_KEY` is set; otherwise the **scripted engine** (fixed steps below).
- **Text-to-speech:** pre-recorded MP3s in `/audio` (provided); Bhashini when `BHASHINI_KEY` is set for dynamic lines; else `speechSynthesis`.
- `GET /api/status` → `{ai, stt, tts}` booleans; UI shows a small "AI mode off — add key" banner when false. Never commit keys (`.env.example` only).

## Screens / views
Mother app is **bilingual**: local language first (larger), English second in Muted Slate. Background Cream `#FFF7EE`. Body font Noto Sans Tamil (Mukta for Hindi/Marathi, Noto Sans Bengali for Bengali). Headings Baloo Thambi 2 (Baloo 2 for Hindi).

### 01 Splash
- Pill "JANANI CARE · ஜனனி சேவை" (12px 600, letter-spacing .08em, bg `#F6ECE0`, green dot `#237A23`).
- White 250px circle (inset ring 14px `#F7F1EA`, shadow `0 20px 50px rgba(12,45,85,.12)`) with stacked logo 128px wide.
- Animated green waveform (7 bars, 5px wide, gap 5, 26px tall, `jnWave` scaleY .3↔1, .8–1.2s staggered).
- Tagline EN 22px Baloo 600 navy; Tamil 17px 500 slate. Bottom hint "தொடவும் · Tap to continue".
- Soft radial washes: peach `#FFE6D2` top-left, mint `#E3F3DF` bottom-right.
- **Behaviour:** auto-advances to Language after 2.6s, or on tap.

### 02 Language
- Content vertically centred. Horizontal logo (mark 56px + wordmark 40px, gap 12).
- Avatar (84px, *welcoming*) + white speech bubble (radius 18 18 18 4): "எந்த மொழியில் பேச விரும்புகிறீர்கள்?" / "Which language would you like to speak in?" + "◀) மீண்டும் கேளுங்கள் · Play again" (tap bubble replays).
- 2×2 tiles (radius 22, min-height 118, border 2px): native name 26px (हिन्दी, मराठी, বাংলা, தமிழ்), English name 13px, bottom row icon + "கேளுங்கள் · Listen" or check + "Selected". Selected: bg `#E3F3DF`, border `#2E8B2E`. Default selected: Tamil.
- Secondary "English" outline button; primary green pill "தொடரவும் · Continue" (58px).
- **Audio:** plays `lang_01.mp3` on enter; avatar gets the speaking ring while playing.

### 03 Meet Janani
- Top row: pill "Janani · ஜனனி", language chip "தமிழ் / EN".
- Avatar 220px (*welcoming* → *idle* after 2.6s; *speaking* while audio plays) with badge "✓ உங்கள் அன்பு அக்கா · Your care sister" overlapping bottom.
- H1 "வணக்கம்! நான் ஜனனி." (26px Baloo 700) / "Vanakkam! I am Janani." (green). Description 15px.
- Bottom: 84px green mic button (halo `0 0 0 12px rgba(35,122,35,.12)`) → starts onboarding. "பேசத் தொடங்குங்கள் · Tap and speak". Chip "◀) குரலில் கேளுங்கள் · Listen" replays `meet_01.mp3`.

### 04 Voice onboarding & 06 Weekly talk (shared conversation screen)
- Header: round back button (40px, white), centred title/subtitle ("ஜனனியைச் சந்தியுங்கள் / Getting to know you" or "வாராந்திர உரையாடல் / Week 31 · Weekly talk"), orange chip button with phone icon "அழைப்பு" (bg `#FFF0E0`, border `#F6C48E`, text `#9A4A00`) → Phone call mode.
- Avatar 190px with **state ring** + state pill ("பேசுகிறார் · Speaking" orange `#F08A1C`, "உங்கள் முறை · Your turn" green, "கேட்கிறார் · Listening" green, "யோசிக்கிறார் · Thinking" blue `#4C60D9`, "அவசரம் · Urgent" red).
- Captions: previous line (55% opacity, 14px) above current line (19px/1.45 600 navy, English 14px slate below), fade-rise in (`jnRise` .35s).
- Progress strip of pills: onboarding = profile fields (name, month, ASHA, contact, RCH) grey → green when captured; weekly talk = 5 plan items red `#FDE4E1/#B3261E` → green `#E3F3DF/#1E6B1E`.
- Bottom: hint "சொல்லுங்கள் · Say: “…”" + 80px mic (green when it's her turn with pulsing ring; grey `#A9B5A6` otherwise). Weekly talk also shows red underlined link "டெமோ: “இரத்தம் வருகிறது” · Demo a danger sign".
- Done state: (weekly talk) card "voice note sent to Selvi akka & Murugan" + green "முகப்புக்குச் செல்லவும் · Go to home".

### 07 Danger sign (overlay on conversation)
- Full overlay `#FFF1EE`; tag "ஆபத்து அறிகுறி · DANGER SIGN DETECTED"; avatar 150px *emergency* with red ring; title "ரேவதி, இது அவசரம். உடனே 108-ஐ அழையுங்கள்." (#7A1A14); danger-sign list card; red "108-ஐ அழையுங்கள் · Call 108" (`tel:108`); outline "SOS அனுப்பவும்" → SOS screen. Flags mother urgent on ASHA dashboard.

### 05 Home
- Greeting "வணக்கம், ரேவதி" + "வாரம் 31 · ஏழாவது மாதம்", logo top-right.
- Call card: avatar 72px (*idle*, *happy* after a completed call) + "இன்று நம் வாராந்திர உரையாடல் நாள்." + green "பேசத் தொடங்கு · Start talk" (mic icon).
- 2-col: navy countdown card (SVG ring r=42, stroke 9, orange progress 31/40, "9 வாரங்கள்", "Due 28 Jan 2027") and Birth-plan card ("3/5" or "4/5", 5 segment bars, red "மீதம்: …" list).
- Next check-up row (date tile "4 டிச"), RCH warning (amber).
- Floating SOS (66px red circle, 4px white border, bottom-right above nav). Bottom nav 82px: Home (fi-rr-home), Plan (fi-rr-clipboard-list), Call mode (fi-rr-phone-call); active = green.

### 08 Birth plan
- Avatar 80px (*encouraging*; *celebrating* when ≥4/5) + "என் பிரசவத் திட்டம்" / "My birth plan · N of 5 ready".
- 5 rows: icon tile 44px (ambulance, user, wallet, hospital, heart) — green when set, red when missing with red 2px border and "அடுத்த முறை கேட்பார் · Janani will ask next".
- Navy "திட்டத்தைக் கேளுங்கள் · Hear my plan", note about voice note to ASHA. SOS + nav as Home.

### 09 SOS
- Confirm: avatar 160 *emergency* (red ring), "பிரசவ வலி தொடங்கிவிட்டதா?", red 64px "ஆமாம், உதவி அனுப்பு · Yes, send help", "ரத்து · Cancel". Plays `sos_01.mp3`.
- Sent: avatar *supportive*, "பயப்படாதீர்கள், ரேவதி. உதவி வருகிறது." Steps list (each fades in): 108 dialler opened; SMS with location to Murugan & Kamala; GPS shared (Melur, Madurai); ASHA alert — shows waiting clock, then after ack "Selvi akka saw it, on her way". Red "Call 108" link. Plays `sos_02.mp3`.

### 10 Phone call mode
- Navy gradient `#0C2D55 → #071B35`, text-free. "ஜனனி அழைக்கிறார்", name, timer "02:14", avatar 190 alternating *speaking*/*listening* every 3s with matching ring, animated waveform. Buttons 68px: mute, speaker (translucent white), end (red → Home).

### 11 ASHA dashboard (English)
- Bg `#F6F3EE`. "ASHA · Melur" / "Selvi Raman", logo.
- Stats: Urgent (red), Need action (amber), Mothers (white).
- "MOTHERS · URGENT FIRST" list cards: initial avatar (red tint if urgent), name, "Week N · N weeks to go", "Plan N/5", alert tags. Sorted urgent first.
- Seed: Revathi (wk31, live from mother app), Priya (wk38, danger sign 12 min ago), Kavitha (wk24, needs a visit · low mood), Anitha (wk35, no transport, missed check-up), Meena (wk14, on track).

### 12 Mother detail (English)
- Back "All mothers"; name, "Week · village · Speaks Tamil", alert tags.
- Navy voice-note card: orange play/pause (plays `asha_note_01.mp3`), animated waveform while playing.
- Birth-plan rows (dot + item + value), call history, "Call mother" (tel:) and "Mark visited".

## Interactions & behavior
**Conversation engine** (scripted mode; the LLM version must follow the same flow and tone):
- Steps alternate `janani` lines (with expression) and `mother` answers. Full scripts are in the prototype's logic (`ONB`, `CALL` arrays) and in `Voiceover Script Tamil.md`.
- Janani line: set expression, push caption, play `audio/<clip>.mp3` (`onb_01..08`, `call_01..11`); advance 350ms after audio ends. If the clip is missing/blocked, fall back to `max(2400ms, chars×60ms)`.
- Mother turn: phase `await`, avatar *idle*, mic pulses, hint shows expected answer. On mic tap: phase `listening` (avatar *listening*), capture speech (Web Speech / Wispr) — in scripted demo play `user_NN.mp3` or wait 1300ms — then phase `thinking` (800ms) → next step.
- **Confirm-before-save:** values are saved only after the "சரியா? / right?" step gets a yes. Low-confidence (<0.6) → repeat back and ask again.
- Captured values update the progress strip immediately (red → green).
- **Danger keywords** (rule-based, never the LLM): e.g. Tamil "இரத்தம்", "வலிப்பு", "குழந்தை அசையவில்லை"; Hindi "खून", "दौरा", "बच्चा हिल नहीं रहा". Match → stop flow, overlay, play `user_danger` then `danger_01`, flag urgent.
- Silence 6s → "I couldn't hear you"; after 2 failures switch to yes/no; after 3 save and tell her the ASHA will call.
- Weekly talk completion sets `callDone` (home avatar → *happy*, ASHA sees "Today · Plan 4/5").
- SOS ack simulated 2.5s after send; in production the ASHA's "Acknowledge" sets it; re-alert after 5 min.

**Avatar motion** (use the 15 PNGs in `/avatar`; replace with animated WebP later, same names):
- Circle, white border (size/36, min 3px), peach `#FBEADB`, shadow `0 12px 30px rgba(12,45,85,.16)`.
- Expression change: remount image with `jnIn` (.5s, opacity 0→1, scale 1.05→1).
- Idle: `jnBreathe` 4.4s infinite (translateY −1.6%, scale 1.018, rotate −.7deg at 50%). Speaking: `jnTalk` 1s (small bob/tilt). transform-origin 50% 95%.
- Ring: two 3px borders, `jnPulse` 1.8s (scale 1→1.28, opacity .75→0), second delayed .9s. Colours: speak `#F08A1C`, listen `#2E8B2E`, think `#4C60D9`, alert `#D93B30`.

**Keyframes**
```css
@keyframes jnIn{from{opacity:0;transform:scale(1.05)}to{opacity:1;transform:none}}
@keyframes jnBreathe{0%,100%{transform:translateY(0) scale(1) rotate(0)}50%{transform:translateY(-1.6%) scale(1.018) rotate(-.7deg)}}
@keyframes jnTalk{0%,100%{transform:translateY(0) rotate(0)}25%{transform:translateY(-1.2%) rotate(.8deg)}75%{transform:translateY(.6%) rotate(-.6deg)}}
@keyframes jnPulse{0%{transform:scale(1);opacity:.75}100%{transform:scale(1.28);opacity:0}}
@keyframes jnWave{0%,100%{transform:scaleY(.3)}50%{transform:scaleY(1)}}
@keyframes jnRise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
```

**Audio:** one shared player; starting a new clip stops the previous one. Browsers block autoplay until first tap — the splash tap unlocks it.

## State management
- `screen`, `lang` ('ta' default), `conv` ('onb'|'call'), `stepIndex`, `phase` (speaking|await|listening|thinking|done|danger), `expr`, `messages[]`
- `profile` {name, month, asha, contact, rch}
- `plan` {transport, companion, money, hospital, donor} — seed: companion "மாமியார் கமலா", money "₹3,000 சேமிப்பு", hospital "GH மதுரை", transport/donor null
- `danger`, `dangerFlag`, `sos` ('confirm'|'sent'), `sosAck`, `callDone`, `talking` (audio playing), `selectedMotherId`, `voiceNotePlaying`
- Server tables (from the team's build prompt): mothers (state, lang, due_date, village, asha_id, emergency_contact, rch_number, rch_status), plan_items, checkups, calls (transcript, summary_audio_url), alerts (urgent|needs_visit|missing_plan|rch_missing|sos), sos_events, diary_entries, state_ambulance_numbers. Seed 1 ASHA + 5 mothers above.
- LLM turn contract: `{reply, extracted:{field,value,confidence}, flags:[]}`.

## Design tokens
**Colours**
| Token | Hex | Use |
|---|---|---|
| Ink Navy | #0C2D55 | headings, dark surfaces, secondary buttons |
| Saffron | #F08A1C | accents, speaking ring, progress |
| Saffron Deep | #C65F00 | orange text/links |
| Amber text | #9A4A00 / #6B3A00 | text on amber fills |
| Leaf Green | #237A23 (ring #2E8B2E) | primary action, mic, confirmed |
| Leaf Light | #E3F3DF (text #1E6B1E) | confirmed pills |
| Alert Red | #D93B30 (text #B3261E, deep #7A1A14) | SOS, danger |
| Alert Light | #FDE4E1 / #FFF1EE | missing, danger bg |
| Amber Light | #FFF0E0 (border #F6C48E) | follow-up, mode chip |
| Cream | #FFF7EE | mother app bg |
| ASHA bg | #F6F3EE | dashboard bg |
| Peach | #FBEADB | avatar fill |
| Sand Line | #F0E3D3 / #EADCCB | borders |
| Slate Text | #3D4650 | body |
| Muted Slate | #5E6B7A / #8A929B | English subtitles, meta |
| Think Blue | #4C60D9 | thinking ring only |

**Type:** H1 26/1.2 700 Baloo Thambi 2 · H2 24/1.1 700 · Caption 19/1.45 600 Noto Sans Tamil · Button 17 600 · Body 15/1.55 400 · Meta 12–13 400. Min 11px.
**Spacing:** 4px grid; screen padding 20–22px; card gap 12–14px.
**Radius:** cards 18–24; pills 12–16; buttons fully rounded (height/2); tiles 14–22.
**Shadows:** card `0 6px 20px rgba(12,45,85,.07)`; primary button `0 8px 18px rgba(35,122,35,.28)`; SOS `0 8px 22px rgba(217,59,48,.45)`.
**Touch targets:** ≥48px; mic 80–84px; SOS 66px.

## Assets
- `assets/logo.png` stacked logo; `assets/logo-mark.png`, `assets/logo-word.png` (transparent, for horizontal lockup) — cut from the team's logo.
- `avatar/*.png` — 15 expressions (idle, welcoming, listening, speaking, thinking, happy, encouraging, empathetic, concerned, emergency, explaining, calm, celebrating, supportive, goodbye), cropped from the team's expression sheet. Expression usage per screen is in the style guide §04.
- `audio/*.mp3` — Tamil voiceover recorded so far (lang_01, meet_01, onb_01–08, call_01–02, sos_01–02). Remaining clips are listed in `Voiceover Script Tamil.md`; the app must work when any clip is missing.
- Icons: Flaticon UIcons Regular Rounded via CDN `https://cdn-uicons.flaticon.com/2.6.0/uicons-regular-rounded/css/uicons-regular-rounded.css` (fi-rr-microphone, volume, home, clipboard-list, phone-call, phone-slash, microphone-slash, angle-left, ambulance, user, wallet, hospital, heart, check, check-circle, time-quarter-past, play, pause). Credit "Icons by Flaticon".
- Fonts: Google Fonts — Baloo Thambi 2, Baloo 2, Noto Sans Tamil, Noto Sans Bengali, Mukta.

## Files
- `Janani Prototype Tamil.dc.html` — primary interactive prototype (all 12 screens; logic class at bottom has scripts, state machine, audio engine).
- `Janani Prototype.dc.html` — Hindi version (earlier iteration; no audio/icons).
- `Janani Style Guide.dc.html` — brand, tokens, components, voice & tone, pitch-deck guidance.
- `Voiceover Script Tamil.md`, `Voiceover Script.md` — every spoken line with file names and emotion.
- `support.js` — runtime needed only to open the .dc.html references in a browser.

## Suggested Claude Code prompt
> Read README.md and open `Janani Prototype Tamil.dc.html` for reference. Build Janani as a mobile-first React + Vite + TypeScript web app with a Node API and Postgres in docker-compose (one-command start, seeded data, works with no API keys). Implement all 12 screens, the scripted conversation engine with audio playback from /audio, Web Speech API input, confirm-before-save, rule-based danger detection, SOS flow and the ASHA dashboard exactly as specified. Add optional Wispr Flow / Claude / Bhashini adapters behind env keys.
