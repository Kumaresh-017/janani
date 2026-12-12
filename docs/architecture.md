# Janani: System Architecture

> Voice-first pregnancy companion for rural Indian mothers, with an ASHA side.
> Target: native Expo app (Android + iOS), hackathon finale demo, about 1 week of build by a small team.
> Companion docs: [user-flows.md](user-flows.md) · [review-findings.md](review-findings.md) · [demo-scope.md](demo-scope.md)

## 1. Decisions locked

| Topic | Decision |
|---|---|
| App | One Expo app: TypeScript, Expo Router, **dev build** (not Expo Go). The role comes from the phone number: ASHA numbers are on a seeded allow-list, every other number is a mother. |
| Demo devices | Sideloaded Android APK (real SOS: direct call, silent SMS) and the iPhone simulator |
| Speech-to-text | Sarvam Saaras v3 (22 scheduled languages + English). Record m4a with expo-audio and send it to the REST API (clips under 30 s). Fallbacks, in order: device recognizer, picture tiles, typing. |
| Text-to-speech | Sarvam Bulbul **v4-flash**, voice `roopa_hi_companion` (chosen by listening tests on 2026-12-10), for its 10 scheduled languages + English. Phone TTS (`expo-speech`) for the other 12. Text only when the phone has no voice for the language. |
| Translation | Sarvam Translate (22 languages): chat, plus UI strings at build time |
| LLM | Claude Opus 5.5 (`claude-opus-5-5`) |
| Languages | **UI, registration and SOS in all 22** (marked machine-translated). **Reviewed health content in 5**: Tamil, Hindi, Marathi, Gujarati, English. Other languages fall back to Hindi or English health content, with a note saying so. |
| States (schemes + seed) | Central schemes, plus Assam, Bihar, Tamil Nadu, Maharashtra, Gujarat, Uttar Pradesh |
| Registration | Two ways in. **(A)** The ASHA adds the mother in about 60 s and she confirms. **(B)** She signs up herself with at most 8 tap-first questions and the ASHA verifies later. Everything else is asked progressively. |
| Birth plan | "My plan" card with 5 items (transport, companion, money, hospital, blood donor), filled in through weekly voice check-ins |
| Ask Janani | Answers only from curated content. Questions about symptoms or medicines raise an alert to the ASHA. |
| Emergency numbers | SOS calls **108** (112 as fallback). Planned trips use **102** (JSSK free transport). Numbers come from a per-state table. |
| Reports / insurance | The mother uploads photos; the ASHA verifies them and types in the key values |
| ASHA UI | Any of the 22 languages |
| Family | No app. Family get SMS and voice alerts only. |
| Reminders | A push notification that plays audio when opened, plus a Twilio voice call the day before a check-up |
| Login | Phone OTP; Supabase test numbers with a fixed OTP on demo devices |

## 2. Language coverage

| Group | Languages | Voice out | Voice in | Health content |
|---|---|---|---|---|
| Reviewed (demo) | ta, hi, mr, gu, en | Sarvam + bundled clips | Sarvam | Reviewed |
| Sarvam voice | bn, te, kn, ml, od, pa | Sarvam | Sarvam | Hindi/English fallback |
| Device voice | as, brx, doi, ks, kok, mai, mni, ne, sa, sat, sd, ur | `expo-speech` if the phone has a voice, else text only | Sarvam | Hindi/English fallback |

- The app checks which voices the phone has with `Speech.getAvailableVoicesAsync()`.
- When there is no voice, it shows "Voice not available on this phone, reading text."
- Android's Google TTS covers some of these languages (ne, ur, …). iOS covers very few.

## 3. Component diagram

