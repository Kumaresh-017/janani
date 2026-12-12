# Janani: Machine and Account Setup (M0)

Run `npm run doctor` at any time. It lists what is still missing, without printing any key values.

## 1. Tools that need you (password or App Store)

| Step | Command or action |
|---|---|
| Xcode 26.4 or newer | Install **Xcode** from the Mac App Store (about 40 GB). Then run the block below. |
| JDK 17 | `brew install --cask zulu@17` (asks for your Mac password) |

```bash
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer && sudo xcodebuild -license accept && xcodebuild -runFirstLaunch && xcodebuild -downloadPlatform iOS
```

Add these lines to `~/.zshrc`, then open a new terminal:

```bash
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
export ANDROID_HOME=$HOME/Library/Android/sdk
export PATH=$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:/opt/homebrew/share/android-commandlinetools/cmdline-tools/latest/bin:/opt/homebrew/opt/libpq/bin:$PATH
```

Claude already installed the tools that need no password: CocoaPods, watchman, ffmpeg, cloudflared, libpq (psql) and the Android command-line tools.

### Android phone (plays the mother)
1. Turn on Developer options: Settings → About phone → tap Build number 7 times.
2. Turn on USB debugging, connect the cable and accept the prompt.
3. Check that `adb devices` shows the phone.
4. Always install the APK with `npm run install:apk`, which uses adb. Installing from a browser or file manager can block the SMS permission.

## 2. Accounts and where each key goes

Every value goes in the **one** root `.env` (copied from `.env.example`, which explains every key). `apps/mobile/.env` is only a link to it, created by `npm install` or `npm run setup:env`. Keys starting with `EXPO_PUBLIC_` are the only ones put into the app; most of them reuse another key with `${…}`, so you type each value once.

| Service | What to do | Keys → file |
|---|---|---|
| **Supabase** | New project, region **Mumbai (ap-south-1)**. Settings → API keys. Settings → Database → connection string (session pooler). Account → Access tokens. | `SUPABASE_PROJECT_REF`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (secret key), `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_DB_URL`, `SUPABASE_ACCESS_TOKEN` |
| **Supabase phone login** | Authentication → Sign In / Providers → Phone: enable it, with Twilio as the SMS provider (the trial credentials are fine). Add **test phone numbers** with OTP `123456` for every demo phone. | `DEMO_OTP` in `.env` |
| **Sarvam AI** | dashboard.sarvam.ai → API key. **Top up credit**: the free ₹100 won't cover about 1,700 clips. `npm run audio:gen -- --dry-run` prints the estimate. | `SARVAM_API_KEY` |
| **Claude** | platform.claude.com → API keys | `ANTHROPIC_API_KEY` |
| **Twilio (trial)** | Get a trial phone number. **Verify** every phone that must receive SMS or calls (teammates, the judge volunteer) under Phone Numbers → Verified Caller IDs. Turn on **India** in Messaging and Voice geo permissions. | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `TWILIO_VERIFIED_NUMBERS` (comma-separated) |
| **Firebase** (Android push) | New project → add Android app `com.janani.app` → download `google-services.json` to `credentials/` at the repo root. Project settings → Service accounts → generate key, then upload it to Expo (next row). | file path in `GOOGLE_SERVICES_JSON` |
| **Expo** | Create an account at expo.dev. Run `cd apps/mobile && npx expo login && npx eas-cli@latest init` (done; the project id is in `app.config.ts`). Upload the FCM v1 key with `npx eas-cli credentials` → Android → Push Notifications. Account settings → Access tokens. | `EXPO_ACCESS_TOKEN` |

### Demo phone numbers
Use E.164 format, for example `+919876543210`. One number is one account and one role, so these must all differ (the seed refuses duplicates).
- `DEMO_MOTHER_PHONE`: Lakshmi's login on the Android phone. It can be made up (now `+919999900001`); it only needs to be a Supabase test number.
- `DEMO_ASHA_PHONE_TN`: Selvi, signed in on the iPhone simulator. A real teammate phone: SOS SMS and calls go here.
- `DEMO_ASHA_PHONE_UP`: Sunita, background data only.
- `DEMO_CONTACT_PHONE`: the teammate who receives the family SMS and call.
- `DEMO_EMERGENCY_NUMBER` (the app reads it through `EXPO_PUBLIC_DEMO_EMERGENCY_NUMBER`): the teammate phone that gets called **instead of 108**. Keep `DEMO_MODE=true` for rehearsals and the finale.
- `TWILIO_FROM_NUMBER`: the number Twilio gave you (+1), never a personal phone.

Real phones that receive SMS or calls (ASHA TN, contact, emergency) must be Twilio-verified **and** listed in `TWILIO_VERIFIED_NUMBERS`.

