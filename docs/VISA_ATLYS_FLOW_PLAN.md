# Atlys (`atlys.com/en-IN`) Live Walkthrough & Implementation Plan

Based on the live browser walkthrough of:
- **e-Visa:** `atlys.com/en-IN/visa/vietnam-visa` → `trip?step=workbench` & `dubai-visa`
- **Sticker Visa (Appointment + Doorstep):** `atlys.com/en-IN/visa/france-visa` (6-step Wisp funnel) & `japan-visa` (pincode + profession checklist)

---

## 1. Live Atlys Flow vs. Current TravelPulse Visa Module

| Feature / Step | Atlys Live Flow (`atlys.com/en-IN`) | Current TravelPulse `VisaModule.tsx` | Planned Upgrade |
|---|---|---|---|
| **e-Visa Step 1: Travel Time Modal** | `Choose your travel time` opens modal: `When do you plan to travel?` → `Fixed Dates` calendar vs `Flexible` → `Proceed to Application` | Jumps straight to `ocr_form` | Add **Travel Time Modal** (`Fixed Dates` vs `Flexible`) before entering the e-Visa Workbench |
| **e-Visa Step 2: Workbench** | Dedicated header (`Compare with agents near you` rejection-cover slider, `FAQ`), `Where do we deliver your E-Visa?` (Email + Phone + inline OTP), and per-traveler `Upload Photo` + `Upload Passport` cards with `View requirements` | Single flat form | Upgrade `ocr_form` for e-Visa to the **Atlys Workbench** layout with `Compare Agents` modal, inline phone/OTP verification option, and side-by-side Photo + Passport upload cards |
| **Sticker Visa: 6-Step Guided Funnel** | `1/6 Purpose & Travellers` → `2/6 VFS City & Appointment Slot` → `3/6 Travel Dates (embassy buffer enforced)` → `4/6 Passport Scan + Eligibility ("Visited in last 5 yrs?") + Profession Type` → `5/6 Doorstep Pickup / Contact` → `6/6 Checkout` | Reuses the e-Visa `ocr_form` | Build a dedicated **6-Step Sticker Visa Funnel (`1/6` → `6/6`)** with progress bar, VFS slot picker, pincode serviceability check, profession-based doc checklist, and `Visited in last 5 years?` eligibility check |
| **Sticker Expert Widget** | Persistent `Talk to our <Country> visa expert — Call me` bar inside the funnel | Only on Country Detail page | Keep persistent **Talk to Visa Expert** callback pill inside the Sticker Funnel |

---

## 2. Implementation Phases

### Phase A — e-Visa Travel Time Modal & Workbench (`VisaModule.tsx`)
1. **Travel Time Modal**: Clicking `Start Visa Application` on an e-Visa country opens a clean modal with `Fixed Dates` (date picker enforcing SLA buffer) and `Flexible` (`Within 30 / 60 / 90 days`), then transitions to the Workbench.
2. **Atlys Workbench**:
   - Top bar with `Delivered on <date>`, Traveller `- / +` stepper, `Compare with agents` interactive modal (trip cost slider showing Atlys 100% rejection cover vs local agents), and `FAQ` drawer.
   - `Where do we deliver your E-Visa?` card (Email + Mobile with optional inline 6-digit verification).
   - Per-traveler **`Upload Photo`** (`View requirements` popover) & **`Upload Passport`** (Tesseract ICAO MRZ OCR + `View requirements`) cards + auto-filled biodata review.

### Phase B — 6-Step Sticker Visa Funnel (`VisaModule.tsx`)
1. **Step 1/6 (Purpose & Travellers)**: Select travel purpose (`Tourism`, `Business`, `Family Visit`) & confirm traveler count.
2. **Step 2/6 (VFS Appointment / Pincode Check)**:
   - For appointment countries (France/Schengen, UK, US): Select VFS city + earliest available appointment date slot (`Confirm <Date>, <City>`).
   - Check doorstep courier pincode serviceability (6-digit Indian pincode validator).
3. **Step 3/6 (Travel Dates Range)**: Select Departure & Return dates (with embassy SLA buffer dates disabled).
4. **Step 4/6 (Documents & Eligibility)**:
   - Passport upload / Live MRZ OCR + optional **"Upload from Phone" QR sync** preview.
   - Eligibility question (`Visited Schengen / destination in the last 5 years?` Yes/No) + **Profession Type** (`Salaried`, `Self-Employed`, `Student`, `Retired`) showing tailored required documents (ITR, 6-month bank statement, NOC, etc.).
5. **Step 5/6 (Doorstep Pickup & Contact)**: Pickup address, slot (`Morning / Afternoon / Evening`), email & phone.
6. **Step 6/6 (Review & Secure Checkout)**: Full summary, `Save & Submit` to `POST /api/visa-applications`, and open Razorpay / Secure Checkout.

### Phase C — Backend & Verification
1. Persist `travelPurpose`, `appointmentCity`, `appointmentDate`, `visitedRecently`, and `professionType` on `VisaApplication.model.ts` + `POST /api/visa-applications` so Super Admin sees the full Sticker Visa profile.
2. Verify `npm.cmd --prefix server run build`, `npm.cmd run build`, and `npx.cmd vitest run --pool=threads --no-file-parallelism`.
