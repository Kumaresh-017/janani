# Janani: Demo Scope and 1-Week Build Plan

The demo is for the hackathon finale. The team runs it on its own devices: a sideloaded Android APK, plus the iPhone simulator on a Mac. All API keys are allowed.

## Build for real
- Language picker: spoken tiles ordered by location, plus a full list of all 22 languages.
- Spoken consent, phone OTP, and both ways into registration (ASHA-added and self sign-up), with at most 8 questions.
- Home:
  - baby card
  - one "next thing to do"
  - "My plan" (birth plan)
  - check-up timeline
  - "Money you can get"
  - danger-sign pictures
- SOS from start to finish:
  - countdown with pictures and an open mic
  - server push, Twilio SMS and Twilio voice
  - SIM SMS when offline
  - the card telling her what to say to 108, then the 108 call
  - "Help is coming" screen with first-aid audio
  - escalation if the ASHA doesn't respond
  - live-location page
- ASHA:
  - Today view grouped by action
  - mother detail
  - one-tap actions that close a task
  - adding a mother
- Translated voice chat (Tamil ↔ Hindi) that plays the message aloud when tapped.
- Ask Janani, using Claude and answering only from curated content, with questions it can't answer passed to the ASHA.
- Offline FAQs, about 20 per reviewed language, with audio.
- One Twilio reminder call.

## Fake or seed
- OTP: Supabase test numbers with a fixed code.
- Reports and insurance: seed data, plus one live photo upload in the demo.
- SOS escalation timer: 1 minute instead of 3 in the demo.
- Scheme JSON:
  - checked in full for central schemes, Tamil Nadu and Maharashtra
  - Gujarat, Uttar Pradesh, Bihar and Assam seeded with less detail
- Seed data: 2 ASHAs (Selvi in Tamil Nadu, Sunita in Uttar Pradesh) and about 8 mothers spread across the 6 states.

## Cut
- Real calls and SMS on iOS. iOS can only open the dialer or a pre-filled message.
- Full offline sync: only the SOS and chat queues are kept.
- Reviewed health content beyond the 5 languages.

## Risks
| Risk | Mitigation |
|---|---|
| Assamese and Maithili (Assam, Bihar) have no Sarvam voice, and phones often have no voice for them either | Demo those states in Hindi or English; show text-only mode honestly |
| Twilio trial only reaches verified numbers | Verify the teammates' and a judge-volunteer's numbers before the demo; SIM SMS as backup |
| Venue Wi-Fi fails | The airplane-mode SOS and offline FAQs become part of the demo |
| Sarvam credit runs out | Pre-generate all static audio; top up before the demo |
| Pressing SOS during rehearsal dials real 108 | Use a `DEMO_EMERGENCY_NUMBER` env override when rehearsing |

## Day plan (about 3 people)

| Day | Track A: Mobile | Track B: API and data | Track C: Content and voice |
|---|---|---|---|
| D1 | Expo dev build running on the Android phone; navigation shell; design tokens | Supabase schema, RLS and seed; Fastify on App Runner; `/stt` and `/tts` | Port i18n; fix the danger matcher and add tests; start the 40-week table |
| D2 | Language picker, consent, OTP, Day-1 questions (both ways in) | `/mothers/invite`, role from the allow-list, `/schemes/eligible` rules engine | Translate UI into 22 languages; record question prompts with Sarvam |
| D3 | Home: baby card, next thing to do, plan, check-ups, money | Check-ups and reminder jobs (`pg_cron`) | Week content in 5 languages; scheme JSON for central + TN + MH |
| D4 | SOS screens; Android native SMS and call module | `/sos`, Twilio SMS and voice, escalation, `/loc/:token` | First-aid scripts and audio; danger picture grid |
| D5 | ASHA Today view, mother detail, add mother, photo upload | `/asha/today`, closing actions, Storage policies | Seed mothers across 6 states; lighter scheme JSON for GJ/UP/BR/AS |
| D6 | Chat UI, Ask Janani mic, offline FAQ browser | `/chat/send` translation pipeline, `/ask` (Claude), reminder call | FAQs with audio; Claude prompt and curated context |
| D7 | Polish, Phone-call mode screen, APK build | Load and failure drills | Demo script, rehearsal, airplane-mode drill |

## Demo script (about 3 minutes)
1. **Language and registration (40 s).** The phone suggests Tamil from its location, and the tile speaks its name. Spoken consent, then Door A: "Are you Lakshmi? Selvi akka added you." Two taps and she is on Home.
2. **Home (30 s).** The daily briefing plays: baby is the size of a papaya, ANC-3 on the 12th at Melur PHC. "Money you can get" shows JSSK and PMMVY with their documents.
3. **Ask Janani (20 s).** "Can I eat papaya?" gets a curated answer. "I have a headache and swelling" brings up the danger overlay, and the ASHA gets an alert.
4. **Chat (30 s).** The ASHA speaks Hindi, the mother sees Tamil, taps it and hears it read aloud.
5. **SOS, offline (50 s).** Airplane mode on, tap SOS, tap the "bleeding" picture. A SIM SMS reaches a judge's phone, the 108 card appears, the dialer opens (with a demo number), then "help is coming" with first-aid audio.
6. **ASHA side (30 s).** Back online: the urgent alert, the live map, Ack, and the mother's screen shows "Selvi akka is coming".

## Verification checklist
- [ ] Unit tests pass: danger matcher true and false alarms in 5 languages, scheme rules engine, date ladder
- [ ] RLS: a mother can't read another mother's rows; an ASHA sees only her assigned mothers
- [ ] Airplane mode on Android: SOS SIM SMS arrives, the dialer opens, first-aid audio plays, FAQs play
- [ ] Online: Twilio SMS and voice reach a verified phone; the ASHA gets a push; Ack updates the mother's screen
- [ ] Chat Tamil ↔ Hindi round trip, with audio when tapped
- [ ] Assamese falls back to device TTS or text-only, with a notice
- [ ] The full mother flow runs on the iPhone simulator (composer and dialer open)
- [ ] The live-location page expires after the SOS is resolved