```mermaid
flowchart TB
  subgraph Device["Expo app (Android / iOS)"]
    UI_M[Mother UI]
    UI_A[ASHA UI]
    VE[Voice engine<br/>record m4a · play · tile highlight]
    DB[(expo-sqlite<br/>profile · schedule · 40-week content<br/>FAQs · schemes · scripts · outbox)]
    SOSM[SOS module<br/>Android: direct SMS + call<br/>iOS: composer + dialer]
    NAT[expo-location · expo-notifications<br/>expo-image-picker · expo-speech]
  end

  subgraph Cloud["Backend"]
    API[Fastify API · Node 22 + TS<br/>AWS App Runner, Mumbai]
    SB[(Supabase ap-south-1<br/>Postgres + RLS · Auth · Realtime · Storage · pg_cron)]
  end

  SARVAM[Sarvam<br/>STT · TTS · Translate]
  CLAUDE[Claude Opus 5.5]
  TWILIO[Twilio<br/>SMS · Voice]
  PUSH[Expo Push]
  SIM[[Phone SIM<br/>SMS · tel:108]]

  UI_M & UI_A --> VE
  UI_M & UI_A <--> DB
  Device -- HTTPS --> API
  Device <-- Realtime --> SB
  SOSM -- offline --> SIM
  API <--> SB
  API --> SARVAM & CLAUDE & TWILIO & PUSH
  TWILIO -- webhooks --> API
```

## 4. Backend

### Why Supabase plus one Fastify service
- **Supabase** (Mumbai region) provides:
  - Postgres with row-level security
  - phone OTP auth
  - Realtime, for chat and alerts
  - Storage, for audio and photos
  - `pg_cron`, for timers
  
  Phone OTP needs an SMS provider, so the demo uses Supabase test phone numbers.
- **The Fastify API** holds every secret and does all orchestration: Sarvam, Claude, Twilio, Expo Push, the SOS state machine, the live-location page and Twilio webhooks.
  - It is TypeScript like the app, so both share `packages/shared` (zod schemas, safety rules, scheme rules, i18n keys).
  - It validates schemas out of the box and stays small.
  - NestJS is too heavy for one week. Express has no typed validation.
- **Hosting:** a Docker image on AWS App Runner (`ap-south-1`). If AWS setup takes more than half a day, use Render. Heroku has no free tier and no India region.
- **Timers:** `pg_cron` calls `/jobs/reminders` and `/jobs/sos-escalation` every minute. There is no Redis and no separate queue.

### API endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | `/stt` | m4a, language → text (Sarvam Saaras v3) |
| POST | `/tts` | text, language → audio URL (Sarvam Bulbul v4-flash, cached in Storage by hash) |
| POST | `/translate` | text, source, target → text (Sarvam Translate) |
| POST | `/ask` | Ask Janani: question + mother context → grounded answer + flags (Claude) |
| POST | `/mothers/invite` | ASHA door A: create invited mother, send SMS invite |
| GET | `/schemes/eligible` | rules engine over scheme JSON → eligible / applied / received |
| POST | `/sos` | start SOS: push, SMS, voice call, alert row, live token |
| POST | `/sos/:id/ack` | ASHA acknowledges; mother's screen updates through Realtime |
| POST | `/sos/:id/resolve` | close with outcome; expire the token |
| GET | `/loc/:token` | public live-location map page (expires when resolved or after 2 h) |
| POST | `/chat/send` | voice/text → STT → translate → save → Realtime |
| GET | `/asha/today` | grouped action list for the ASHA |
| POST | `/visits/summary` | ASHA voice note → Claude summary |
| POST | `/twilio/status`, `/twilio/voice` | delivery callbacks; TwiML that `<Play>`s pre-made Sarvam audio |
| POST | `/jobs/*` | called by pg_cron: reminders, SOS escalation, week advance |

## 5. Voice pipelines

```mermaid
flowchart LR
  subgraph Out["Janani speaks"]
    A1[Bundled clip] -->|missing| A2[Cached Sarvam audio]
    A2 -->|missing| A3[Live Sarvam TTS]
    A3 -->|offline / unsupported| A4[Device TTS]
    A4 -->|no voice| A5[Text only]
  end
  subgraph In["Mother answers"]
    B0[Tap tile] --> P
    B1[Mic → m4a] --> B2[Sarvam STT]
    B2 -->|offline| B3[Device recognizer]
    B3 -->|unavailable| B4[Tiles / Type chip]
    B2 --> P[On-device parsers<br/>yes/no · numbers · months · don't know]
    P --> D{Danger rules}
    D -->|match| SOS[Danger overlay → SOS]
    D -->|no| R[Read-back for names and numbers only → save]
  end
```

