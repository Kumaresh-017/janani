# Janani: User Flows

> The design assumes the mother lives in a rural area and may have low literacy, little experience with technology and little knowledge of pregnancy. She may share her phone, live in a noisy home and have patchy internet. Every flow therefore leads with voice, falls back to picture tiles, and leaves typing as the last resort.
> See [architecture.md](architecture.md) for the systems behind these flows.

## Voice-UX rules (apply everywhere)

| Rule | Detail |
|---|---|
| Turn-taking | When the mic opens: a short tone, a buzz and a green ring. Her turn ends after 1.2–1.5 s of silence; one answer is capped at 15 s. |
| Barge-in | Tapping the mic or any tile stops Janani immediately. No voice barge-in, because of echo and household noise. |
| Silence | After 7 s, ask again, shorter. After 2 misses, switch to tiles only. After 3, save what she has and say "Selvi akka will help you with this." She is never left stuck. |
| Read-back | Explicit read-back only for names and numbers; phone numbers are read in groups (98765 43210). Taps get a light confirmation ("Okay, first baby"). |
| Speech style | One question per turn, 12 words or fewer, everyday spoken words (not written language), normal speed (slowed speech sounded robotic in listening tests), months rather than weeks, always use her name. |
| Visual | Every icon has a word and every word has an icon. Colour never carries meaning alone (✓/✗ as well). Touch targets of 56 dp or more. A replay button on every screen. Fixed red SOS button in the same place everywhere. |
| Fallback order | Voice, then tiles, then "ask family or your ASHA to help". The keyboard sits behind a small "Type" chip. |
| Family | A family member can answer for her ("Can someone help you?"). The plan can be read aloud to them. |

---

## 1. First open → registration

```mermaid
flowchart TD
  A[Open app] --> L[Language tiles<br/>state's 2-3 langs + Hindi + English<br/>each tile speaks its own name<br/>'More' → all 22]
  L --> C[Spoken consent<br/>'Your ASHA and the people you choose will see this. Okay?']
  C -->|No| X[Explain + offer ASHA help; nothing stored]
  C -->|Yes| O[Phone OTP<br/>auto-read on Android]
  O --> R{Server: who is this number?}
  R -->|ASHA allow-list| ASHA[ASHA Today view]
  R -->|Invited by ASHA<br/>Door A| DA["'Are you Lakshmi from Melur?<br/>Selvi akka added you.'"]
  DA -->|Yes| MQ[Ask only the missing Day-1 questions]
  R -->|New number<br/>Door B| Q[Day-1 questions<br/>max 8, about 3 min]
  MQ --> H[Home]
  Q --> V[Record goes to the ASHA's 'Verify' queue] --> H
```

### Day-1 questions (Door B; Door A asks only what is missing)

