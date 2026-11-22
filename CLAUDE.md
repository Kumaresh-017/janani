# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

# Matrivani – voice-first pregnancy companion (Android + iOS)

Repo folder is `janani`; Matrivani is the working product name.
Full brief and phase-by-phase build prompts: https://claude.ai/artifact/9ExPQQMqycjGKQAPmun7i3

## What this is
A mobile app for rural pregnant women in India. The mother only speaks; the app builds her
birth plan by conversation, shares it with her ASHA (village health worker), checks RCH
registration, and raises an SOS at labour. Demo language: Assamese (fallback Hindi, English).
No website: mobile app only. The ASHA dashboard lives in the same app behind an ASHA login.

## Current state
Prompt 0 (skeleton) and Phase 1 (voice pipeline spike) are written. Phase 1 still needs the
on-phone test: 5 Assamese sentences through the debug screen (`src/app/debug/voice.tsx`, linked
from home in `__DEV__` only; remove it in Phase 9). Home Talk/SOS buttons are still placeholders;
`converse`, `sos` and `summary` still return 501.

- Voice: `src/voice/recorder.ts` wraps expo-audio `useAudioStream` (int16, 16 kHz requested) and
  builds the WAV in JS (`wav.ts`, resampling if the hardware rate differs); `silence.ts` stops
  after 6 s without speech or 60 s total. `player.ts` writes base64 WAV to the cache and plays it.
  `api.ts` calls `stt`/`tts` via `supabase.functions.invoke` and checks replies with zod.
- `stt` (Wispr Flow REST) always returns `confidence: null`: Wispr gives no score, so under hard
  rule 6 every voice answer must be read back and confirmed.
- `tts` (Bhashini) caches the ULCA pipeline config per language in memory; needs
  `BHASHINI_PIPELINE_ID` besides the user ID and key.
- Local backend: Docker Desktop → `npx supabase start` → `npx supabase functions serve --env-file
  supabase/functions/.env`. The phone reaches it at the Mac's LAN IP (`.env.local`).
- i18n: `t(key, params?, lang?)` in `src/i18n/index.ts`; keys typed from `en.json`, `{name}`
  placeholders, falls back to English. `as.json`/`hi.json` are English placeholders marked `_todo`.
- Supabase client: `getSupabase()` in `src/lib/supabase.ts` (created lazily) follows the Expo guide: `expo-sqlite` localStorage for
  the session, env vars `EXPO_PUBLIC_SUPABASE_URL` + `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
  All env vars are listed in `.env.example`; local values go in `.env.local` (git-ignored).
- Supabase CLI is a devDependency: run it as `npx supabase …`.
- `supabase/functions/` is Deno: excluded from `tsc` and ESLint (Supabase CLI checks it).
- Shared warm colours, spacing and `MIN_TOUCH_TARGET` (64) live in `src/theme`.

## Stack
- App: React Native + Expo (TypeScript, strict), Expo Router, development builds (not Expo Go)
- Backend: Supabase (Auth, Postgres with Row Level Security, Edge Functions in Deno/TypeScript)
- Speech-to-text: Wispr Flow API, called only from an Edge Function. Audio: 16 kHz mono PCM WAV, base64
- Text-to-speech: Bhashini (Assamese), called only from an Edge Function
- LLM: Anthropic Claude API from an Edge Function (model from env var LLM_MODEL)
- Device: expo-notifications, expo-location, expo-sms, Linking (tel:) for the dialer

## Folder layout
- src/app/             Expo Router screens (mother/, asha/, onboarding/) — routes live in src/app, per AGENTS.md
- src/components/      UI components (large buttons, TalkButton, BirthPlanCard, SOSButton)
- src/voice/           recording, playback, turn loop, client for the voice Edge Functions
- src/safety/          danger-sign keywords, fixed safety messages, rules (pure functions, unit tested)
- src/i18n/            all user-facing strings and fixed messages, per language (as, hi, en)
- src/lib/             supabase client, types generated from the DB
- src/theme/           warm colours, spacing, MIN_TOUCH_TARGET
- supabase/migrations/ SQL migrations (tables + RLS policies)
- supabase/functions/  stt, tts, converse, sos, summary
- supabase/seed.sql    one ASHA, five mothers (no transport, urgent, no RCH)

Path aliases: `@/*` → `src/*`, `@/assets/*` → `assets/*`. React Compiler and typed routes are on (`app.json`).

## Commands
- npm run typecheck    tsc --noEmit
- npm run lint
- npm test             jest (safety rules, plan extraction, state ambulance lookup)
- npx jest src/safety  run one test folder or file (tests: `__tests__/*-test.ts`)
- npm run format       prettier --write
- npm run android      expo run:android, development build on a connected phone
- npx supabase db reset          re-apply migrations + seed
- npx supabase functions serve

## Hard rules (never break these)
1. The app never diagnoses, assesses symptoms, or suggests medicines or doses.
2. Danger-sign detection is rule-based keyword matching in src/safety, NOT the LLM.
   On a match: stop the flow, play the fixed safety message + state ambulance number,
   offer SOS, flag the mother urgent.
3. Fixed safety messages are read from src/i18n, never generated by the LLM.
4. No API key in the app bundle. Wispr, Bhashini, Anthropic and SMS keys live only in
   Supabase secrets and are used only inside Edge Functions.
5. RLS on every table: a mother sees only her own rows; an ASHA sees only her assigned mothers.
6. Never save a voice answer below 0.6 confidence, or when no score is returned:
   read it back and save only after the mother says yes.
7. The LLM replies in the mother's chosen language, one short question per turn,
   warm elder-sister tone, and returns JSON:
   {reply, extracted: {field, value, confidence}, flags: []}. Validate it with zod.
8. Every user-facing string goes through src/i18n. No hard-coded UI text.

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
