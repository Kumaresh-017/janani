# Matrivani

A voice-first pregnancy companion for rural mothers in India. This repo holds the Android and iOS
app and the Supabase backend behind it, as one npm-workspaces monorepo.

```
apps/mobile    Expo app (React Native, Expo Router, development builds)
apps/backend   Supabase: config, migrations, seed, Edge Functions (Deno)
.env           the one env file for everything (copy from .env.example, git-ignored)
```

Run every command below from the repo root.

## Web prototype (one command, no keys)

The hackathon prototype is the same app built for the web. It speaks **English only for now**;
every page says so, and the other Indian languages come in the full version.

```bash
docker compose up --build
```

Open <http://localhost:8080> in **Chrome or Edge** and allow the microphone. Speech recognition
and the spoken replies use the browser's own speech engine, so no API key, backend or `.env` is
needed. Data stays in the browser (`localStorage`): five seeded mothers plus the mother who
talks on this device.

What it shows:

- **I am a mother:** Janani asks for her name, how she feels and her month of pregnancy, then the
  five birth-plan items (transport, companion, money, hospital, blood donor). Every answer is
  read back and saved only after she says yes. "I don't know" gets a practical follow-up, and a
  second one leaves the item to the ASHA.
- **Safety:** danger signs (bleeding, fits, severe headache, high fever, baby not moving) are
  matched by keyword rules in `apps/mobile/src/safety`, never by AI. The conversation stops, the
  fixed safety message with the ambulance number (108) plays, and SOS opens. Medicine questions
  are never answered.
- **SOS:** one confirmation, then the dialer opens with 108 and the mother is flagged urgent.
- **I am an ASHA:** her mothers, urgent ones first, with weeks left, plan progress (3/5) and
  flags (SOS, urgent, needs a visit, no RCH number, no transport).

Prototype limits: no ASHA login, no real SMS or push (alerts show on the dashboard), and the
microphone needs `localhost` or HTTPS (a plain `http://` LAN address is blocked by browsers).

Without Docker:

```bash
npm install
```

```bash
npm run web
```

## First-time setup

```bash
npm install
cp .env.example .env
```

Fill in `.env`. Only `EXPO_PUBLIC_*` values go into the app; the API keys stay with the Edge
Functions.

## Backend (local)

Start Docker Desktop first.

```bash
npm run backend:start
```

Copy the publishable key it prints into `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in `.env`, then
serve the Edge Functions with the same `.env`:

```bash
npm run backend:functions
```

`npm run backend:reset` re-applies migrations and seed; `npm run backend:stop` shuts it down.

## Android

Needs Android Studio (SDK + emulator) or a phone with USB debugging.

```bash
npm run android
```

`npm run android:device` asks which connected phone to use.

## iPhone

**Local (Mac with full Xcode, not only the command line tools):**

```bash
npm run ios
```

`npm run ios:device` installs on a cabled iPhone (needs an Apple ID signed in to Xcode).

**Cloud (no Xcode needed, Expo account required):** a simulator build, or an internal build for
real iPhones (needs a paid Apple Developer account; register devices with
`npx eas-cli@latest device:create`).

```bash
npm run build:dev:ios-simulator
```

```bash
npm run build:dev:ios
```

Development builds load JavaScript from your machine, so after installing one, start Metro:

```bash
npm run dev
```

## Native folders

`apps/mobile/android` and `apps/mobile/ios` are generated from `apps/mobile/app.json` and are
git-ignored. Never edit them by hand; after changing `app.json` or adding a native package, run:

```bash
npm run prebuild
```

## Checks

```bash
npm run typecheck
```

```bash
npm run lint
```

```bash
npm test
```
