# Voice-First Interaction & Spoken Option Highlighting Rules

Janani is a **voice-first** application designed for low-literacy mothers and rural health workers. Every screen and flow must follow these rules:

## 1. Always Speak and Highlight Selectable Options
Whenever a screen presents selectable options or tiles (for example: **language choices**, **ASHA names**, **family relations**, **yes/no choices**, or **check-in options**):
- First speak the prompt/question aloud in the user's language.
- Then **speak each option aloud one by one** while visually **highlighting** the currently spoken tile (using the `active` saffron/amber highlight style — `s.tileActive` / `sayOptions` / `sayTiles`).
- Clear the highlight (`-1`) once all options have been read or as soon as the user taps/speaks.

## 2. Voice-Controlled Progression (Minimal Touchscreen Interaction)
- Do **not** force the user to tap the screen just to start listening or advance to the next step.
- After finishing a spoken question or reading out options, **automatically start listening** for a spoken answer (while keeping the mic button and tiles available as a tap fallback).
- On introductory or confirmation screens where no input is needed (or once spoken confirmation is heard), advance automatically after speech finishes.

## 3. Explain Domain Terms Before Asking
- Before asking a mother to choose an **ASHA**, always **explain out loud who an ASHA is** in plain, warm language (`onb.confirm.ashaExplain` — e.g., *"Pick a local health sister near you — she helps with check-ups and emergencies."*) before reading and highlighting the ASHA names.


## 4. Never Require Tapping the Mic First
- If there is a question, voice it out first, then wait for the answer. Screens with no input wait 3 seconds after speaking, then continue.
- The mic button is always an **orange circle (`colors.saffron`, #F08A1C) with a white microphone icon**.

## 5. Live Transcript in the Text Field
- Whenever the user gives voice input, show the live transcript in the screen's text field (`Field`) so she sees exactly what was captured, and can correct it by typing.

## 6. Automatic Listening Timing
- Enable the mic automatically when speech is required. Listening UI: orange mic with an orange shadow expanding and contracting around it (`MicButton phase="listening"`).
- Wait **10 s** for speech to start; once she starts, listen until **2 s of silence** (`ENDPOINT_DEFAULTS`: `noSpeechMs: 10000`, `silenceMs: 2000`).
- No response in 10 s → ask the question again and wait another 10 s. Still nothing → stop auto-listening; mic, tiles and text field remain as fallbacks.

## 7. Optional Confirmation (`confirmModify`)
- Decided per field by the product owner whenever a new field is added (ask if unspecified).
- After the answer, read it back warmly and ask *"Did I say it right?"* / *"Is that right?"* (`onb.name.readback`, `onb.months.readback`, `onb.phone.readback`).
- Wait **3 s**: silence or **"yes"** → confirmed, continue to the next question. **"No"** → clear and ask again.
