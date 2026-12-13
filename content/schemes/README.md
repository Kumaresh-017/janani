# Scheme data

"Money you can get" on Home is computed from these files by the rules engine
(`packages/shared/src/schemes/engine.ts`). Claude never decides eligibility.

| File | Scope | Check |
|---|---|---|
| `central.json` | JSSK, JSY (LPS and HPS), PMMVY (first child, girl child), PMSMA, PM-JAY | Amounts and rules checked against NHM, myScheme and PMSMA pages on 2026-12-10 |
| `TN.json` | Dr. Muthulakshmi Reddy Maternity Benefit Scheme | ₹18,000 total and age 19+ agree across sources; the instalment schedule and income test do not (see `review`) |
| `KA.json` | Prasooti Araike Yojana, Mathrupoorna, Madilu Kit | Matches the Kannada government-schemes chat script; confirm current Prasooti Araike split on Karnataka HFW portal before demo |
| `MP.json` | Mukhyamantri Shramik Seva Prasuti Sahayata Yojana (Sambal) | ₹16,000 (₹4,000 + ₹12,000) for Sambal card holders, up to 2 children; confirm on sambal.mp.gov.in before demo |
| `GJ.json` | Namo Shree Yojana | Lighter check; secondary sources |
| `MH.json` | Maharashtra JSY, Amrut Aahar, Majhi Kanya Bhagyashree | MH is a High Performing State (JSY for BPL/SC/ST); construction worker welfare board noted in chat script |
| `government-schemes-chat-script.md` | Tamil (TN), Kannada (KA), Marathi (MH), Hindi (MP) chat scripts | Loaded into Claude's system prompt before answering mothers' government-scheme queries in `POST /ask` |
| Uttar Pradesh, Bihar, Assam | Low Performing States: JSY for every mother who delivers in a facility | Central schemes cover them. Assam's tea-garden wage compensation (₹12,000) needs a "tea garden worker" fact the app doesn't ask yet. |

## Format
Each entry has the engine's fields (`id`, `level`, `state`, `kind`, `amount`, `rules`, `documents`, `office`, `steps`, `priority`, `source`) plus:
- `name`, `say`, `next`: what she sees and hears, in the 5 supported languages: Kannada (`kn`), Tamil (`ta`), Hindi (`hi`), Marathi (`mr`), and English (`en`) (spoken style; reviewers check "would a neighbour say it this way?")
- `benefit`: the English summary for the ASHA and reviewers
- `review` (optional): what still needs an official check

`npm run db:seed` mirrors these files into the `schemes` table for the ASHA side.