- **Option highlighting:** each option name is a separate clip, played in turn, with its tile highlighted while it plays. Sarvam returns no word timings, so true word-by-word karaoke isn't possible.
- **Barge-in:** tapping a tile or the mic stops Janani immediately. Voice barge-in is not used: echo and household noise make it unreliable.
- **No STT confidence:** Sarvam returns none, so names and numbers are always read back. Choices made by tapping get only a light spoken confirmation.
- **Danger check:** runs on the device first, on every utterance and every chat message, before anything else happens. `/stt` runs it again on the server, in the language actually heard.

### Spoken, not written (rule for every line and every danger phrase)
Listening tests on 2026-12-10 showed the **register** matters more than the voice. Formal written Tamil ("நாளை மறுநாள் … ஆரம்ப சுகாதார நிலையத்தில் … பரிசோதனை") sounded robotic in every voice; the same message in everyday Tamil ("நாளன்னைக்கு … ஆஸ்பத்திரில … செக்கப் இருக்கு") sounded natural.
- **Every line Janani speaks** (`content/prompts.json`, week guide, FAQs, first aid) is written the way a neighbour would say it: everyday words, short sentences, English loanwords people actually use (செக்கப், चेकअप, ஆஸ்பத்திரி). Reviewers check "would a neighbour say it this way?", not grammar.
- **Normal pace** (1.0). Slowed speech sounded mechanical.
- **Danger phrases must cover spoken forms**, not only dictionary words. Tamil and Marathi glue endings onto words, so the rules support stems: a phrase ending in `*` matches any ending ("வீங்கி*" catches வீங்கிருக்கு, வீங்கியிருக்கு). Found the same day: "கால் வீங்கிருக்கு" (my leg has swollen) was missed by the noun-only list. Every new spoken form goes into `packages/shared/src/selftest.ts`, so it is also checked on the phone.
- The voice samples are in `logs/voice-ab/` (gitignored) for reviewers.

### Chat translation

```mermaid
sequenceDiagram
  participant S as Sender (ASHA, Hindi)
  participant API as Fastify
  participant SV as Sarvam
  participant SB as Supabase
  participant R as Receiver (Mother, Tamil)
  S->>API: voice note (m4a)
  API->>SV: STT (hi-IN)
  SV-->>API: Hindi text
  API-->>S: transcript preview → confirm send
  API->>SV: Translate hi→ta
  API->>SB: insert chat_messages {orig, translations, audio}
  SB-->>R: Realtime new message (Tamil text + ASHA photo)
  R->>API: tap → /tts (ta)
  API-->>R: audio, female voice ("Selvi akka says…")
  Note over SB,R: urgent message unread 10 min → SMS fallback
```

## 6. Claude usage

| Use | Effort | Notes |
|---|---|---|
| Ask Janani answers | `low` | Answers only from the supplied curated context: week guide, FAQs, schemes, her schedule. Any symptom or medicine question returns an `escalate` flag. |
| ASHA visit-note summaries | `medium` | Structured output: `{summary, followups[], flags[]}` |
| Summaries of the mother's questions, for the ASHA | `low` | Shown on the mother detail screen |
| Plain-language scheme explanations | `medium` | **Pre-generated at build time** for the reviewed languages, then cached |

- Request settings: model `claude-opus-5-5`; `fallbacks: "default"` together with the `server-side-fallback-2026-07-01` beta header; always check `stop_reason` before reading content.
- Claude has **no role in SOS, danger detection or scheme eligibility**. Those are deterministic.
- Registration does **not** use Claude. Closed choices and on-device parsers cover it, which keeps the voice loop fast.

