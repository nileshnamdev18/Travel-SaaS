import { Router, Request, Response } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { VisaDestination } from '../models/VisaDestination.model';
import { VisaApplication } from '../models/VisaApplication.model';
import { AdminConfig } from '../models/AdminConfig.model';
import { authenticate, requireAdmin } from '../middleware/auth.middleware';
import { parseTd3Mrz } from '../utils/mrz.utils';
import { sendBookingEmail } from '../utils/email.utils';

export const visaDestinationsRouter = Router();
export const visaApplicationsRouter = Router();

const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

let RazorpayPkg: any = null;
try { RazorpayPkg = require('razorpay'); } catch { RazorpayPkg = null; }

function getRazorpayClient() {
  if (!RazorpayPkg) return null;
  const key = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!key || !secret) return null;
  return new RazorpayPkg({ key_id: key, key_secret: secret });
}

function computeGuaranteedDate(slaDays: number): string {
  const d = new Date();
  let added = 0;
  while (added < slaDays) {
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) added++;
  }
  return d.toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

// ─── POST /api/visas/parse-mrz ────────────────────────────────────────────────
visaDestinationsRouter.post('/parse-mrz', (req: Request, res: Response): void => {
  const { mrzLine1, mrzLine2, travelDate } = req.body || {};
  if (!mrzLine1 || !mrzLine2) {
    res.status(400).json({ success: false, message: 'Both mrzLine1 and mrzLine2 are required' });
    return;
  }
  const parsed = parseTd3Mrz(String(mrzLine1), String(mrzLine2), travelDate ? String(travelDate) : undefined);
  res.json({ success: true, data: parsed });
});

