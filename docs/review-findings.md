# Janani: Independent Review Findings

Two independent reviews were run on the first draft of the design:
1. **An impartial judge**, asked to score the design and list its positives, negatives and fixes.
2. **A UX and service-design reviewer**, asked to make the flows easier to use for low-literacy rural mothers and for busy ASHAs.

This file records what they found and how the final design ([architecture.md](architecture.md), [user-flows.md](user-flows.md)) resolves each point.

## Judge scores (on the first draft, before fixes)

| Dimension | Score | Reason |
|---|---|---|
| Fit for rural, low-literacy mothers | 6/10 | A real problem and the right ASHA link, but too much text: schemes, documents, offices |
| Voice-first quality | 6/10 | Read-back, highlighted options and a typing fallback are good. The SOS step clashed with the phone call; 12 languages had poor or no voice. |
| Safety and clinical risk | 4/10 | Rules-first is right, but the danger matcher had a bug, 17 languages had no rules, consent came last, and anyone could become an ASHA |
| Feasible in 1 week | 3/10 | As written, roughly 4–6 weeks of work |
| Demo-ability | 6/10 | Strong moments (SMS reaching a judge's phone, translated chat), but needs an Android build and is limited by the Twilio trial |
| Scalability and privacy | 5/10 | Row-level security in a Mumbai region is good; role spoofing, shared phones and a public location link are not |

## Positives
- Danger signs are matched by rules, never by the LLM alone. SOS advice comes from pre-approved scripts.
- Answers are read back before saving. This matters because Sarvam STT returns no confidence score.
- Scheme eligibility comes from a deterministic rules engine over hand-checked JSON; Claude only explains it.
- Voice in and voice out each have a clear fallback chain.
- The design is honest about platform limits: iOS can't auto-dial or send SMS silently, the Twilio trial and DLT have limits, and 108 has no API.
- Static audio is generated at build time, which protects the ₹100 Sarvam credit.
- The ASHA list is ordered urgent first and shows schemes she is eligible for but hasn't applied to.
- One codebase serves both roles, with types shared between the app and the server.

## Negatives and resolutions

| # | Severity | Problem | Resolution in the final design |
|---|---|---|---|
| 1 | Critical | **The danger matcher is broken** (see below) | Fix `normalise()`, add false-positive tests in 5 languages |
| 2 | Critical | **The SOS sequence can't work.** Once 108 is dialled, the call holds the microphone and the app goes to the background, so "describe your state" can't run at the same time | Reordered: tap → 5 s countdown with picture buttons and an open mic → alerts → "what to tell 108" card → call → "help is coming" screen |
| 3 | High | **Consent came last.** The DPDP Act needs notice and consent before data is collected; minors need a guardian | Spoken consent right after choosing the language; guardian path for minors; "delete my data"; consent version stored |
| 4 | High | **The ASHA role was self-selected**, which makes row-level security pointless | Seeded allow-list of ASHA phone numbers; the server assigns the role |
| 5 | High | **No danger rules for 17 languages**, leaving the LLM as the only detector | Danger-sign picture grid in all 22 languages; voice detection stated as covering the 5 reviewed languages |
| 6 | High | **Scope too large** for 1 week | Supabase plus one Fastify API; `pg_cron` instead of pg-boss; health content in 5 languages; see [demo-scope.md](demo-scope.md) |
| 7 | Medium | **Slow voice loop** (STT → Opus → TTS on every turn) | Registration uses closed choices and on-device parsers; Claude is used only for Ask Janani (effort `low`) and summaries |
| 8 | Medium | **The birth plan had been dropped**, though it was the idea that scored and the thing that sets Janani apart | Kept as the "My plan" card, filled in through weekly check-ins |
| 9 | Medium | **Twilio trial / DLT limits**, and Supabase OTP needs a paid SMS provider | Verified numbers only; SIM SMS as the main offline channel; Supabase test numbers with a fixed OTP |
| 10 | Medium | **Expo Go can't do native SMS or calls**; a real iPhone needs a paid account | Dev build on day 1; sideloaded Android APK; iOS shown on the simulator |
| 11 | Medium | **Unreviewed machine-translated health content** in 22 languages | UI in 22 languages; health content reviewed in 5; others fall back to Hindi or English with a note |
| 12 | Medium | **Low-literacy UX gaps:** press-and-hold SOS, location permission before language, text-heavy schemes, shared phones | Tap with a countdown; language comes first; documents shown as icon cards; shared-phone mode |
| 13 | Medium | **Public location link**, no retention policy | Token expires when resolved or after 2 h; audio deleted after transcription; data-flow notice |
| 14 | Low | Hackathon rules unresolved | Confirmed: this is the finale, keys are allowed, demo on the team's own devices; Wispr Flow is used only as a dev tool |

### Critical bug: danger matcher
`janani_old/apps/web/src/safety/match.ts` line 2:

```ts
return text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ')...
```

Indian scripts write vowel signs as Unicode category `\p{M}` (combining marks), and this regex strips them. As a result:
- खाना (food) and खून (blood) both become `"ख न"`
- दूर (far) and दौरा (seizure) both become `"द र"`

So "the hospital is far" can raise a seizure alarm.

**Fix:** apply `text.normalize('NFC')`, then strip only `\p{P}` and `\p{S}`, keeping `\p{M}`. Add true-positive and false-positive tests for all 5 reviewed languages before porting.

Also: `safety/ambulance.ts` returns `'102'` for SOS. Replace it with the `state_numbers` table: 108 for SOS, 102 for planned transport.

### Corrections to the first draft
- Sarvam's 11 TTS languages **include English**. That means 10 scheduled languages are covered and **12** need device TTS (not 11).
- The "Assamese returns 422" error came from the old Edge Function's own guard, not from Sarvam.
- The old 5-language audio is gTTS (robotic) and keyed to the old scripts, so it must be regenerated. Only 14 human-recorded Tamil clips exist.
- The old Sarvam code (git `8c350cb`) is Deno Edge Functions, defaults to `saaras:v4`, and supports only as/hi/en.

## UX reviewer: top improvements adopted

| # | Improvement | Effort |
|---|---|---|
| 1 | **Two ways into registration.** The ASHA adds the mother in about 60 s and she only confirms, or she signs up herself with at most 8 questions that the ASHA verifies. | M |
| 2 | **SOS: tap plus a 5 s countdown**, picture buttons and an open mic before the call, then a "help is coming" screen | M |
| 3 | **Answer by tapping with voice as the guide.** At most 4 tiles plus "don't know"; tapping stops the speech; phone numbers come from the contacts picker, never from speech | S |
| 4 | **Date ladder** (card photo, period month by festival or season, months, baby movement), with a confidence level the ASHA verifies | S |
| 5 | **Home shows one "next thing to do"** and plays a 15 s daily briefing; months shown before weeks | S |
| 6 | **ASHA "Today" view grouped by action**, with one-tap ways to close each task | M |
| 7 | **Reminders she can hear:** the notification plays audio when opened, plus a voice call the day before a check-up | S–M |
| 8 | **One mic, and danger detection on every voice channel**, chat included | S |
| 9 | **Shared-phone mode**, and an SMS telling each emergency contact they were added | S |
| 10 | **Schemes shown as "money you can get, the next step, what to bring and where"**, with JSSK first | S |

## Platform and vendor research (Dec 2026)
- **Sarvam:**
  - Saaras v3 speech-to-text covers 22 languages + English.
  - Bulbul v3 voice covers 11 (10 scheduled languages + English).
  - REST speech-to-text accepts m4a, wav, mp3 and other formats, for clips under 30 s.
  - New accounts get ₹100 of credit (down from ₹1,000).
  - Sarvam-30B is deprecated; Sarvam-105B is OpenAI-compatible and paid.
- **Twilio:**
  - Trial accounts reach only verified numbers (up to 5), may be limited to the sign-up country, and add a trial notice to calls.
  - Domestic SMS in India needs DLT registration; the international route doesn't but may be filtered.
- **AI4Bharat Indic Parler-TTS:** officially supports 20 Indian languages + English (Kashmiri and Punjabi unofficially). It is open weights, so it needs a GPU to self-host.
- **Bhashini:** a government platform for 22 languages (speech recognition, voice, translation). Sign-up is free and it suits low volumes; check its terms before production use.
- **Free LLM tiers:**
  - Gemini: quotas were cut in 2026, and free-tier prompts may be used for training.
  - Groq: tight token-per-minute limits.
  - OpenRouter free models: may log prompts.
  - Claude: no free API tier.
