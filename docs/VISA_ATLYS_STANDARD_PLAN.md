# Visa Module — Atlys.com (`atlys.com/en-IN`) Standard Process Plan

**Goal:** Upgrade the TravelPulse Visa module to match **Atlys.com (`atlys.com/en-IN`)** UX and industry standards across **e-Visa**, **Sticker Visa (Doorstep Pickup & Delivery)**, and **AI Passport MRZ OCR**, backed by full **Express + MongoDB** persistence and **Super Admin** operations.

---

## Current Audit Summary

| Area | Current State | Gap to Atlys / Industry Standard |
|---|---|---|
| **Backend Persistence** | Frontend-only (`AppContext` + `localStorage`) | No `VisaDestination` or `VisaApplication` MongoDB models or `/api/visas` routes |
| **Passport OCR** | 3 hardcoded `SAMPLE_PASSPORTS` buttons | No real file upload, no ICAO 9303 MRZ parser/checksum validator, no 6-month validity check, no biometric photo upload |
| **e-Visa vs Sticker Flow** | Basic toggle & doorstep address form | Missing multi-traveler support, sticky Atlys pricing/guarantee sidebar, courier AWB tracking, and step-by-step visual process |
| **Status & Payment** | `setTimeout` auto-approves in 4 seconds | Needs real payment gate + genuine status pipeline (`docs_uploaded` → `ocr_verified` → `embassy_processing` → `approved` / `rejected`) managed by Admin |
| **Admin Workbench** | Local-only CRUD & status dropdown | Needs MongoDB sync, courier AWB input for Sticker visas, and e-Visa issuance controls |
| **My Trips & Tracking** | Local lookup only | Needs backend `/track/:trackingId` endpoint + `MyTripsDrawer` integration |

---

## Phased Execution Plan

### Phase 1 — Backend Models, Seed Data & REST API (`server/src/`)
1. **Models:**
   - `server/src/models/VisaDestination.model.ts` — countryName, countryCode, flag, region, category (`popular | instant_evisa | sticker | on_arrival`), guaranteeSlaDays, approvalRate, supportsStickerVisa, vfsCenters, rejectionRefundPolicy, options (`title, visaType: 'evisa' | 'sticker', stayDuration, validity, processingTime, govFee`), requirements (`id, label, description, mandatory, appliesTo`).
   - `server/src/models/VisaApplication.model.ts` — trackingId (`VIS-YYYY-XXXX`), destinationId, country, visaType, flowType (`evisa | sticker`), applicants (`fullName, passportNumber, nationality, dob, expiryDate, gender, mrzLine1, mrzLine2, photoUploaded`), applicantEmail, applicantPhone, travelDate, govFeeUSD, platformFeeUSD, courierFeeUSD, totalAmountUSD, paymentStatus (`pending | paid`), razorpayOrderId, status (`draft | docs_uploaded | ocr_verified | embassy_processing | courier_dispatched | approved | rejected`), courierAwb, doorstepAddress, guaranteedDeliveryDate, timeline (`status, note, timestamp`), adminNotes.
2. **Routes:**
   - `server/src/routes/visa.routes.ts`:
     - `GET /api/visas` — list active visa destinations (filter by `category`, `search`).
     - `GET /api/visas/:id` — single destination details.
     - `POST /api/visas` / `PATCH /api/visas/:id` / `DELETE /api/visas/:id` (Admin).
     - `POST /api/visas/parse-mrz` — ICAO 9303 TD3 MRZ parser + check-digit & 6-month validity validator.
     - `POST /api/visa-applications` — create application & compute guaranteed delivery date + fees server-side.
     - `GET /api/visa-applications/track/:trackingId` — public status lookup.
     - `GET /api/visa-applications` (Admin) & `PATCH /api/visa-applications/:id/status` (Admin — updates status, courier AWB, timeline event).
3. **Seed & Registration:**
   - Register routes in `server/src/app.ts` and seed initial visa destinations in `server/src/scripts/seed.ts` (auto-seed if empty on startup or via seed script).
   - Add typed client methods in `src/services/apiClient.ts` (`visasApi`, `visaAppsApi`).

---

### Phase 2 — Atlys.com (`atlys.com/en-IN`) Discovery & Country Detail UX (`VisaModule.tsx`)
1. **Atlys-Grade Home / Discovery Screen:**
   - Clean hero with citizen selector (`🇮🇳 Indian Passport`), live destination search bar, and guaranteed delivery date promise (`"Get your visa on Wed, Dec 10 — Guaranteed"`).
   - Quick filter pills (`All`, `⚡ Instant e-Visa`, `🔥 Popular`, `📮 Sticker Visa`, `🛬 On Arrival`).
   - Destination cards showing flag, country image/gradient header, **Guaranteed Delivery Date** pill, starting total price, e-Visa / Sticker badges, and processing SLA.