export const DEFAULT_SEED_VISAS = [
  {
    slug: 'uae',
    countryName: 'United Arab Emirates (Dubai)',
    countryCode: 'AE',
    flag: '🇦🇪',
    region: 'Middle East',
    category: 'instant_evisa',
    heroImage: 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=800&q=80',
    bannerImage: 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=800&q=80',
    popular: true,
    fastestTurnaround: '24–36 Hours',
    tagline: 'Instant Tourist & Transit eVisa with 99.8% On-Time Record',
    guaranteeSlaDays: 2,
    approvalRate: 99.4,
    requiresPassportOCR: true,
    supportsStickerVisa: false,
    vfsCenters: [],
    options: [{ id: 'ae-30', title: 'Dubai 30 Days Tourist eVisa', visaType: 'evisa', stayDuration: '30 Days', validity: '60 Days', processingTime: '24–36 Hours', validityDays: 60, maxStayDays: 30, entryType: 'Single', processingTimeStandard: '24–36 Hours', govFee: 85, platformFee: 18 }],
    requirements: [{ id: 'r1', title: 'Passport Front & Back Copies', label: 'Passport Front & Back Copies', description: '6+ months validity required', isRequired: true, mandatory: true, acceptedFormats: 'PDF, JPG', appliesTo: 'all' }],
    icaoRules: ['Plain white background, 300 DPI', 'No filters or glare'],
    sortOrder: 1
  },
  {
    slug: 'vietnam',
    countryName: 'Vietnam',
    countryCode: 'VN',
    flag: '🇻🇳',
    region: 'Southeast Asia',
    category: 'instant_evisa',
    heroImage: 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=800&q=80',
    bannerImage: 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=800&q=80',
    popular: true,
    fastestTurnaround: '3 Working Days',
    tagline: 'Official Vietnam Immigration e-Visa directly delivered',
    guaranteeSlaDays: 3,
    approvalRate: 99.1,
    requiresPassportOCR: true,
    supportsStickerVisa: false,
    vfsCenters: [],
    options: [{ id: 'vn-30', title: '30 Days Single Entry e-Visa', visaType: 'evisa', stayDuration: '30 Days', validity: '30 Days', processingTime: '3 Working Days', validityDays: 30, maxStayDays: 30, entryType: 'Single', processingTimeStandard: '3 Working Days', govFee: 25, platformFee: 18 }],
    requirements: [{ id: 'r1', title: 'Passport Bio Page', label: 'Passport Bio Page', description: 'Clear color scan', isRequired: true, mandatory: true, acceptedFormats: 'PDF, JPG', appliesTo: 'all' }],
    icaoRules: ['Plain white background, 300 DPI'],
    sortOrder: 2
  },
  {
    slug: 'france-schengen',
    countryName: 'France (Schengen)',
    countryCode: 'FR',
    flag: '🇫🇷',
    region: 'Europe',
    category: 'sticker',
    heroImage: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=800&q=80',
    bannerImage: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=800&q=80',
    popular: true,
    fastestTurnaround: '10–12 Working Days',
    tagline: 'Doorstep passport pickup & VFS appointment handling across India.',
    guaranteeSlaDays: 12,
    approvalRate: 98.2,
    requiresPassportOCR: true,
    supportsStickerVisa: true,
    vfsCenters: ['Mumbai', 'New Delhi', 'Bengaluru', 'Ahmedabad'],
    options: [{ id: 'fr-30', title: 'Schengen Tourist Sticker Visa', visaType: 'sticker', stayDuration: '30 Days', validity: '90 Days', processingTime: '10-12 Business Days', validityDays: 90, maxStayDays: 30, entryType: 'Multiple', processingTimeStandard: '10–12 Business Days', govFee: 90, platformFee: 25 }],
    requirements: [{ id: 'r1', title: 'Original Passport + Bank Statement', label: 'Original Passport + Bank Statement', description: '3-month stamped bank statement & ITR', isRequired: true, mandatory: true, acceptedFormats: 'PDF', appliesTo: 'sticker' }],
    icaoRules: ['Plain white background, 35x45mm'],
    sortOrder: 3
  },
  {
    slug: 'japan',
    countryName: 'Japan',
    countryCode: 'JP',
    flag: '🇯🇵',
    region: 'East Asia',
    category: 'sticker',
    heroImage: 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=800&q=80',
    bannerImage: 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=800&q=80',
    popular: true,
    fastestTurnaround: '5–7 Working Days',
    tagline: 'Insured doorstep passport collection & embassy filing.',
    guaranteeSlaDays: 7,
    approvalRate: 98.8,
    requiresPassportOCR: true,
    supportsStickerVisa: true,
    vfsCenters: ['Mumbai', 'New Delhi', 'Chennai', 'Kolkata'],
    options: [{ id: 'jp-15', title: '15 Days Tourist Sticker Visa', visaType: 'sticker', stayDuration: '15 Days', validity: '90 Days', processingTime: '5-7 Business Days', validityDays: 90, maxStayDays: 15, entryType: 'Single', processingTimeStandard: '5–7 Business Days', govFee: 35, platformFee: 18 }],
    requirements: [{ id: 'r1', title: 'Original Passport', label: 'Original Passport', description: '6+ months validity', isRequired: true, mandatory: true, acceptedFormats: 'PDF', appliesTo: 'sticker' }],
    icaoRules: ['Plain white background, 45x45mm'],
    sortOrder: 4
  },
  {
    slug: 'singapore',
    countryName: 'Singapore',
    countryCode: 'SG',
    flag: '🇸🇬',
    region: 'Southeast Asia',
    category: 'popular',
    heroImage: 'https://images.unsplash.com/photo-1525625293386-3f8f99389edd?auto=format&fit=crop&w=800&q=80',
    bannerImage: 'https://images.unsplash.com/photo-1525625293386-3f8f99389edd?auto=format&fit=crop&w=800&q=80',
    popular: true,
    fastestTurnaround: '3–4 Working Days',
    tagline: 'Authorized Singapore e-Visa with Form 14A auto-fill.',
    guaranteeSlaDays: 4,
    approvalRate: 99.0,
    requiresPassportOCR: true,
    supportsStickerVisa: false,
    vfsCenters: [],
    options: [{ id: 'sg-30', title: '30 Days Tourist e-Visa (Multiple Entry)', visaType: 'evisa', stayDuration: '30 Days', validity: '60 Days', processingTime: '3-4 Business Days', validityDays: 60, maxStayDays: 30, entryType: 'Multiple', processingTimeStandard: '3–4 Working Days', govFee: 30, platformFee: 18 }],
    requirements: [{ id: 'r1', title: 'Passport & Biometric Photo', label: 'Passport & Biometric Photo', description: 'Matte finish white background photo', isRequired: true, mandatory: true, acceptedFormats: 'JPG, PDF', appliesTo: 'all' }],
    icaoRules: ['White background, matte finish, 35x45mm'],
    sortOrder: 5
  },
  {
    slug: 'thailand',
    countryName: 'Thailand',
    countryCode: 'TH',
    flag: '🇹🇭',
    region: 'Southeast Asia',
    category: 'on_arrival',
    heroImage: 'https://images.unsplash.com/photo-1552465011-b4e21bf6e79a?auto=format&fit=crop&w=800&q=80',
    bannerImage: 'https://images.unsplash.com/photo-1552465011-b4e21bf6e79a?auto=format&fit=crop&w=800&q=80',
    popular: true,
    fastestTurnaround: '24 Hours (TDAC / e-VOA)',
    tagline: 'Express Thailand e-VOA & Digital Arrival Card assistance.',
    guaranteeSlaDays: 2,
    approvalRate: 99.6,
    requiresPassportOCR: true,
    supportsStickerVisa: false,
    vfsCenters: [],
    options: [{ id: 'th-15', title: '15 Days Express e-VOA / Arrival Pass', visaType: 'evisa', stayDuration: '15 Days', validity: '30 Days', processingTime: '24–48 Hours', validityDays: 30, maxStayDays: 15, entryType: 'Single', processingTimeStandard: '24–48 Hours', govFee: 20, platformFee: 15 }],
    requirements: [{ id: 'r1', title: 'Passport & Return Ticket', label: 'Passport & Return Ticket', description: 'Hotel booking + return flight', isRequired: true, mandatory: true, acceptedFormats: 'PDF, JPG', appliesTo: 'all' }],
    icaoRules: ['White background, 300 DPI'],
    sortOrder: 6
  },
  {
    slug: 'indonesia-bali',
    countryName: 'Indonesia (Bali)',
    countryCode: 'ID',
    flag: '🇮🇩',
    region: 'Southeast Asia',
    category: 'on_arrival',
    heroImage: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=800&q=80',
    bannerImage: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=800&q=80',
    popular: true,
    fastestTurnaround: '24–48 Hours',
    tagline: 'Skip airport queues with pre-approved Bali e-VOA.',
    guaranteeSlaDays: 2,
    approvalRate: 99.7,
    requiresPassportOCR: true,
    supportsStickerVisa: false,
    vfsCenters: [],
    options: [{ id: 'id-30', title: '30 Days Bali e-VOA (Extendable)', visaType: 'evisa', stayDuration: '30 Days', validity: '90 Days', processingTime: '24–48 Hours', validityDays: 90, maxStayDays: 30, entryType: 'Single', processingTimeStandard: '24–48 Hours', govFee: 35, platformFee: 15 }],
    requirements: [{ id: 'r1', title: 'Passport Bio Page', label: 'Passport Bio Page', description: '6+ months validity', isRequired: true, mandatory: true, acceptedFormats: 'JPG, PDF', appliesTo: 'all' }],
    icaoRules: ['Clear front-facing photo'],
    sortOrder: 7
  },
  {
    slug: 'sri-lanka',
    countryName: 'Sri Lanka',
    countryCode: 'LK',
    flag: '🇱🇰',
    region: 'South Asia',
    category: 'instant_evisa',
    heroImage: 'https://images.unsplash.com/photo-1588598198321-9735fd52455b?auto=format&fit=crop&w=800&q=80',
    bannerImage: 'https://images.unsplash.com/photo-1588598198321-9735fd52455b?auto=format&fit=crop&w=800&q=80',
    popular: false,
    fastestTurnaround: '12–24 Hours',
    tagline: 'Instant Sri Lanka ETA approval with 99.9% success.',
    guaranteeSlaDays: 1,
    approvalRate: 99.9,
    requiresPassportOCR: true,
    supportsStickerVisa: false,
    vfsCenters: [],
    options: [{ id: 'lk-30', title: '30 Days Double Entry ETA', visaType: 'evisa', stayDuration: '30 Days', validity: '180 Days', processingTime: '12–24 Hours', validityDays: 180, maxStayDays: 30, entryType: 'Multiple', processingTimeStandard: '12–24 Hours', govFee: 20, platformFee: 12 }],
    requirements: [{ id: 'r1', title: 'Passport Bio Page', label: 'Passport Bio Page', description: '6+ months validity', isRequired: true, mandatory: true, acceptedFormats: 'JPG, PDF', appliesTo: 'all' }],
    icaoRules: ['Standard passport biodata'],
    sortOrder: 8
  },
  {
    slug: 'united-kingdom',
    countryName: 'United Kingdom',
    countryCode: 'GB',
    flag: '🇬🇧',
    region: 'Europe',
    category: 'sticker',
    heroImage: 'https://images.unsplash.com/photo-1513635269975-59663e0ac1ad?auto=format&fit=crop&w=800&q=80',
    bannerImage: 'https://images.unsplash.com/photo-1513635269975-59663e0ac1ad?auto=format&fit=crop&w=800&q=80',
    popular: true,
    fastestTurnaround: '15 Working Days',
    tagline: 'End-to-end UK Standard Visitor Visa + VFS Biometrics.',
    guaranteeSlaDays: 15,
    approvalRate: 97.6,
    requiresPassportOCR: true,
    supportsStickerVisa: true,
    vfsCenters: ['Mumbai', 'New Delhi', 'Bengaluru', 'Hyderabad', 'Chennai'],
    options: [{ id: 'uk-6m', title: '6 Months Standard Visitor Sticker Visa', visaType: 'sticker', stayDuration: '180 Days', validity: '180 Days', processingTime: '15 Business Days', validityDays: 180, maxStayDays: 180, entryType: 'Multiple', processingTimeStandard: '15 Working Days', govFee: 145, platformFee: 35 }],
    requirements: [{ id: 'r1', title: 'Passport + 6m Bank Statements + ITR', label: 'Passport + 6m Bank Statements + ITR', description: 'Financial & employment proof', isRequired: true, mandatory: true, acceptedFormats: 'PDF', appliesTo: 'sticker' }],
    icaoRules: ['45x35mm white background'],
    sortOrder: 9
  },
  {
    slug: 'united-states',
    countryName: 'United States (B1/B2)',
    countryCode: 'US',
    flag: '🇺🇸',
    region: 'North America',
    category: 'sticker',
    heroImage: 'https://images.unsplash.com/photo-1485738422979-f5c462d49f74?auto=format&fit=crop&w=800&q=80',
    bannerImage: 'https://images.unsplash.com/photo-1485738422979-f5c462d49f74?auto=format&fit=crop&w=800&q=80',
    popular: true,
    fastestTurnaround: 'DS-160 & Priority Slot Assist',
    tagline: '10-Year US B1/B2 Tourist Visa DS-160 filing & slot concierge.',
    guaranteeSlaDays: 20,
    approvalRate: 96.4,
    requiresPassportOCR: true,
    supportsStickerVisa: true,
    vfsCenters: ['Mumbai', 'New Delhi', 'Hyderabad', 'Chennai', 'Kolkata'],
    options: [{ id: 'us-10y', title: '10 Years B1/B2 Visitor Visa', visaType: 'sticker', stayDuration: '180 Days', validity: '3650 Days', processingTime: 'Appointment Based', validityDays: 3650, maxStayDays: 180, entryType: 'Multiple', processingTimeStandard: 'Appointment Based', govFee: 185, platformFee: 45 }],
    requirements: [{ id: 'r1', title: 'Passport + DS-160 Confirmation', label: 'Passport + DS-160 Confirmation', description: 'Valid passport + US 2x2 inch photo', isRequired: true, mandatory: true, acceptedFormats: 'PDF, JPG', appliesTo: 'sticker' }],
    icaoRules: ['2x2 inch (51x51mm) white background'],
    sortOrder: 10
  }
];