### Free or trial alternatives considered
- **Gemini free tier**: quotas were cut in 2026, and free-tier prompts may be used for training, which rules it out for health data.
- **Groq free tier**: fast, but the tokens-per-minute limit is tight.
- **OpenRouter free models**: rate-limited, and prompts may be logged.
- **Sarvam-105B**: strong in Indian languages and OpenAI-compatible, but comes with only ₹100 of free credit.
- **Bhashini** (government): free sign-up, covers 22 languages for speech recognition, speech synthesis and translation; best for low volume.
- Claude has no free API tier. A demo costs well under $5 ($4 input / $20 output per million tokens).

## 7. Data model

Postgres in Supabase. Row-level security: a mother sees only her own rows; an ASHA sees only the mothers assigned to her.

```mermaid
erDiagram
  users ||--o| mothers : "is"
  users ||--o| ashas : "is"
  ashas ||--o{ mothers : "cares for"
  mothers ||--o{ emergency_contacts : has
  mothers ||--o{ birth_plan : has
  mothers ||--o{ checkups : has
  mothers ||--o{ insurance : has
  mothers ||--o{ mother_schemes : has
  schemes ||--o{ mother_schemes : "applies to"
  mothers ||--o{ alerts : raises
  mothers ||--o{ sos_events : raises
  sos_events ||--o{ location_pings : has
  facilities ||--o{ checkups : "held at"
  users ||--o{ chat_messages : sends
```

| Table | Key columns |
|---|---|
| `users` | id, phone, role (mother / asha), lang |
| `ashas` | user_id, name, photo_url, village_ids[], phc_id (**seeded allow-list**) |
| `mothers` | user_id, name, age, is_minor, state, district, village, landmark_audio_url, lat, lng, edd, edd_source (card / lmp_month / months / estimate), edd_verified, gravida, asha_id, rch_number, rch_status, mcp_photo_url, shared_phone, phone_time_pref, consent_version, consent_at, status (invited / active / verified) |
| `emergency_contacts` | mother_id, name, relation, phone, priority, notified_at |
| `birth_plan` | mother_id, item (transport / companion / money / hospital / donor), value, status, asked_at |
| `facilities` | id, type (SC / PHC / CHC / DH), name, address, phone, lat, lng, state, district |
| `checkups` | mother_id, kind (ANC1–4 / PMSMA / USG / TT / lab), due_date, done_at, facility_id, values JSON (Hb, BP, weight), photo_urls[], verified_by |
| `insurance` | mother_id, scheme (PMJAY / state), number, photo_url, verified_by |
| `schemes` | id, level (central / state), state, name_i18n, benefit_amount, rules JSON, documents[], office, steps[], claim_window |
| `mother_schemes` | mother_id, scheme_id, status (eligible / applied / received / not_eligible), updated_by |
| `week_content`, `faqs`, `safety_scripts` | Static; bundled in the app and mirrored in the database |
| `chat_messages` | id, thread_id, sender_id, orig_lang, orig_text, audio_url, translations JSON, urgent, read_at |
| `alerts` | id, mother_id, asha_id, type (sos / danger_sign / missed_checkup / rch_missing / scheme_pending / low_mood / unverified), severity, payload, ack_at |
| `sos_events` | id, mother_id, category, lat, lng, live_token, token_expires_at, channels JSON, escalation_step, outcome, resolved_at |
| `location_pings` | sos_id, lat, lng, at |
| `state_numbers` | state, ambulance (108), maternal_transport (102), helpline (181) |

## 8. Offline and fallbacks

| Need | Online | Offline |
|---|---|---|
| SOS alerts | Server: push, Twilio SMS, voice call to the ASHA | Phone SIM: SMS (silent on Android, pre-filled composer on iOS) |
| Ambulance | `tel:108` (direct call on Android) | Same; needs no data |
| First aid | Bundled audio per category | Same |
| Content | Synced from the database | Bundled 40-week content, FAQs, schemes, scripts |
| Voice out | Sarvam | Bundled clips, then device TTS, then text |
| Voice in | Sarvam | Device recognizer where available, then tiles |
| Writes | Direct | Outbox (SOS and chat queues), synced on reconnect |
| Receiver has no data | n/a | Twilio SMS and voice reach any phone, feature phones included |

