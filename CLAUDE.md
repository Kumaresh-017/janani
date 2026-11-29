# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# Janani – voice-first pregnancy companion

Product name is **Janani** (जननी). A web prototype for rural pregnant women in India: the mother
speaks (or types), the app builds her birth plan (transport, companion, money, hospital, blood
donor), checks RCH registration, flags danger signs with fixed rules, and shows everything to her
ASHA (village health worker) on a dashboard. SOS at labour or any emergency.

This is the hackathon prototype round: one-command `docker compose up`, no secret keys, no
backend. Features that would need a key (the LLM conversation, "Listen to my plan") are labelled
"Key not set". The weekly talk runs as a **scripted** conversation and says so on screen.

## Layout

npm workspaces, one lockfile at the root; run commands from the repo root. The only app is
`apps/web` (`@janani/web`, React 18 + Vite + react-router). `docker compose up --build` serves the
built app with nginx at http://localhost:8080 (`Dockerfile`, `docker/nginx.conf`).

Paths below are under `apps/web/src/`:

- `screens/` Splash → Language → MeetJanani → Onboarding → Home; Talk (scripted), BirthPlan,
  SOS, DangerOverlay, PhoneCall (simulated), Asha (dashboard). Routes in `main.tsx`.
- `birthplan/flow.ts` pure scripted state machine for Talk (no LLM). `initialStateFrom()` skips
  answers already saved. Every answer is read back and confirmed before it is saved.
- `birthplan/answers.ts` yes/no, name and pregnancy parsing for en/hi/mr/gu/ta. Use the Unicode
  boundaries there, never `\b` (JS `\b` is ASCII-only and never matches Indian scripts).
- `birthplan/validate.ts` shared field validators (name, 10-digit Indian mobile, month/weeks,
  yes/no, RCH number). Onboarding uses them for typed and spoken answers alike.
- `safety/rules.ts` keyword lists per language and `checkSafety()`; `ambulance.ts` (108).
- `lib/mothers.ts` five seed mothers plus this device's mother in localStorage, with `alert`
  (why and when she became urgent), `location`, and the ASHA's "seen" state.
- `voice/recognition.ts` browser Web Speech API. `voice/tts.ts`: `speak(key)` plays
  `public/audio/<lang>/<key>.mp3` (Google TTS, female) when `voice/audioManifest.ts` holds the hash
  of the exact current text, otherwise browser speechSynthesis. Recordings come from
  `scripts/generate-audio.py` (list of spoken keys in `SPOKEN`); rerun it after changing spoken text.
- Onboarding records pregnancy as **weeks** only (`parseWeeks`, 4–42); months are rejected.
- `i18n/{en,hi,mr,gu,ta}.ts` every user-facing string; `t(key, params?, lang)` falls back to English.

## Commands (from the repo root)

- `npm run dev` Vite dev server (http://localhost:5173)
- `npm run typecheck` / `npm run lint` / `npm test` (vitest, tests in `**/__tests__/*.test.ts`)
- `npm run format` prettier
- `docker compose up --build` production build at http://localhost:8080

## Hard rules (never break these)

1. The app never diagnoses, assesses symptoms, or suggests medicines or doses.
2. Danger-sign detection is rule-based keyword matching in `safety/`, never an LLM. It runs on
   every answer, spoken or typed, in onboarding and in Talk. On a match: stop the flow, show the
   fixed safety message with the ambulance number, offer SOS, flag the mother urgent and store
   her words in `alert` so the ASHA sees why.
3. Fixed safety messages are read from `i18n`, never generated.
4. No API key in the bundle. When an LLM or speech API is added, it runs behind a server.
5. Never claim on screen what the prototype does not do (no "ambulance dispatched", no
   "GPS sent" unless location was really captured, no made-up names).
6. Never save a voice answer without reading it back and getting a yes (speech gives no
   reliable confidence score).
7. Every user-facing string goes through `i18n`. No hard-coded UI text.
8. **Always use a female voice.** Pre-recorded audio is female. For browser `speechSynthesis`
   always go through `pickVoice()` in `voice/tts.ts` (female names first, pitch 1.15). Never set
   `utter.pitch` below 1.0. Never use a voice whose name contains "male" or "man". Speak fixed
   phrases with `speak(key)`, not `speakText`, so the recording is used; when a spoken string
   changes, run `python3 apps/web/scripts/generate-audio.py` (the audio test fails until you do).
9. Location is only looked up when the mother asks (language suggestion) or presses SOS.

## Conventions

- TypeScript, no `any`. Functional components and hooks. Design and colours are fixed
  (`theme.ts`); change behaviour and wording, not the look.
- Large touch targets (≥ 64 px for main actions), icons over text, warm colours, low-end phones.
- Small commits, one feature each, imperative mood.
- Before saying a task is done: run typecheck, lint and tests, and report the results.

## Known limits (be honest in code and demo)

- No real SMS or calls: SOS marks the mother on the dashboard and opens the 108 dialler.
- No ASHA login: the Mother/ASHA toggle switches views on the same device.
- Speech recognition needs Chrome or Edge and a microphone on localhost or HTTPS.
- `main.tsx` keeps `@ts-nocheck` because the root installs `@types/react` 19 while the app uses
  18; remove it once that duplicate is gone.
- `AGENTS.md` describes the earlier Expo app and does not apply to `apps/web`.
