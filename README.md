# Janani — जननी

A voice-first pregnancy companion for rural mothers in India. Janani helps mothers build their birth plan through a guided voice conversation, shares it with their ASHA (village health worker), and raises an SOS at the start of labour.

```
apps/web       React + Vite web prototype (5 languages, no API keys needed)
assets/        Logo, avatar images, pre-recorded English audio
docker/        nginx config for the production container
```

Run all commands from the repo root.

## Quick start (Docker)

```bash
docker compose up --build
```

Open <http://localhost:8080> in **Chrome or Edge** and allow the microphone. No API keys, no backend, no `.env` needed. All data stays in the browser (`localStorage`).

## Quick start (local dev)

```bash
npm install
npm run dev
```

Then open <http://localhost:5173>.

## What the prototype does

**As a mother:**
- Select language (Hindi, Marathi, Gujarati, Tamil, or English) — auto-detected from GPS
- Voice-guided onboarding collects: name, phone, pregnancy weeks, transport, companion (name + relation), money, hospital, blood donor, and RCH card registration
- Birth plan stored locally; shown on the home screen with progress
- SOS (labour, bleeding, fits, baby not moving) marks her urgent on the ASHA dashboard and puts Call 108 first. It does not call an ambulance for her

**As an ASHA worker:**
- Dashboard lists all mothers: unseen SOS first, then other alerts newest first
- Each alert shows the mother's own words (or SOS), how long ago, a map link when location is known, and a "Mark as seen" button
- Shows weeks remaining, plan progress (x/5), and flags (SOS, urgent, no RCH, no transport)
- Tap a card to expand full plan details including RCH number
- **Call button** appears on each card where a phone number is stored

**Safety (rule-based, no AI):**
- Danger signs (bleeding, fits, severe headache, high fever, baby not moving) are matched by keyword rules in `apps/web/src/safety`, never by the LLM
- On a match: conversation stops, fixed safety message plays with ambulance number (108), SOS opens

## Languages

| Language | Code | Pre-recorded audio |
|---|---|---|
| English | `en` | Browser TTS (female voice preferred) |
| Hindi | `hi` | gTTS female MP3s |
| Marathi | `mr` | gTTS female MP3s |
| Gujarati | `gu` | gTTS female MP3s |
| Tamil | `ta` | gTTS female MP3s |

All voices are female. Browser TTS falls back to `speechSynthesis` with female voice selection and pitch 1.15.

## Prototype limits

- Talk (weekly conversation) is a **scripted** demo (no LLM): it asks only what is missing, reads every answer back, and stops on danger signs. The AI conversation and Listen-to-plan need a key and are marked "Key not set"
- No ASHA login (open dashboard)
- No real SMS or push notifications (alerts show on dashboard only)
- Microphone requires `localhost` or HTTPS

## Checks

```bash
npm run typecheck
npm run lint
npm test
```
