# TravelPulse Visa Module — Client UAT & Testing Guide

**Module:** e-Visa & Sticker Visa Engine (Atlys.com-benchmarked UX + ICAO 9303 MRZ OCR)

---

## 1. Starting the App Locally
1. Start MongoDB (`mongodb://127.0.0.1:27017/travelpulse`).
2. Start the backend API server:
   ```bash
   cd server
   npm run dev
   ```
   *(Runs on `http://localhost:5000/api`)*
3. Start the frontend app:
   ```bash
   npm run dev
   ```
   *(Runs on `http://localhost:5173`)*

---

## 2. Test Scenarios for Client Sign-Off

### Scenario A — Discovery & Filtering (Atlys-Style UX)
1. Open the **e-Visa & OCR** tab on the Customer Portal.
2. Verify the **Segmented Filter Bar** (`Destination` search, `Visa Type` with live counts, `Visa Delivery` speed filter).
3. Verify every destination card displays:
   - Portrait destination image with flag, uppercase country name, and 3-column micro-specs (`TYPE | VALID | FEES`).
   - Guaranteed delivery date (`Visa by <date>`) cleanly below the card image.

### Scenario B — Instant e-Visa Flow (e.g., Dubai / UAE or Vietnam)
1. Click **United Arab Emirates** or **Vietnam**.
2. On the Country Detail banner, verify:
   - Frosted-glass `REQUIRED DOCUMENTS` chips.
   - Floating Checkout Card on the right with **Travellers `- / +` stepper**, **Govt + Service Fee transparency**, and **Travel-Date Price Timeline** (`Express`, `Standard`, `Early Planner`).
3. Click **Start Visa Application**.
4. Test **ICAO Passport OCR**:
   - Option 1: Click any **Quick Fill** demo passport button (auto-fills biodata in ~1s).
   - Option 2: Click **Paste MRZ** and enter:
     - Line 1: `P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<`
     - Line 2: `L898902C36UTO7408122F1204159ZE184226B<<<<<10`
     - Click **Parse MRZ & Verify Checksums**.
   - Option 3: Set **Passport Expiry Date** within 6 months of **Intended Travel Date** to verify the **6-Month Validity Warning**.
   - Optionally click **+ Add Co-Traveler** to test multi-traveler fee calculation.
5. Fill Contact Email + Mobile and click **Submit & Proceed to Pay**.
6. On the Tracker screen, click **Pay & File with Embassy** and verify status advances to **Embassy Processing**, then click **Download Visa / Receipt PDF**.

### Scenario C — Sticker Visa Flow (Doorstep Pickup + VFS + Courier AWB)
1. Select a Sticker Visa country (e.g., **France / Schengen** or **Japan**).
2. Verify Sticker-specific UX:
   - **99.2% Approval Rate** badge and **Earliest VFS Appointment City Selector**.
   - **Talk to Visa Expert** callback widget.
3. Proceed to application, scan passport, fill **Doorstep Pickup Address + Pincode + Pickup Slot**, and submit.
4. Confirm payment on the Tracker screen.

### Scenario D — Super Admin Processing, Courier AWB & Live Tracking
1. Switch to **Super Admin → Visas** tab (login: `admin@travelpulse.in` / `Admin@123`).
2. Locate the newly submitted application (`VIS-2026-XXXX`).
3. For Sticker Visas, enter a **Courier AWB #** (e.g., `BLUEDART-8849201`) and click **Save AWB**, or change **Consular Status** to **Approved & Issued**.
4. Return to Customer Portal → **Track Application** (or open **My Trips** in the top nav) and verify the updated status, AWB number, and downloadable PDF slip.