Phone login (done on 2026-12-10 through the APIs): Supabase → Authentication → Sign In / Providers → Phone is on, sending through the Twilio Messaging Service "Janani" (`TWILIO_MESSAGING_SERVICE_SID`). The mother's and Selvi's numbers are test numbers with OTP `DEMO_OTP` (123456), valid until 31 Jan 2027; extend the date there if rehearsals run later. A third test number, `+919999900009` (same OTP), is for trying self sign-up (Door B); `npm run e2e:onboarding` uses it and deletes what it creates.

## 3. Already done for you
- `git init`, `.gitignore`. Real `.env` files, `credentials/`, `logs/` and the generated `android/` and `ios/` folders are never committed.
- One `.env.example` with comments, a real `.env` copy ready to fill in, and the `apps/mobile/.env` link.
- `JOBS_SECRET` and `LOC_TOKEN_SECRET` generated in `.env`.

## Running the API locally
- `npm run api:dev`: the API on http://localhost:8080 (logs also in `logs/api.log`).
- `npm run tunnel`: expose `localhost:8080` over a public HTTPS URL (`cloudflared`), then set `PUBLIC_API_BASE_URL` in `.env` and run `npm run db:vault` so Supabase `pg_cron` calls `/jobs/sweep`.
- `npm run voice:roundtrip`: real Tamil speech → text → Hindi → cached Hindi audio, saved in `logs/roundtrip/`.

## Spoken lines, review and audio

Every line Janani says lives in `content/lines/*.json` (347 lines; en, ta, hi, mr, gu written in everyday spoken language). Flags: `demo` (on the finale path, review first), `medical` (needs a health worker's sign-off), `call` (also played on Twilio calls). Lines with `{placeholders}` are spoken live; all others are pre-recorded and bundled, so they play offline.

1. **Review.** `npm run content:review` writes `content/review/<lang>.csv` (demo lines first). Reviewers fill `ok` (y), `fix` (corrected text, keep every `{placeholder}`), `health_ok` (y, for medical lines) and `comment`, then `npm run content:review -- import ta --by "Name"`. Sign-offs are stored in `content/review/status.json` against the text, so a later edit shows as "changed since review". `npm run content:review -- status` shows what is left.
2. **Record** (deferred to the end, M11: ta/hi/mr are recorded, gu is partial, en and the language tiles are not; `npm run audio:check` lists what is missing). `npm run audio:gen -- --dry-run` shows what changed and the cost; `npm run audio:gen` re-records only those lines (raw mp3s are cached in `content/.audio-cache`, gitignored, so keep that folder). Output: `apps/mobile/assets/audio/<lang>/*.m4a`, `content/audio-manifest.json` and `apps/mobile/src/voice/audioManifest.generated.ts`. `npm run audio:check` fails while any clip is missing or out of date.
3. **Phone-call clips.** `npm run audio:upload-call` puts the `call` lines (8 kHz mp3) in the public `call-audio` bucket for Twilio.
4. **Other 18 languages.** `npm run content:translate -- --dry-run`, then `npm run content:translate` (Sarvam Translate, ≈ ₹525 for everything; `--only 'sos.*,danger.*'` for less). Output `content/generated/<lang>.json`, shown as machine-translated and spoken with the phone's voice (or Sarvam live where it has a voice).

Voice: Bulbul `bulbul:v4-flash`, speaker `roopa_hi_companion`, normal pace (`SARVAM_TTS_*` in `.env`). Changing the voice re-records everything.

## Registration (M5)
First run on the phone: language tiles → spoken consent → phone number and code → the server decides:
an ASHA's number goes to ASHA Today; Lakshmi (added by Selvi) gets Door A ("Are you Lakshmi from Melur?") and
one more question; any other number gets Door B, the Day-1 questions. Answers are saved one by one, so she can
stop and carry on later.

| To | Do |
|---|---|
| Rehearse Lakshmi's two-tap registration again | `npm run db:seed` (puts her back at Door A) |
| Start the app from the language screen | Long-press the DEMO badge → Debug → Session → "Start over" |
| Log in as Lakshmi / Selvi / a new mother | `DEMO_MOTHER_PHONE` / `DEMO_ASHA_PHONE_TN` / `9999900009`, code `123456` |
| Check both doors against the real database | start the API (`npm run api:dev`), then `npm run e2e:onboarding -- --api http://localhost:8080` |

Notes:
- The contact SMS goes through Twilio. On the trial account only numbers in `TWILIO_VERIFIED_NUMBERS` get it;
  others are saved and logged as `twilio.skipped_unverified`.
- The iPhone simulator has no camera, so the MCP card step opens the photo library there.
- Speaking an answer needs Sarvam credit (speech-to-text). Without it, each question falls back to the picture tiles after one try.
