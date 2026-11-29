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
- Voice-guided onboarding collects: name, phone, pregnancy week (asked and validated in weeks, 4–42), transport, companion (name + relation), money, hospital, blood donor, and RCH card registration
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

| Language | Code |
|---|---|
| English | `en` |
| Hindi | `hi` |
| Marathi | `mr` |
| Gujarati | `gu` |
| Tamil | `ta` |

Every question, hint, error message, safety message and SOS message is pre-recorded in all five
languages with Google Text-to-Speech (female voice), in `apps/web/public/audio/<lang>/<key>.mp3`.
The app plays a recording only if it was made from exactly the text on screen; anything else
(for example a sentence containing the mother's name) uses the browser's female voice.

After changing any spoken text, regenerate the recordings (only changed phrases are redone):

```bash
pip install gTTS
python3 apps/web/scripts/generate-audio.py
```

`npm test` fails if a recording no longer matches its text.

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