2. **Country Detail Screen (Atlys Split Layout):**
   - **Left Column:**
     - e-Visa vs Sticker Visa flow selector (when supported) with clear visual differentiation.
     - Visa option cards (stay duration, validity, processing SLA, gov fee).
     - Interactive Document Checklist (filtered dynamically by `evisa` vs `sticker`) + ICAO Photo guidelines + VFS centers (for Sticker).
     - "How it works" 4-step timeline specific to e-Visa or Sticker Doorstep.
   - **Right Column (Sticky Summary & Guarantee Card):**
     - Live guaranteed delivery date banner.
     - Transparent fee breakdown (Government Fee + Service Fee + Doorstep Courier Fee for Sticker).
     - Primary **"Start Visa Application →"** CTA.

---

### Phase 3 — Real Passport Upload, ICAO MRZ Parser & Multi-Traveler Flow
1. **Passport OCR & Upload Experience:**
   - Drag-and-drop / file picker for passport bio-page image (`JPG/PNG/PDF` preview) + **ICAO 9303 MRZ String Parser** (paste or auto-read MRZ lines, or run instant 1-click Demo Passports for testing).
   - Real **6-Month Passport Validity Check** against selected `travelDate` with clear inline warning if passport expires too soon.
   - **Saved Passport Vault** (`localStorage`): Save scanned passport for 1-click reuse on future applications.
2. **ICAO Photo Upload & Validation:**
   - Upload applicant photo with live preview and basic dimension/file-size check.
3. **Multi-Traveler Support:**
   - Add/remove co-travelers (1–6 applicants) with per-traveler passport data and live total fee multiplication.
4. **Doorstep Pickup (Sticker Visa Flow):**
   - Validated pickup address, pincode, and preferred pickup slot (`Morning 9–12`, `Afternoon 12–4`, `Evening 4–7`).

---

### Phase 4 — Payment Gate, Live Tracker, PDF e-Visa & Admin Workbench
1. **Submission & Payment:**
   - Submitting creates the application in MongoDB (`POST /api/visa-applications`) + local fallback, then opens payment confirmation (Razorpay / dev mock) before moving to `embassy_processing` (no fake 4-second auto-approval).
2. **Tracker & Visa PDF:**
   - Real-time 4-step tracker (e-Visa steps vs Sticker courier steps including AWB number when dispatched).
   - Downloadable `jsPDF` Official Visa Approval / Receipt Slip (with QR-style reference block, traveler list, fee breakdown, and On-Time Guarantee).
3. **Super Admin Visa Workbench (`SuperAdminPanel.tsx`):**
   - Sync Visa Destinations & Applications with MongoDB (`visasApi` / `visaAppsApi`) with local fallback.
   - Advance application status, attach **Courier AWB Number** (for Sticker visas) & admin notes, and manage destination fees/SLAs.
4. **My Trips Integration (`MyTripsDrawer.tsx`):**
   - Surface `visaApplications` inside `MyTripsDrawer` alongside Flights, Hotels, and Holidays.

---

## Verification Plan
- `npm.cmd run build` (frontend `tsc -b && vite build` — 0 errors)
- `npm.cmd --prefix server run build` (server `tsc` — 0 errors)
- `npm.cmd test` (frontend Vitest unit tests including ICAO MRZ parser & validity check tests)
- `server/tests/smoke.test.ts` updated with Visa API coverage

---

### Phase 5 — Industry-Level Production Hardening (Next)
1. **Real Image-to-MRZ OCR (`tesseract.js`):**
   - Extract 2-line TD3 MRZ strings directly from uploaded passport bio-page images (JPG/PNG) in-browser with zero external API keys, clean noisy OCR characters (`O`/`0`, `<` fillers), and feed into `parsePassportMrz()`.
   - Keep **Paste MRZ** and **Demo Passports** as instant fallbacks.
2. **Persisted Document Uploads (Passport Scan + Biometric Photo):**
   - Add `POST /api/visa-applications/upload-doc` (`multer`) to store uploaded passport scans & biometric photos, saving `passportScanUrl` and `photoUrl` on each applicant in `VisaApplication.model.ts`.
   - Allow **Super Admin** to preview each applicant's uploaded passport scan & photo directly from the Visa Applications workbench.
3. **Razorpay Visa Checkout Integration:**
   - Add `POST /api/visa-applications/:id/create-order` and `POST /api/visa-applications/:id/verify-payment` (mirroring `payment.routes.ts`) with dev-mode fallback when Razorpay keys are not set.
4. **Admin e-Visa Issuance & Timeline Audit:**
   - Allow Admin to attach/upload `issuedVisaPdfUrl` on approval or `rejectionReason` on rejection, and render the full timestamped `timeline[]` on both the Customer Tracker and **My Trips**.
5. **Expanded 10-Country Seed Catalog:**
   - Seed 10 top Indian outbound destinations across all 4 categories (`instant_evisa`, `popular`, `sticker`, `on_arrival`): UAE, Vietnam, Singapore, Thailand, Indonesia (Bali), Sri Lanka, France (Schengen), Japan, UK, USA.
