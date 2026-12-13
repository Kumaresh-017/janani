# Janani (जननी)

**A voice-first pregnancy companion for rural Indian mothers and ASHA workers.**

Janani is a multilingual, low-literacy-friendly maternal health platform built as a single native Expo app (Android & iOS) backed by a Fastify API and Supabase. Every user-facing flow is designed around spoken prompts, automatic listening, live transcripts, and highlighted audio tiles—minimizing touchscreen dependency while keeping tap and typing fallbacks always accessible.

---

## Table of Contents

- [Core Features](#core-features)
- [Voice-First UX Principles](#voice-first-ux-principles)
- [Supported Languages & Schemes](#supported-languages--schemes)
- [Architecture](#architecture)
- [Repository Structure](#repository-structure)
- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [1. Install Dependencies & Environment Setup](#1-install-dependencies--environment-setup)
  - [2. Database Setup (Supabase)](#2-database-setup-supabase)
  - [3. Run the Backend API](#3-run-the-backend-api)
  - [4. Run the Mobile App](#4-run-the-mobile-app)
- [Available Scripts](#available-scripts)
- [API Overview](#api-overview)
- [Testing & Verification](#testing--verification)
- [Documentation](#documentation)

---

## Core Features

### For Mothers
- **Voice-First Onboarding**: JSON-driven onboarding (`content/onboarding-flow.json`) with spoken prompts, option highlighting, live voice-to-text transcripts, optional read-back confirmation, and voice verification (`PitchDetector`). Supports both self-registration and ASHA-assisted onboarding.
- **Home & 40-Week Pregnancy Companion**: Personalized week-by-week guidance, upcoming ANC check-ups, and a progressive **"My Plan"** birth plan (transport, companion, money, hospital, blood donor) filled in via weekly voice check-ins.
- **Ask Janani (Grounded Q&A)**: Voice-driven Q&A grounded strictly in curated maternal health content, FAQs, and government schemes (powered by Claude). Questions mentioning symptoms or medicines automatically flag and escalate to the assigned ASHA worker.
- **Emergency SOS (Online & Offline)**:
  - Deterministic on-device + server-side danger phrase detection (supporting spoken colloquial stems) triggers an immediate SOS overlay.
  - Calls **108** (or **112** fallback) via native telephony (`janani-telephony`), sends SMS/voice alerts to family contacts and the ASHA via Twilio, dispatches Expo push notifications, and generates a time-limited live-location map link (`/loc/:token`).
  - Automatic escalation via `pg_cron` if unacknowledged.
- **Government Schemes**: Deterministic eligibility engine across Central and State maternal welfare schemes (JSY, PMMVY, JSSK, state-specific schemes) with plain-language conversational explanations.
- **Cross-Language Chat with ASHA**: Real-time chat (Supabase Realtime) with automatic translation and TTS playback so a mother and ASHA speaking different languages can communicate seamlessly.

### For ASHA Workers
- **Role-Based Access**: One app for both roles—ASHA phone numbers on the allow-list automatically launch the ASHA workspace.
- **Today's Priority Dashboard**: Risk-stratified mother cards (`MotherCard`, `MotherDetailSheet`), active SOS alerts, pending check-ins, and escalated questions.
- **60-Second Mother Registration**: Rapidly enroll mothers during home visits (`asha-add`) and send SMS invites.
- **Guided Home Visit Verification**: JSON-driven visit checklist and verification modal (`content/asha-visit-flow.json`, `AshaVisitVerifyModal`) with AI-assisted visit note summaries.
- **SOS Coordination**: Real-time SOS alert reception, one-tap acknowledgement (live-synced to the mother's screen), live-location tracking, and resolution logging.

---

## Voice-First UX Principles

Janani is engineered specifically for low-literacy users in rural households:

1. **Speak & Highlight Options**: Whenever choices are presented (languages, ASHA workers, family relations, yes/no tiles), Janani speaks the prompt and reads each option aloud while visually highlighting the active tile.
2. **Hands-Free Progression**: After speaking a question, the app automatically activates the microphone (orange mic button with pulsing listening indicator) without requiring a tap.
3. **Live Transcript Feedback**: Captured speech is displayed word-by-word inside the input field so the user can see what was heard and correct it by voice or typing.
4. **Fixed Timing & Re-Prompting**: Listens up to **10 seconds** for speech onset and **2 seconds** of post-speech silence (`ENDPOINT_DEFAULTS` in `packages/shared/src/voice/endpoint.ts`). On timeout, re-asks once before leaving touch/type fallbacks ready.
5. **Conversational Register**: Prompts and danger-sign lists use everyday spoken language and colloquial stems rather than formal written prose.
6. **Instant Barge-In**: Tapping any tile or the mic immediately stops playback and clears highlights.

---

## Supported Languages & Schemes

### Languages
All **5 supported languages** include reviewed maternal health content, UI strings, pre-generated audio clips, voice I/O, and colloquial danger-sign detection:

| Code | Language | Native Script |
| :--- | :--- | :--- |
| `kn` | Kannada | ಕನ್ನಡ |
| `ta` | Tamil | தமிழ் |
| `hi` | Hindi | हिन्दी |
| `mr` | Marathi | मराठी |
| `en` | English | English |

### Government Schemes
Structured scheme rules and conversational scripts live in `content/schemes/`:
- **Central (`central.json`)**: PMMVY, JSY, JSSK, PMSMA, etc.
- **State-Specific**: Karnataka (`KA.json`), Tamil Nadu (`TN.json`), Maharashtra (`MH.json`), Uttar Pradesh (`UP.json`), Gujarat (`GJ.json`), Madhya Pradesh (`MP.json`).

---

## Architecture

```mermaid
flowchart TB
  subgraph Device["Expo Mobile App (Android / iOS)"]
    UI["Mother UI & ASHA UI (Expo Router)"]
    VE["Voice Engine (live-speech · expo-audio · expo-speech)"]
    SQL[(expo-sqlite<br/>offline content & outbox)]
    TEL["Native Modules<br/>janani-telephony · phone-hint · live-speech"]
  end

  subgraph Backend["Cloud Backend"]
    API["Fastify API (Node 22 + TypeScript + Zod)"]
    SB[(Supabase<br/>Postgres + RLS · Phone Auth · Realtime · Storage · pg_cron)]
  end

  VOICE["ElevenLabs (Scribe v2 STT · Flash v2.5 TTS)<br/>+ Sarvam AI fallback"]
  CLAUDE["Anthropic Claude (Opus 5.5)<br/>Grounded Q&A & Visit Summaries"]
  TWILIO["Twilio (SMS & Voice Calls)"]
  PUSH["Expo Push Notifications"]

  UI --> VE & TEL
  UI <--> SQL
  Device -- HTTPS --> API
  Device <-- Realtime --> SB
  API <--> SB
  API --> VOICE & CLAUDE & TWILIO & PUSH
  TWILIO -- Webhooks --> API
```

- **Deterministic Safety**: Danger detection, SOS escalation, and scheme eligibility run deterministically in `packages/shared` (never delegated to an LLM).
- **Audio Pipeline**: Bundled static audio clips → Supabase Storage TTS cache → Live ElevenLabs / Sarvam TTS → On-device `expo-speech` fallback → Text fallback.

---

## Repository Structure

```text
janani/
├── apps/
│   ├── api/                    # Fastify 5 REST API (voice, onboarding, home, asha, sos, loc, twilio, jobs)
│   │   ├── src/routes/         # Zod-validated HTTP route handlers
│   │   ├── src/services/       # ElevenLabs, Sarvam, Claude, Twilio, Supabase, SOS, Push, Translate
│   │   └── test/               # Vitest unit & integration tests
│   └── mobile/                 # Expo 58 / React Native 0.88 app (Mother + ASHA)
│       ├── assets/audio/       # Pre-generated spoken clips (en, hi, kn, mr, ta, tiles)
│       ├── modules/            # Custom Expo native modules (live-speech, janani-telephony, phone-hint)
│       └── src/
│           ├── app/            # Expo Router screens (onboarding, home, ask, chat, checkin, sos, asha*)
│           ├── asha/           # ASHA dashboard components, risk scoring, visit verification modal
│           ├── home/           # Mother home panes & hooks
│           ├── onboarding/     # JSON-driven voice onboarding engine
│           ├── ui/             # Shared accessible UI primitives & icons
│           └── voice/          # Audio player, live speech hook, generated audio manifest
├── packages/
│   └── shared/                 # Shared TypeScript library (i18n, safety rules, scheme engine, parsers, flows)
├── content/
│   ├── onboarding-flow.json    # Declarative voice onboarding state machine
│   ├── asha-visit-flow.json    # Declarative ASHA home-visit verification flow
│   ├── audio-manifest.json     # Manifest of all generated audio prompts
│   ├── lines/                  # Conversational prompt lines
│   └── schemes/                # Central & state government scheme JSON + chat script
├── supabase/
│   └── migrations/             # Postgres schema, RLS policies, storage buckets, pg_cron jobs
├── scripts/                    # Seed, audio generation, doctor, build, deploy, and E2E scripts
├── docs/                       # Architecture, setup, user flows, runbook, and costing docs
├── AGENTS.md                   # Voice-first UX & engineering rules
└── .env.example                # Single-source environment template
```

---

## Tech Stack

- **Mobile**: React Native (`0.88`), Expo (`~58`), Expo Router, TypeScript, `expo-sqlite`, `expo-audio`, `expo-speech`, `expo-location`, `expo-notifications`, custom Kotlin/Swift native modules.
- **API**: Node.js (`>=22.13`), Fastify 5, Zod (`fastify-type-provider-zod`), Pino, Vitest.
- **Database & Infra**: Supabase (PostgreSQL with Row-Level Security, Phone OTP Auth, Realtime, Storage, `pg_cron`).
- **AI & Voice**: ElevenLabs (`scribe_v2` STT, `eleven_flash_v2_5` TTS), Sarvam AI (`saaras:v3`, `bulbul:v4-flash`, `sarvam-translate:v1` fallback), Anthropic Claude (`claude-opus-5-5`).
- **Comms**: Twilio (SMS & Programmable Voice), Expo Push Service.

---

## Getting Started

### Prerequisites

- **Node.js** `>= 22.13` and npm
- **Supabase** project (and Supabase CLI for migrations)
- **Android Studio / Xcode** (for native dev builds — Janani uses custom native modules and does not run in Expo Go)
- **Cloudflared** (`cloudflared`) if exposing your local API to a physical phone
- API keys for **ElevenLabs** (and/or **Sarvam AI**), **Anthropic**, **Twilio**, and **Expo**

### 1. Install Dependencies & Environment Setup

```bash
git clone https://github.com/Kumaresh-017/janani.git
cd janani
npm install
cp .env.example .env
```

Fill in `.env` with your credentials (see [docs/setup.md](docs/setup.md) for a step-by-step walkthrough of each key). `npm install` automatically links `.env` into `apps/mobile/.env` via `scripts/link-env.mjs`.

Verify your environment and external connections:

```bash
npm run doctor
```

> **Demo Safety**: Keep `DEMO_MODE=true` and set `DEMO_EMERGENCY_NUMBER` in `.env` during testing so SOS calls (`108` / `112` / `102`) route to your test number instead of real emergency services.

### 2. Database Setup (Supabase)

Push Postgres migrations, configure Vault secrets for `pg_cron`, and seed demo data (ASHAs, mothers, and schemes):

```bash
npm run db:push
npm run db:vault
npm run db:seed
```

### 3. Run the Backend API

Start the Fastify development server (defaults to port `8080`):

```bash
npm run api:dev
```

When testing on a physical device, expose your local API over HTTPS and update `PUBLIC_API_BASE_URL` in `.env`:

```bash
npm run tunnel
```

### 4. Run the Mobile App

Build and launch the native dev client on Android or iOS:

```bash
# Android
npm run mobile:android

# iOS Simulator
npm run mobile:ios
```

To build a release APK and install it onto connected demo devices:

```bash
npm run build:apk
npm run install:apk
# Or target specific demo devices:
npm run install:mother
npm run install:asha
```

---

## Available Scripts

| Script | Description |
| :--- | :--- |
| `npm run doctor` | Validate environment variables, tools, and service connectivity |
| `npm run typecheck` | Type-check all workspaces (`api`, `mobile`, `shared`, `scripts`) |
| `npm run test` | Run unit tests across all workspaces (Vitest) |
| `npm run api:dev` | Start the Fastify API in watch mode |
| `npm run api:restart` | Restart the background API server |
| `npm run mobile:start` | Start the Expo Metro bundler |
| `npm run mobile:android` / `mobile:ios` | Build and run the native mobile app |
| `npm run db:push` / `db:push:dry` | Push Supabase SQL migrations (or dry-run) |
| `npm run db:seed` | Seed demo ASHAs, mothers, and test data |
| `npm run db:test-rls` | Run Row-Level Security policy tests against Supabase |
| `npm run audio:gen` | Generate spoken audio clips for all supported languages |
| `npm run audio:check` | Verify audio manifest completeness |
| `npm run e2e:onboarding` / `e2e:care` | Run end-to-end onboarding and care flow scripts |
| `npm run check:secrets` | Audit mobile release bundle to ensure no server secrets leaked |

---

## API Overview

| Route Group | Endpoints | Purpose |
| :--- | :--- | :--- |
| **Voice** | `POST /stt`, `POST /tts`, `POST /translate` | Speech-to-text, cached text-to-speech, and cross-language translation |
| **Onboarding** | `POST /onboarding/*` | Mother self-registration, voice verification, profile updates |
| **Home & Care** | `GET /home`, `POST /ask`, `POST /checkin`, `POST /chat/send`, `GET /schemes/eligible` | Mother home bundle, Ask Janani Q&A, check-ins, translated chat, scheme eligibility |
| **ASHA** | `GET /asha/today`, `POST /mothers/invite`, `POST /visits/summary` | ASHA dashboard, mother enrollment, visit verification & summaries |
| **SOS & Location** | `POST /sos`, `POST /sos/:id/ack`, `POST /sos/:id/resolve`, `GET /loc/:token` | Emergency alert lifecycle and live-location tracking page |
| **Webhooks & Jobs** | `POST /twilio/status`, `POST /twilio/voice`, `POST /jobs/*` | Twilio delivery/TwiML callbacks and `pg_cron` reminder/escalation jobs |

---

## Testing & Verification

```bash
# Run workspace type-checking
npm run typecheck

# Run unit tests (API + shared parsers, safety rules, flows, schemes)
npm run test

# Verify Supabase Row-Level Security
npm run db:test-rls

# Verify no server secrets are bundled into the mobile app
npm run check:secrets
```

---

## Documentation

Further design and operational documentation is available in `docs/`:

- [docs/architecture.md](docs/architecture.md) — System architecture, voice pipelines, and Claude integration
- [docs/user-flows.md](docs/user-flows.md) — Detailed Mother and ASHA user journeys
- [docs/setup.md](docs/setup.md) — Step-by-step environment, Supabase, Twilio, and device setup
- [docs/runbook.md](docs/runbook.md) — Demo day operations and troubleshooting runbook
- [docs/demo-scope.md](docs/demo-scope.md) — Hackathon demo scope and scenarios
- [AGENTS.md](AGENTS.md) — Voice-first UX rules and global voice input conventions
