# Matrivani

A voice-first pregnancy companion for rural mothers in India. This repo holds the Android and iOS
app and the Supabase backend behind it, as one npm-workspaces monorepo.

```
apps/mobile    Expo app (React Native, Expo Router, development builds)
apps/backend   Supabase: config, migrations, seed, Edge Functions (Deno)
.env           the one env file for everything (copy from .env.example, git-ignored)
```

Run every command below from the repo root.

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
