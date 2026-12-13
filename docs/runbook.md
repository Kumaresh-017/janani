# Janani — build, demo and rehearsal runbook

## Everyday
| Do | Command |
|---|---|
| API locally (Twilio sends skipped) | `cd apps/api && PORT=8090 TWILIO_VERIFIED_NUMBERS= npx tsx watch --env-file-if-exists=../../.env src/server.ts` |
| Metro for the dev build | `cd apps/mobile && EXPO_PUBLIC_API_BASE_URL=http://localhost:8090 npx expo start --dev-client` (no `CI=1`: it stops file watching) |
| Tests / types | `npm test` · `npm run typecheck` |
| Live checks (hosted DB, test logins) | `npm run e2e:onboarding` · `npm run e2e:care`, then `npm run db:seed` to reset |
| Release APK | `npm run build:apk` → `npm run install:apk` (USB, `adb install` so the SMS permission is allowed) |
| Simulator app | `SIM=<udid> npm run build:ios-sim` (`CONFIG=Debug` for a dev client) → `dist/Janani.app` |
| Test SOS push on the simulator | `npm run push:sim` |
| Leaked-key scan | `npm run check:secrets` |

## Hidden tools
- Debug screen: 5 quick taps on “Janani” on Home, or long-press the DEMO badge. It shows the log (kept across restarts), the outbox, Share log, matcher self-test and Start over.

## Before the finale (needs the team)
1. **ElevenLabs credit** → `npm run audio:gen -- --dry-run`, then `npm run audio:gen` and `npm run audio:upload-call` (call clips for Twilio).
2. **Anthropic credit** → Ask Janani uses Claude to route; without it a keyword match over the same reviewed FAQs answers (symptoms and medicines always go to the ASHA).
3. **Expose local API**: run `npm run api:dev` and `npm run tunnel`; set `PUBLIC_API_BASE_URL` in `.env` to the `https://*.trycloudflare.com` URL and run `npm run db:vault` (enables Twilio status callbacks, the `/loc` link in SMS, and the pg_cron sweep), then rebuild the APK with `EXPO_PUBLIC_API_BASE_URL` set to it.
4. **Real Twilio drill** with the verified phones: start the API with `TWILIO_VERIFIED_NUMBERS` set, press SOS on the Android phone, check SMS + call + `/loc` page, let it escalate (`SOS_ESCALATION_SECONDS=60`).
5. Keep `DEMO_MODE=true`: every 108/102/112 call goes to `DEMO_EMERGENCY_NUMBER`, and the DEMO badge shows.

## Airplane-mode checklist (docs/demo-scope.md)
SOS → SIM SMS to ASHA + family, dialer opens on the demo number, first-aid audio plays, outbox replays the SOS when back online · Home shows the saved bundle · Common questions play · a chat message waits in the outbox.
