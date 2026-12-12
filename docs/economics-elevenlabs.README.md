# Janani — Economics (ElevenLabs voice stack)

> Slides 1–3 reproduced in their original format, with the voice stack switched from
> **Sarvam** to **ElevenLabs** (Scribe v3 STT + Flash v2.5 TTS). USD converted at **₹88/USD**.
> Only the two voice cost lines change; price, margin and market size are unchanged
> (Flash keeps cost at ~₹190). See the note at the end for nationwide operating cost.

---

## Slide 1 — BUSINESS MODEL
### Mothers never pay. Funders of maternal health do.

| Who pays, in the order we pursue them | Why they pay | Price |
|---|---|---|
| 1 · CSR and health foundations | Large companies must spend 2% of profit on CSR; maternal health qualifies | Funded district pilots |
| 2 · Tea estates, plantations, factories | They already provide maternity care for women workers | ₹500 per worker pregnancy |
| 3 · State health missions (NHM) | Facility births and check-ups are what states are measured on | ₹500 per enrolled pregnancy |
| 4 · Insurers, hospital networks (later) | Better antenatal care means fewer costly emergencies | Per member enrolled |

| ₹500 | ~₹190 | ~60% |
|---|---|---|
| price per pregnancy (proposed) | our modelled cost per pregnancy | gross margin |

---

## Slide 2 — UNIT ECONOMICS
### About ₹190 to serve one pregnancy

| Cost line (28 weekly calls of 5 minutes) | Basis | Per call | Per pregnancy |
|---|---|---|---|
| Speech-to-text (ElevenLabs Scribe v3) | ~2.5 min of her speech at $0.22 per hour (~₹19) | ₹0.80 | ₹23 |
| Janani's voice (ElevenLabs Flash v2.5) | ~1,000 new characters at $0.04 per 1,000 (~₹3.5); fixed lines reused | ₹3.50 | ₹99 |
| Conversation model | Short turns on a small model (our assumption) | ₹1.50 | ₹42 |
| SOS SMS and alerts | A few messages near delivery | – | ₹5 |
| Hosting, storage, voice notes | Shared server and database | – | ₹20 |
| **Total** | **About ₹27 a month over a 7-month pregnancy** | **~₹6** | **~₹189** |

**At ₹500 a pregnancy that is a ~62% gross margin, and scripted mode (no AI model) cuts cost to about ₹147.**

_Modelled from ElevenLabs' published API prices and our prototype's call design; to be replaced with logged usage from the pilot._

> Premium alternative — **ElevenLabs Multilingual v2** TTS at $0.08/1,000 chars raises the voice
> line to ₹197, total ~₹287 per pregnancy, and gross margin falls to ~43%. Verify Indic (Tamil/
> Marathi/Bengali) quality on **Flash v2.5** before committing, since that drives the choice.

---

## Slide 3 — MARKET
### A ₹550 crore a year market in our first four languages
_(Revenue / market size — unchanged by the voice vendor, since price stays ₹500.)_

| TOTAL | SERVICEABLE | YEAR-3 TARGET |
|---|---|---|
| **₹1,275 cr** | **₹550 cr** | **₹10 cr** |
| 2.55 crore births a year × ₹500 per pregnancy | ~1.1 crore rural births a year in Hindi, Tamil, Marathi and Bengali × ₹500 | 2 lakh pregnancies a year through one state contract (our target) |

**Every new language opens another state. After pregnancy, the same ASHA channel sells newborn care, vaccination and TB follow-ups.**

---

## Note — Nationwide operating cost (ElevenLabs Flash vs Sarvam)

| Scale | Sarvam (₹186/preg) | ElevenLabs Flash (₹189/preg) | ElevenLabs Multilingual v2 (₹287/preg) |
|---|---|---|---|
| Nationwide — 2.55 cr births (TAM) | ₹474 cr/yr | ₹482 cr/yr | ₹732 cr/yr |
| Serviceable — 1.1 cr rural births | ₹205 cr/yr | ₹208 cr/yr | ₹316 cr/yr |
| Year-3 target — 2 lakh pregnancies | ₹3.72 cr/yr | ₹3.78 cr/yr | ₹5.74 cr/yr |

Switching to **ElevenLabs Flash is ~break-even** with Sarvam (+₹3/pregnancy; +~₹8 cr at full
nationwide scale): Scribe STT is cheaper, Flash TTS is marginally dearer. **Multilingual v2** is
the expensive path and breaks the ~60% margin claim.

_Rates: ElevenLabs API TTS $0.08/1k (Multilingual v2) & $0.04/1k (Flash v2.5); Scribe v3 STT
$0.20/hr batch, $0.22/hr realtime. Converted at ₹88/USD (Dec 2026). Self-serve list prices —
enterprise volume pricing would be lower._