| # | Janani asks | Input type | Notes |
|---|---|---|---|
| 1 | "What should I call you?" | Name (voice → read-back → editable) | |
| 2 | "How many months pregnant are you?" | Number tiles 1–9 (growing-belly pictures) + "don't know" | "Don't know" starts the date ladder |
| 3 | "Is this your first baby?" | Yes/no icons | |
| 4 | "Are you in Melur?" (from GPS), then "Tell me a landmark near your house" | Yes/no + **voice clip** (not transcribed) | The clip is used by 108 and the ASHA |
| 5 | "Who is your ASHA akka?" | Photo cards of ASHAs near her + "don't know" | Skipped for Door A |
| 6 | "Who should I call if you need help?" | Contacts picker / dial pad + relation icons (husband, mother, mother-in-law, other) | That person gets an SMS saying they were added |
| 7 | "Do you have this card?" (her state's MCP/Mamta card shown) | Yes / no / not sure; if yes → photo of the first page | The ASHA reads LMP/EDD and RCH from the photo |
| 8 | "Does anyone else use this phone?" | Yes/no | Yes → shared-phone mode |

**Age and guardian consent:** the ASHA fills in her age. If the mother says she is under 18, the app goes to guardian consent.

### Date ladder (stop at the first step she can answer)
1. MCP card photo: the ASHA reads LMP/EDD from it (`edd_source = card`).
2. "Which month did your last period start?" Local month names together with festival and season pictures (Pongal, Diwali, Holi, harvest, monsoon), then early / middle / late (`lmp_month`).
3. Months pregnant (`months`).
4. "Has the baby started moving?" and "Is your belly showing?" give a trimester-level estimate (`estimate`).

Until the ASHA verifies the date, the app says "about 7 months" and reminders use a ±2-week window. The ASHA's list shows an "Unverified date" chip.

### RCH number
- She never has to speak 12 digits. The ASHA types the number from the card photo.
- If there is no card, set `rch_status = not_registered`.
  - Her to-do becomes "Go with Selvi akka to the sub-centre. Bring Aadhaar and passbook", shown as pictures.
  - The ASHA gets a "Register at RCH" task.

### Asked later in weekly check-ins (1–2 questions per talk)
- Birth plan, one item a week: transport, companion, money, hospital, blood donor
- Second emergency contact
- Delivery facility, picked from nearby facilities
- "When is the phone usually with you?", used to time reminders
- Previous complications
- Bank account and BPL/ration card, **asked only when a scheme needs them**

---

## 2. Home (mother)

```
┌──────────────────────────────────────┐
│ Lakshmi · 7th month (week 29)   🔁 ● │  header: months first, replay, offline dot
├──────────────────────────────────────┤
│ 👶 Baby is the size of a papaya       │  baby card
│ "Baby can hear your voice now"  ▶     │  big Play button
├──────────────────────────────────────┤
│ NEXT THING TO DO                      │  exactly one item
│ 📅 12 Dec · PHC Melur · ANC-3         │
│ [ 🔊 Hear ]            [ ✓ Done ]     │
├──────────────────────────────────────┤
│            🎤 Ask Janani              │  big mic
├──────────────────────────────────────┤  (below the fold)
│ My plan  🚗✓ 👩✓ 💰✗ 🏥✓ 🩸✗           │
│ My ASHA  [photo] Selvi  📞 💬(2)       │
│ Check-ups timeline (PMSMA on the 9th)  │
│ Money you can get: ₹5,000 PMMVY →     │
│   next step · 🪪 📘 📗 · Block office  │
│ When to call for help (7 pictures)    │
│ My papers (reports, insurance)        │
└──────────────────────────────────────┘
 Tabs: 🏠 Home · 👩‍⚕️ ASHA · 📁 My papers        🔴 SOS (fixed)
```

**How "Next thing to do" is chosen:** an overdue check-up, then a check-up within 3 days, then a missing birth-plan item, then a scheme step, then a tip.

**Auto-play:** on the first open of the day only, a briefing of 15 s or less (greeting, baby fact, next thing to do). It is off in shared-phone mode, and a mute toggle is available.

**Schemes:** shown as money she can get, with one next step, documents as pictures and the office to visit. JSSK always comes first: "Delivery, medicines and transport at a government hospital are free."

---

## 3. SOS

```mermaid
flowchart TD
  T[Tap SOS] --> S1[Full red screen<br/>5 s spoken countdown<br/>6 picture buttons + open mic<br/>big 'Stop, I'm okay']
  S1 -->|Stop| CANCEL[Cancelled · nothing sent]
  S1 -->|picture / speech / countdown ends| S2[SEND in parallel]
  S2 --> G[Last-known GPS now<br/>refine later]
  S2 --> ON{Online?}
  ON -->|Yes| API[POST /sos → push + Twilio SMS<br/>with live link to ASHA + contacts<br/>+ Twilio voice call to ASHA]
  ON -->|No| SIM[SIM SMS<br/>Android silent / iOS composer<br/>+ outbox]
  S2 --> CARD["Spoken card: '108 will ask where you are.<br/>Say: Melur, near Mariamman temple.'<br/>(stays as a notification)"]
  CARD --> CALL[Call 108<br/>Android direct · iOS dialer<br/>112 if it fails]
  CALL --> BACK{"Back in app:<br/>'Did you talk to the ambulance?'"}
  BACK -->|No| RETRY[Call again · Call 102 · Call ASHA]
  BACK -->|Yes| HELP[Help is coming screen<br/>✓ 108 · ✓ Murugan got SMS · ✓ Selvi akka is coming<br/>pre-approved first-aid audio in a loop<br/>get-ready list from birth plan]
  HELP --> END[Close: reached hospital / I'm okay / it was a mistake]
```

| Picture button | Category | First-aid script (pre-approved, never generated by the LLM) |
|---|---|---|
| Bleeding | `bleeding` | Lie on your left side, don't eat or drink, keep the MCP card ready |
| Pain / labour | `labour` | Time the pains, call your companion, get the hospital bag |
| Fits | `fits` | Family: turn her on her side, nothing in the mouth, stay with her |
| Baby not moving | `reduced_movement` | Lie on your left side, drink water, count movements; go now |
| Headache / swelling / blurred vision | `pre_eclampsia` | Rest, don't take any medicine on your own, go now |
| Fall / other | `other` | Stay still, wait for help |

**Server escalation (pg_cron every minute):** if the ASHA hasn't acknowledged within 3 min, call the ASHA again, then the next contact, then the PHC. For the demo the timer is 1 min. The live-location token expires when the SOS is resolved or after 2 h.

**Closing:** "It was a mistake" sends an "All OK" SMS with no blame. The ASHA can also close the event and record the outcome.

**No Claude in SOS.** Only rules and picture taps decide what happens.

---

## 4. Danger signs outside SOS

```mermaid
flowchart LR
  U[Any utterance or chat message] --> M{On-device danger rules<br/>5 reviewed languages}
  U2[Tap 'When to call for help'] --> GRID[Danger picture grid<br/>all 22 languages]
  M -->|match| OV[Danger overlay<br/>fixed safety message + 'SOS' + 'Call 108']
  GRID --> OV
  OV --> AL[Alert: danger_sign → ASHA, urgent]
  M -->|no match| CONT[Continue conversation]
```

---

## 5. Ask Janani and weekly check-in

- **One mic means "talk to Janani".**
  - Questions are answered only from curated content: the week guide, FAQs, schemes and her own schedule.
  - A question about a symptom or a medicine gets "I can't advise on that. I'll tell Selvi akka", and raises an alert.
  - "Tell Selvi akka …" sends the message to the ASHA chat.
- **Weekly check-in** (Phone-call mode screen, navy, no text):
  1. "How are you feeling?" (low mood raises a `low_mood` alert)
  2. This week's baby fact
  3. Check-ups: done or upcoming
  4. 1–2 questions about the birth plan or a scheme (skips anything already known; logic from `flow.ts`)
  5. Read-back of her plan
  6. Fixed safety message
  7. Goodbye
- **Reminders:**
  - A push notification with a picture icon and a generic title; opening it plays the message.
  - A Twilio voice call the day before a check-up, at the time she said the phone is usually with her.
  - PMSMA reminder on the 9th of every month.

---

## 6. ASHA flows

```mermaid
flowchart TD
  L[Login OTP · role from allow-list] --> T[Today view]
  T --> E[1 Emergencies now<br/>Ack · Call · Map]
  T --> V[2 Visit today<br/>due/missed check-ups · 37+ wks · new to verify<br/>grouped by village]
  T --> P[3 Paperwork batches<br/>'3 need PMMVY' · '2 missing RCH']
  T --> C[4 Unread chats]
  T --> ADD[+ Add mother<br/>name · phone · village · months<br/>about 60 s → SMS invite]
  V --> D[Mother detail]
  P --> D
  D --> NF[Needs from you<br/>verify date from card · add RCH<br/>check report photos → type Hb/BP/weight<br/>verify insurance]
  D --> LOOP[One-tap closers<br/>Visit done + voice note · Check-up done<br/>RCH added · Scheme applied/received · Date verified]
  LOOP --> MH[Mother's Home updates<br/>Janani tells her]
```

**Mother detail contains:**
- a header with month and a verified badge, risk chips and her language
- Call / Chat / Navigate / Log visit
- the ANC 1–4 timeline with report photos
- the 5-item plan
- a schemes table (eligible / applied / received, with documents and office)
- insurance (PM-JAY / state card)
- alert history
- Claude's short summaries of what she asked Janani

**SOS on the ASHA phone:**
- a full-screen alert and a phone call: "URGENT · Lakshmi · bleeding · 7 mo · 2.1 km"
- actions: Map / Navigate, Call mother, Call 108 for her, "I'm going" (which tells the mother)
- what has already gone out on each channel, her birth plan, blood group and risk flags
- an outcome form to close the event

**Chat:**
- Voice comes first on both sides. The ASHA sees her own transcript before sending.
- The mother hears "Selvi akka says…" in Janani's female voice, with the ASHA's photo on the message.
- Quick replies arrive already translated: "I'm coming", "Go to the PHC tomorrow", "Bring your MCP card".
- An urgent message still unread after 10 min is sent again as SMS.

---

## 7. Offline

| Works with no internet | How |
|---|---|
| SOS | SIM SMS + `tel:108` + bundled first-aid audio; queued in the outbox |
| Week guide | All 40 weeks bundled for her language (reviewed languages; others fall back) |
| FAQs | About 20 per reviewed language, browsed by picture category, with bundled audio or device TTS |
| Schedule and plan | expo-sqlite |
| Chat | Composed and queued; sent on reconnect |
| ASHA receiving alerts with no data | Twilio SMS and voice reach any phone |

---

## 8. Removed or simplified compared with the original brief and the old prototype
- **Removed:**
  - the role chooser (the server decides the role)
  - re-asking her phone number after OTP
  - the auto-advancing splash
  - the separate Meet Janani screen
  - the 12-dot progress bar
  - typing as the main fallback
  - press-and-hold SOS
  - asking "What's happening?" after the dialer opens
  - Claude in SOS and in registration parsing
- **Moved out of registration into check-ins:** birth plan questions, bank/BPL questions, the second contact, the delivery facility.
- **Scheme lists** became "money you can get + next step". **ASHA stat tiles** became today's action groups.
