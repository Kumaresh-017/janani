# Slide 1 — BUSINESS MODEL
## Mothers never pay. Funders of maternal health do.

| Who pays, in the order we pursue them | Why they pay | Price |
|---|---|---|
| 1 · CSR and health foundations | Large companies must spend 2% of profit on CSR; maternal health qualifies | Funded district pilots |
| 2 · Tea estates, plantations, factories | They already provide maternity care for women workers | ₹500 per worker pregnancy |
| 3 · State health missions (NHM) | Facility births and check-ups are what states are measured on | ₹500 per enrolled pregnancy |
| 4 · Insurers, hospital networks (later) | Better antenatal care means fewer costly emergencies | Per member enrolled |

- **₹500** — price per pregnancy (proposed)
- **~₹248** — our modelled cost per pregnancy
- **~50%** — gross margin

---

# Slide 2 — UNIT ECONOMICS
## About ₹248 to serve one pregnancy

| Cost line (28 weekly calls of 5 minutes) | Basis | Per call | Per pregnancy |
|---|---|---|---|
| Speech-to-text (ElevenLabs Scribe) | ~2.5 min of her speech at $0.22 per hour (~₹19.4/hr) | ₹0.81 | ₹23 |
| Janani's voice (ElevenLabs Flash v2.5) | ~1,000 new characters at $0.04 per 1,000 (~₹3.52/1k); fixed lines reused | ₹3.52 | ₹99 |
| Conversation model | Short turns on a small model (our assumption) | ₹1.50 | ₹42 |
| Twilio Voice (ANC reminders & SOS calls) | ~5 min India mobile outbound at $0.045 per minute (~₹3.96/min) | – | ₹20 |
| SOS SMS and alerts (Twilio India) | ~6 messages at $0.0832 per segment (~₹7.32/SMS) | – | ₹44 |
| Hosting, storage, voice notes | Production server, database and storage (AWS Mumbai + Supabase) | – | ₹20 |
| **Total** | **About ₹35 a month over a 7-month pregnancy** | **~₹8.86** | **~₹248** |

**At ₹500 a pregnancy that is a ~50% gross margin, and scripted mode (no AI model) cuts cost to about ₹206.**

_Modelled from ElevenLabs' and Twilio's published API prices (at ₹88/USD) and our prototype's call design; to be replaced with logged usage from the pilot._

---

# Slide 3 — MARKET
## A ₹550 crore a year market in our first four languages

- **TOTAL: ₹1,275 cr**
  2.55 crore births a year × ₹500 per pregnancy *(operating cost: ₹632.4 cr/yr)*
- **SERVICEABLE: ₹550 cr**
  ~1.1 crore rural births a year in Hindi, Tamil, Marathi and Bengali × ₹500 *(operating cost: ₹272.8 cr/yr)*
- **YEAR-3 TARGET: ₹10 cr**
  2 lakh pregnancies a year through one state contract (our target) *(operating cost: ₹4.96 cr/yr)*

**Every new language opens another state. After pregnancy, the same ASHA channel sells newborn care, vaccination and TB follow-ups.**
