# Janani Project Rules

## Voice-First UX & Spoken Option Highlighting

Janani is a **voice-controlled** application built for low-literacy mothers and ASHA workers. Follow these rules across all user-facing flows:

1. **Always speak and highlight selectable options:**
   - Whenever presenting choices (language tiles, ASHA names, family relations, yes/no tiles, check-in options, etc.), speak the prompt and then read each option aloud one by one while highlighting the active option (`active` prop on `Tile` / `sayOptions` / `sayTiles`) so the user knows which option to tap or say.
   - Stop speech and clear the highlight immediately if the user taps an option or starts speaking.

2. **Minimal touchscreen interaction (voice-controlled progression):**
   - Do not expect the user to tap the screen to proceed to the next step.
   - Automatically start listening after speaking a prompt or list of options, and automatically advance after spoken confirmation or intro lines where appropriate. Keep buttons and tiles as accessible touch fallbacks.

3. **Explain who the ASHA is before asking her to choose:**
   - Before reading or prompting for ASHA selection, always speak `onb.confirm.ashaExplain` aloud to explain in plain words who the ASHA (local health sister) is and how she helps, then speak and highlight each nearby ASHA's name.

## Global Voice Input Rules

4. **Never require tapping the mic first:**
   - Whenever there is a question, the app must voice it out first and then wait for the answer (screens with no input wait 3 seconds after speaking, then continue).
   - The mic button is always an **orange circle (`colors.saffron`, #F08A1C) with a white microphone icon**.

5. **Live transcript in the text field:**
   - Whenever the user answers by voice, show what the system captured, word by word, inside the screen's text field (`Field`) so she can see exactly what was heard (and correct it by typing if needed).

6. **Automatic listening with fixed timing:**
   - When speech is required, enable the mic automatically right after the question is spoken — never require a tap.
   - Listening UI: the orange mic with an orange shadow that expands and contracts around it (`MicButton` with `phase="listening"`).
   - Wait up to **10 seconds** for her to start speaking. Once she starts within those 10 seconds, keep listening until there has been **2 seconds of silence**.
   - If she has not responded in 10 seconds, **ask the question again** and wait **another 10 seconds**. After that, stop auto-listening and leave the mic, tiles and text field as tap/type fallbacks.
   - Timing lives in `ENDPOINT_DEFAULTS` (`packages/shared/src/voice/endpoint.ts`): `noSpeechMs: 10000`, `silenceMs: 2000`.

7. **Optional confirmation per field:**
   - Fields can opt in to a confirmation step (`confirmModify`). Which fields use it is decided by the product owner each time a new field is added — ask if unspecified.
   - After capturing the answer, read it back warmly and ask *"Did I say it right?"* / *"Is that right?"* (e.g. `onb.name.readback`, `onb.months.readback`, `onb.phone.readback`).
   - Listen for **3 seconds**. No input or **"yes"** → treat as confirmed and continue to the next question. **"No"** → clear the field and ask the question again.