// ─── GET /api/visas ───────────────────────────────────────────────────────────
visaDestinationsRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const existingCount = await VisaDestination.countDocuments();
    if (existingCount === 0) {
      await VisaDestination.insertMany(DEFAULT_SEED_VISAS);
    }
    const { category, search } = req.query as Record<string, string>;
    const filter: Record<string, unknown> = { isActive: true };
    if (category && category !== 'all') filter.category = category;
    if (search) {
      filter.$or = [
        { countryName: { $regex: search, $options: 'i' } },
        { region: { $regex: search, $options: 'i' } }
      ];
    }
    const items = await VisaDestination.find(filter).sort({ sortOrder: 1, countryName: 1 }).lean();
    res.json({ success: true, data: items });
  } catch {
    res.status(500).json({ success: false, message: 'Error fetching visa destinations' });
  }
});

// ─── GET /api/visas/:id ───────────────────────────────────────────────────────
visaDestinationsRouter.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const q = mongoose.Types.ObjectId.isValid(req.params.id)
      ? { _id: req.params.id }
      : { slug: req.params.id };
    const dest = await VisaDestination.findOne(q).lean();
    if (!dest) {
      res.status(404).json({ success: false, message: 'Visa destination not found' });
      return;
    }
    res.json({ success: true, data: dest });
  } catch {
    res.status(500).json({ success: false, message: 'Error fetching visa destination' });
  }
});

