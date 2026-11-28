# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

# Janani – voice-first pregnancy companion

Product name is **Janani** (जननी). Repo folder is `janani`.
Full brief and phase-by-phase build prompts: https://claude.ai/artifact/9ExPQQMqycjGKQAPmun7i3

## Monorepo

npm workspaces (`apps/*`), one lockfile at the root. Run every command from the repo root.

- `apps/mobile/` Expo app (`@matrivani/mobile`). All `src/...` paths below are relative to it.
- `apps/backend/` Supabase project (`@matrivani/backend`): `supabase/` with config, migrations,
  seed and Edge Functions. Deno code, not part of the npm build; checked by the Supabase CLI.
- One env file: `.env` at the repo root (template `.env.example`). The mobile scripts load it with
  dotenv-cli (only `EXPO_PUBLIC_*` reaches the bundle); `backend:functions` passes it to the
  functions with `--env-file`. There is no `.env.local` and no `supabase/functions/.env`.

## What this is

A mobile app for rural pregnant women in India. The mother only speaks; the app builds her
birth plan by conversation, shares it with her ASHA (village health worker), checks RCH
registration, and raises an SOS at labour. Demo language: Assamese (fallback Hindi, English).
Mobile app first. The ASHA dashboard lives in the same app behind an ASHA login (not built yet).

## Web prototype (hackathon build)

The hackathon requires one-command `docker compose up` and no secret keys, so the same Expo app
also builds for the web (`app.json` web output `single`, served by nginx; see `Dockerfile`).
The web prototype is **English only**, with a banner on every page saying all languages come in
the full version (`PrototypeBanner`, `prototype.*` i18n keys). It needs no backend:

- Speech: `src/voice/speech.web.ts` (browser Web Speech API + speechSynthesis); native uses
  `speech.ts` (recorder + Sarvam `stt`/`tts`). Both export `useSpeech()` (`speechTypes.ts`).
- Conversation: `src/birthplan/flow.ts`, a pure scripted state machine (no LLM): name, feeling,
  month, the five plan items, read-back. Every answer is confirmed before saving.
- Safety: `src/safety/rules.ts` keyword lists (English filled in, other languages fall back to
  English), `ambulance.ts` (108 default).
- Data: `src/lib/mothers.ts`, five seed mothers plus the device's mother in `kv` storage
  (`kv.web.ts` = localStorage). No ASHA login, no real SMS.
- Routes: `/` (`src/screens/home.tsx` native, `home.web.tsx` landing), `/mother/talk`, `/asha`.
- Web-only shims: `.web.ts` files next to `kv`, `authStorage` (expo-sqlite's web build needs
  wasm and COOP/COEP headers) and `speech`. `useAudioStream` and `expo-file-system` are stubs
  on web, so the native recorder/player do not work there.

## Current state

Prompt 0 (skeleton) and Phase 1 (voice pipeline spike) are written. Phase 1 still needs the
on-phone test: 5 Assamese sentences through the debug screen (`src/app/debug/voice.tsx`, linked
from home in `__DEV__` only; remove it in Phase 9). Home Talk/SOS buttons are still placeholders;
`converse`, `sos` and `summary` still return 501.

- Voice: `src/voice/recorder.ts` wraps expo-audio `useAudioStream` (int16, 16 kHz requested) and
  builds the WAV in JS (`wav.ts`, resampling if the hardware rate differs); `silence.ts` stops
  after 6 s without speech or 60 s total. `player.ts` writes base64 WAV to the cache and plays it.
  `api.ts` calls `stt`/`tts` via `supabase.functions.invoke` and checks replies with zod.
- `stt` (Sarvam `saaras:v4`, multipart upload, `as-IN`/`hi-IN`/`en-IN`; the app's dictionary goes
  out as `keyterms`) always returns `confidence: null`: Sarvam gives no transcript score, so under
  hard rule 6 every voice answer must be read back and confirmed.
- `tts` (Sarvam `bulbul:v3`, speaker from `SARVAM_TTS_SPEAKER`, 16 kHz WAV) speaks Hindi and
  English only. Sarvam has no Assamese voice: `tts` returns 422 `language_not_supported` for `as`,
  and the app (`canSpeak()` in `src/voice/api.ts`) shows the text instead of speaking it.
- Local backend: Docker Desktop → `npm run backend:start` → `npm run backend:functions`. The phone
  reaches it at the Mac's LAN IP (`EXPO_PUBLIC_SUPABASE_URL` in the root `.env`).
- i18n: `t(key, params?, lang?)` in `src/i18n/index.ts`; keys typed from `en.json`, `{name}`
  placeholders, falls back to English. `as.json`/`hi.json` are English placeholders marked `_todo`.