The rule: **if the sender is offline, use the SIM; if the receiver is offline, use Twilio.**

## 9. Platform limits (design around these)
- **iOS** can't place a call or send an SMS on its own. It only opens the dialer or a pre-filled composer.
- **Android** direct call (`CALL_PHONE`) and silent SMS (`SEND_SMS`) need custom native modules and a dev build. The Play Store restricts both permissions, so the APK is sideloaded for the demo.
- **Twilio trial:** reaches only up to 5 verified numbers, may be limited to the sign-up country, and adds a trial notice to calls. Domestic India SMS needs DLT registration; the international route works without it but may be filtered.
- **There is no public 108 API.** The app can only dial 108.
- **Sarvam:** REST speech-to-text takes clips under 30 s, in m4a, wav and other formats. New accounts get ₹100 of credit, so pre-generate static audio at build time.

## 10. Safety, privacy, compliance
- **Danger signs: rules come first.** The rules are ported from `janani_old/apps/web/src/safety/` with a bug fixed in `normalise()` (see [review-findings.md](review-findings.md#critical-bug-danger-matcher)). Languages without keyword rules use the danger-sign **picture grid**.
- **Claude's limits:** no diagnosis, no medicine doses, answers only from curated content, every symptom escalated to the ASHA.
- **ASHA role:** decided by the server from a seeded allow-list, so nobody can make themselves an ASHA.
- **DPDP Act:**
  - spoken notice and consent in her language **before** any data is collected
  - a guardian-consent path for minors
  - a "delete my data" voice command
  - audio deleted after transcription
  - a one-line data-flow notice: Claude and Sarvam process data outside India; India data residency applies only to the Supabase database
- **Live-location token** expires when the SOS is resolved or after 2 hours.
- **Shared-phone mode:** generic notifications, no auto-play that says her name aloud, picture lock on chat.

## 11. Repo layout

```
janani/
  apps/mobile        Expo Router app (dev build) + Android native SMS/call module
  apps/api           Fastify service (Dockerfile)
  packages/shared    zod schemas · safety rules · scheme rules engine · i18n keys
  content/           week table · FAQs · schemes (central + 6 states) · safety/first-aid scripts · question prompts
  scripts/           translate UI strings into 22 languages · pre-generate Sarvam audio (5 reviewed languages)
  supabase/          migrations · RLS policies · seed (ASHAs, mothers, facilities, state_numbers)
  assets/            design system, avatar, logos (existing)
  docs/              these documents
```

### Port from `../janani_old/apps/web/src`
| Source | Use | Fix needed |
|---|---|---|
| `i18n/{en,hi,mr,gu,ta}.ts` | Seed strings for the reviewed languages | Remove birth-plan-in-onboarding strings; months-vs-weeks leftovers |
| `safety/rules.ts`, `safety/match.ts` | Danger-sign engine → `packages/shared` | `normalise()` bug; false-positive tests |
| `safety/ambulance.ts` | Number lookup | Returns `'102'`; replace with `state_numbers` table |
| `birthplan/answers.ts`, `flow.ts`, `validate.ts` | Parsers, skip-what's-known check-ins, phone/RCH validators | n/a |
| `lib/mothers.ts` | Priority sort for the ASHA list | Seed states differ; reseed |
| `public/assets/avatar/*.png`, logos | 15 avatar expressions | n/a |
| Git `8c350cb` Sarvam `stt`/`tts` functions | Request shapes | Deno → Node; pin the model; was as/hi/en only |
| `assets/README.md` | Design tokens, keyframes | Web → React Native styles |

The old audio is robotic gTTS keyed to the old scripts. **Regenerate all of it with Sarvam.**