// ─── POST /api/visas (Admin) ──────────────────────────────────────────────────
visaDestinationsRouter.post('/', authenticate, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const body = { ...req.body };
    if (!body.slug && body.countryName) {
      body.slug = String(body.countryName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    }
    const created = await VisaDestination.create(body);
    res.status(201).json({ success: true, data: created });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error creating visa destination' });
  }
});

// ─── PATCH /api/visas/:id (Admin) ─────────────────────────────────────────────
visaDestinationsRouter.patch('/:id', authenticate, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const q = mongoose.Types.ObjectId.isValid(req.params.id)
      ? { _id: req.params.id }
      : { slug: req.params.id };
    const payload = { ...req.body };
    delete payload._id;
    delete payload.id;
    const updated = await VisaDestination.findOneAndUpdate(q, payload, { new: true });
    if (!updated) {
      res.status(404).json({ success: false, message: 'Visa destination not found' });
      return;
    }
    res.json({ success: true, data: updated });
  } catch {
    res.status(500).json({ success: false, message: 'Error updating visa destination' });
  }
});

// ─── DELETE /api/visas/:id (Admin) ────────────────────────────────────────────
visaDestinationsRouter.delete('/:id', authenticate, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const q = mongoose.Types.ObjectId.isValid(req.params.id)
      ? { _id: req.params.id }
      : { slug: req.params.id };
    await VisaDestination.findOneAndDelete(q);
    res.json({ success: true, message: 'Visa destination deleted' });
  } catch {
    res.status(500).json({ success: false, message: 'Error deleting visa destination' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════
// VISA APPLICATIONS
// ═══════════════════════════════════════════════════════════════════════════════

// ─── POST /api/visa-applications ──────────────────────────────────────────────
visaApplicationsRouter.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      destinationId,
      country,
      visaType,
      flowType = 'evisa',
      applicants = [],
      applicantName,
      passportNumber,
      applicantEmail,
      applicantPhone,
      travelDate,
      travelEndDate,
      travelPurpose,
      appointmentCity,
      appointmentDate,
      visitedRecently,
      professionType,
      govFeeUSD = 0,
      platformFeeUSD = 25,
      courierFeeUSD = 0,
      guaranteeSlaDays = 5,
      doorstepAddress
    } = req.body || {};

    if (!country || !visaType || !applicantEmail || !applicantPhone) {
      res.status(400).json({ success: false, message: 'Missing required visa application fields' });
      return;
    }

    const paxCount = Math.max(1, Array.isArray(applicants) && applicants.length > 0 ? applicants.length : 1);
    const totalAmountUSD = Math.round((Number(govFeeUSD) + Number(platformFeeUSD)) * paxCount + (flowType === 'sticker' ? Number(courierFeeUSD) : 0));

    let sla = Number(guaranteeSlaDays) || 5;
    try {
      const cfg = await AdminConfig.findOne({ key: 'holiday_global_config' }).lean();
      if (cfg && !sla) sla = 5;
    } catch {}

    const trackingId = `VIS-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const primaryName = applicantName || applicants[0]?.fullName || 'Traveler';
    const primaryPassport = passportNumber || applicants[0]?.passportNumber || 'PENDING';

    const app = await VisaApplication.create({
      trackingId,
      destinationId,
      country,
      visaType,
      flowType,
      applicants: applicants.length > 0 ? applicants : [{
        fullName: primaryName,
        passportNumber: primaryPassport,
        nationality: 'IND',
        dob: '',
        expiryDate: '',
        gender: 'M'
      }],
      applicantName: primaryName,
      passportNumber: primaryPassport,
      applicantEmail,
      applicantPhone,
      travelDate: travelDate || new Date().toISOString().split('T')[0],
      travelEndDate,
      travelPurpose,
      appointmentCity,
      appointmentDate,
      visitedRecently,
      professionType,
      govFeeUSD: Number(govFeeUSD),
      platformFeeUSD: Number(platformFeeUSD),
      courierFeeUSD: flowType === 'sticker' ? Number(courierFeeUSD) : 0,
      totalAmountUSD,
      paymentStatus: 'pending',
      status: 'ocr_verified',
      guaranteedDeliveryDate: computeGuaranteedDate(sla),
      doorstepAddress: flowType === 'sticker' ? doorstepAddress : undefined,
      timeline: [
        { status: 'docs_uploaded', note: `Application submitted for ${paxCount} traveler(s)`, timestamp: new Date() },
        { status: 'ocr_verified', note: 'Passport biodata & MRZ verified', timestamp: new Date() }
      ]
    });

    sendBookingEmail(
      applicantEmail,
      `Visa Application Registered — ${trackingId} (${country})`,
      `<p>Hello ${primaryName},</p><p>Your ${country} (${visaType}) application <strong>${trackingId}</strong> has been registered. Complete payment to initiate embassy filing.</p><p>Guaranteed Delivery By: <strong>${app.guaranteedDeliveryDate}</strong></p>`
    ).catch(() => {});

    res.status(201).json({ success: true, data: app });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error creating visa application' });
  }
});

// ─── GET /api/visa-applications/track/:trackingId ─────────────────────────────
visaApplicationsRouter.get('/track/:trackingId', async (req: Request, res: Response): Promise<void> => {
  try {
    const app = await VisaApplication.findOne({
      trackingId: { $regex: `^${req.params.trackingId.trim()}$`, $options: 'i' }
    }).lean();
    if (!app) {
      res.status(404).json({ success: false, message: 'Visa application not found' });
      return;
    }
    res.json({ success: true, data: app });
  } catch {
    res.status(500).json({ success: false, message: 'Error tracking visa application' });
  }
});

// ─── POST /api/visa-applications/upload-doc ───────────────────────────────────
visaApplicationsRouter.post('/upload-doc', docUpload.single('file'), (req: Request, res: Response): void => {
  try {
    if (!req.file || !req.file.buffer) {
      res.status(400).json({ success: false, message: 'No document file provided' });
      return;
    }
    const b64 = req.file.buffer.toString('base64');
    const url = `data:${req.file.mimetype};base64,${b64}`;
    res.json({ success: true, data: { url, filename: req.file.originalname, mimeType: req.file.mimetype } });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Document upload failed' });
  }
});

// ─── POST /api/visa-applications/:id/create-order ─────────────────────────────
visaApplicationsRouter.post('/:id/create-order', async (req: Request, res: Response): Promise<void> => {
  try {
    const app = await VisaApplication.findById(req.params.id);
    if (!app) {
      res.status(404).json({ success: false, message: 'Visa application not found' });
      return;
    }
    const rp = getRazorpayClient();
    if (rp) {
      const order = await rp.orders.create({
        amount: Math.round(app.totalAmountUSD * 100),
        currency: 'USD',
        receipt: app.trackingId
      });
      app.razorpayOrderId = order.id;
      await app.save();
      res.json({
        success: true,
        data: { orderId: order.id, amount: order.amount, currency: order.currency, key: process.env.RAZORPAY_KEY_ID }
      });
    } else {
      res.json({
        success: true,
        data: {
          orderId: `mock_visa_${app.trackingId}`,
          amount: Math.round(app.totalAmountUSD * 100),
          currency: 'USD',
          key: 'mock'
        }
      });
    }
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Order creation failed' });
  }
});

// ─── POST /api/visa-applications/:id/verify-payment ───────────────────────────
visaApplicationsRouter.post('/:id/verify-payment', async (req: Request, res: Response): Promise<void> => {
  try {
    const app = await VisaApplication.findById(req.params.id);
    if (!app) {
      res.status(404).json({ success: false, message: 'Visa application not found' });
      return;
    }
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    const razorpayConfigured = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
    if (razorpayConfigured) {
      if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
        res.status(400).json({ success: false, message: 'Missing Razorpay payment signature details' });
        return;
      }
      const crypto = require('crypto');
      const expected = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest('hex');
      if (expected !== razorpay_signature) {
        res.status(400).json({ success: false, message: 'Invalid payment signature' });
        return;
      }
    }
    app.paymentStatus = 'paid';
    if (app.status === 'draft' || app.status === 'docs_uploaded' || app.status === 'ocr_verified') {
      app.status = 'embassy_processing';
    }
    app.timeline.push({
      status: 'embassy_processing',
      note: app.flowType === 'sticker'
        ? 'Payment verified. Doorstep passport pickup scheduled.'
        : 'Payment verified. Submitted to embassy e-Visa portal.',
      timestamp: new Date()
    });
    await app.save();
    sendBookingEmail(
      app.applicantEmail,
      `Payment Confirmed — Visa ${app.trackingId} (${app.country})`,
      `<p>Hello ${app.applicantName},</p><p>We have received your payment of <strong>USD ${app.totalAmountUSD}</strong> for <strong>${app.trackingId}</strong>. Your application is now in <strong>Embassy Processing</strong>.</p>`
    ).catch(() => {});
    res.json({ success: true, data: app });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Payment verification failed' });
  }
});

// ─── POST /api/visa-applications/:id/pay ──────────────────────────────────────
visaApplicationsRouter.post('/:id/pay', async (req: Request, res: Response): Promise<void> => {
  try {
    const app = await VisaApplication.findById(req.params.id);
    if (!app) {
      res.status(404).json({ success: false, message: 'Visa application not found' });
      return;
    }
    app.paymentStatus = 'paid';
    if (app.status === 'draft' || app.status === 'docs_uploaded' || app.status === 'ocr_verified') {
      app.status = 'embassy_processing';
    }
    app.timeline.push({
      status: 'embassy_processing',
      note: app.flowType === 'sticker'
        ? 'Payment received. Doorstep passport pickup scheduled.'
        : 'Payment received. Submitted to embassy e-Visa portal.',
      timestamp: new Date()
    });
    await app.save();
    sendBookingEmail(
      app.applicantEmail,
      `Payment Confirmed — Visa ${app.trackingId} (${app.country})`,
      `<p>Hello ${app.applicantName},</p><p>We have received your payment of <strong>USD ${app.totalAmountUSD}</strong> for <strong>${app.trackingId}</strong>. Your application is now in <strong>Embassy Processing</strong>.</p>`
    ).catch(() => {});
    res.json({ success: true, data: app });
  } catch {
    res.status(500).json({ success: false, message: 'Error confirming visa payment' });
  }
});

// ─── GET /api/visa-applications (Admin) ───────────────────────────────────────
visaApplicationsRouter.get('/', authenticate, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, flowType } = req.query as Record<string, string>;
    const filter: Record<string, unknown> = {};
    if (status && status !== 'all') filter.status = status;
    if (flowType && flowType !== 'all') filter.flowType = flowType;
    const apps = await VisaApplication.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ success: true, data: apps });
  } catch {
    res.status(500).json({ success: false, message: 'Error fetching visa applications' });
  }
});

// ─── PATCH /api/visa-applications/:id/status (Admin) ──────────────────────────
visaApplicationsRouter.patch('/:id/status', authenticate, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, courierAwb, adminNotes, note, issuedVisaPdfUrl, rejectionReason } = req.body || {};
    const app = await VisaApplication.findById(req.params.id);
    if (!app) {
      res.status(404).json({ success: false, message: 'Visa application not found' });
      return;
    }
    if (status) app.status = status;
    if (courierAwb !== undefined) app.courierAwb = courierAwb;
    if (adminNotes !== undefined) app.adminNotes = adminNotes;
    if (issuedVisaPdfUrl !== undefined) app.issuedVisaPdfUrl = issuedVisaPdfUrl;
    if (rejectionReason !== undefined) app.rejectionReason = rejectionReason;
    app.timeline.push({
      status: status || app.status,
      note: note || rejectionReason || adminNotes || `Status updated to ${status || app.status}`,
      timestamp: new Date()
    });
    await app.save();
    sendBookingEmail(
      app.applicantEmail,
      `Visa Status Update — ${app.trackingId}: ${String(app.status).replace(/_/g, ' ').toUpperCase()}`,
      `<p>Hello ${app.applicantName},</p><p>Your ${app.country} visa application <strong>${app.trackingId}</strong> is now <strong>${String(app.status).replace(/_/g, ' ').toUpperCase()}</strong>.</p>${app.courierAwb ? `<p>Courier AWB: <strong>${app.courierAwb}</strong></p>` : ''}${app.rejectionReason ? `<p>Note: ${app.rejectionReason}</p>` : ''}`
    ).catch(() => {});
    res.json({ success: true, data: app });
  } catch {
    res.status(500).json({ success: false, message: 'Error updating visa application' });
  }
});