- Supabase client: `getSupabase()` in `src/lib/supabase.ts` (created lazily) follows the Expo guide: `expo-sqlite` localStorage for
  the session, env vars `EXPO_PUBLIC_SUPABASE_URL` + `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
  All env vars are listed in the root `.env.example`; local values go in the root `.env`.
- Supabase CLI is a devDependency of `apps/backend`: run it there as `npx supabase …`, or use the
  root `backend:*` scripts.
- Shared warm colours, spacing and `MIN_TOUCH_TARGET` (64) live in `src/theme`.

## Stack

- App: React Native + Expo (TypeScript, strict), Expo Router, development builds (not Expo Go)
- Backend: Supabase (Auth, Postgres with Row Level Security, Edge Functions in Deno/TypeScript)
- Speech-to-text: Sarvam AI (Saaras), called only from an Edge Function. Audio: 16 kHz mono PCM WAV, base64
- Text-to-speech: Sarvam AI (Bulbul), called only from an Edge Function. No Assamese voice yet
- LLM: Anthropic Claude API from an Edge Function (model from env var LLM_MODEL)
- Device: expo-notifications, expo-location, expo-sms, Linking (tel:) for the dialer

## Folder layout (app paths under apps/mobile/, Supabase under apps/backend/)

- src/app/ Expo Router screens (mother/, asha/, onboarding/) — routes live in src/app, per AGENTS.md
- src/components/ UI components (large buttons, TalkButton, BirthPlanCard, SOSButton)
- src/voice/ recording, playback, turn loop, client for the voice Edge Functions
- src/safety/ danger-sign keywords, fixed safety messages, rules (pure functions, unit tested)
- src/i18n/ all user-facing strings and fixed messages, per language (as, hi, en)
- src/lib/ supabase client, types generated from the DB
- src/theme/ warm colours, spacing, MIN_TOUCH_TARGET
- supabase/migrations/ SQL migrations (tables + RLS policies)
- supabase/functions/ stt, tts, converse, sos, summary
- supabase/seed.sql one ASHA, five mothers (no transport, urgent, no RCH)

Path aliases: `@/*` → `src/*`, `@/assets/*` → `assets/*`. React Compiler and typed routes are on (`app.json`).

## Commands (from the repo root)

- npm run typecheck / lint / test run in every workspace that has the script
- npm test -w @matrivani/mobile -- src/safety one test folder or file (tests: `__tests__/*-test.ts`)
- npm run format prettier --write
- npm run dev Metro for an installed development build
- npm run android build + install the dev build (emulator or phone); `android:device` asks for a phone
- npm run ios build + run on the iOS simulator; `ios:device` for a cabled iPhone. Needs full Xcode
- npm run prebuild regenerate apps/mobile/android and ios from app.json (never edit them by hand)
- npm run build:dev:ios-simulator | build:dev:ios | build:dev:android EAS cloud dev builds (no Xcode needed)
- npm run backend:start | backend:stop | backend:reset | backend:functions

## Hard rules (never break these)

1. The app never diagnoses, assesses symptoms, or suggests medicines or doses.
2. Danger-sign detection is rule-based keyword matching in src/safety, NOT the LLM.
   On a match: stop the flow, play the fixed safety message + state ambulance number,
   offer SOS, flag the mother urgent.
3. Fixed safety messages are read from src/i18n, never generated by the LLM.
4. No API key in the app bundle. Sarvam, Anthropic and SMS keys live only in
   Supabase secrets and are used only inside Edge Functions.
5. RLS on every table: a mother sees only her own rows; an ASHA sees only her assigned mothers.
6. Never save a voice answer below 0.6 confidence, or when no score is returned:
   read it back and save only after the mother says yes.
7. The LLM replies in the mother's chosen language, one short question per turn,
   warm elder-sister tone, and returns JSON:
   {reply, extracted: {field, value, confidence}, flags: []}. Validate it with zod.
8. Every user-facing string goes through src/i18n. No hard-coded UI text.
9. **Always use a female voice.** Pre-recorded audio (gTTS) is female by default. For browser
   `speechSynthesis`, always call `pickVoice()` in `apps/web/src/voice/tts.ts` which filters for
   female voice names first (Samantha, Zira, Veena, Google Hindi/Tamil, etc.) and sets pitch 1.15
   as a fallback hint. Never set `utter.pitch` below 1.0. Never use a voice whose name contains
   "male" or "man". This applies to all languages and all new audio generation.

## Conventions

- TypeScript strict, no `any`. Functional components and hooks.
- Large touch targets (min 64 dp), icons over text, warm colours. Must run on low-end Android.
- Small commits, one feature each, message in imperative mood.
- Before saying a task is done: run typecheck, lint and tests, and report the results.

## Known limits (be honest in code and demo)

- iOS cannot send SMS or place calls silently: SOS opens the dialer; SMS is sent server-side.
- Real SMS in India needs DLT registration: SMS_MODE=mock logs messages instead of sending.
- Phone call mode is a simulated, text-free call screen; real phone-line calls are roadmap.
- Sadri has no speech support: handle Sadri words via a custom vocabulary list only.
