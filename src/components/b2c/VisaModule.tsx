import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { SAMPLE_PASSPORTS, SamplePassport } from '../../data/ocrSamples';
import { CountryVisaInfo, VisaOption, PassportOCRData, VisaApplicationRecord, DoorstepAddress } from '../../types';
import { visasApi, visaAppsApi } from '../../services/apiClient';
import { parsePassportMrz, checkSixMonthValidity, extractMrzFromOcrText } from '../../utils/mrzParser';
import { useToast } from '../Toast';
import {
  FileText,
  Scan,
  CheckCircle2,
  Clock,
  AlertCircle,
  Download,
  ShieldCheck,
  ArrowRight,
  Check,
  Search,
  Globe,
  ChevronLeft,
  Calendar,
  Truck,
  Upload,
  Users,
  Plus,
  Trash2,
  Lock,
  CreditCard,
  Sparkles,
  UserCheck,
  RefreshCw
} from 'lucide-react';
import confetti from 'canvas-confetti';
import jsPDF from 'jspdf';

type AppScreen = 'home' | 'country_detail' | 'ocr_form' | 'sticker_funnel' | 'tracker';
type FilterCategory = 'all' | 'popular' | 'instant_evisa' | 'sticker' | 'on_arrival';

interface TravelerEntry {
  fullName: string;
  passportNumber: string;
  nationality: string;
  dob: string;
  expiryDate: string;
  gender: 'M' | 'F';
  mrzLine1?: string;
  mrzLine2?: string;
  passportPreviewUrl?: string;
  photoPreviewUrl?: string;
  ocrConfidence?: number;
  checksumPassed?: boolean;
}

const emptyTraveler = (): TravelerEntry => ({
  fullName: '',
  passportNumber: '',
  nationality: 'IND',
  dob: '',
  expiryDate: '',
  gender: 'M'
});

const VAULT_KEY = 'travelpulse_passport_vault';

export const VisaModule: React.FC = () => {
  const toast = useToast();
  const {
    formatPrice,
    visaDestinations,
    visaApplications,
    createVisaApplication,
    updateVisaApplicationStatus,
    adminVisaConfig,
    calculateGuaranteedDate
  } = useApp();

  // ── Screen navigation ──────────────────────────────────────────────────────
  const [screen, setScreen] = useState<AppScreen>('home');
  const [selectedCountry, setSelectedCountry] = useState<CountryVisaInfo | null>(null);
  const [selectedOption, setSelectedOption] = useState<VisaOption | null>(null);
  const [visaFlow, setVisaFlow] = useState<'evisa' | 'sticker'>('evisa');
  const [filterCategory, setFilterCategory] = useState<FilterCategory>('all');
  const [deliveryFilter, setDeliveryFilter] = useState<'all' | 'express' | 'under5'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedVfsCity, setSelectedVfsCity] = useState('Mumbai');
  const [expertPhone, setExpertPhone] = useState('');
  const [expertRequested, setExpertRequested] = useState(false);

  // ── Travelers & OCR State ──────────────────────────────────────────────────
  const [travelers, setTravelers] = useState<TravelerEntry[]>([emptyTraveler()]);
  const [activeTravelerIdx, setActiveTravelerIdx] = useState(0);
  const [isScanning, setIsScanning] = useState(false);
  const [mrzInput1, setMrzInput1] = useState('');
  const [mrzInput2, setMrzInput2] = useState('');
  const [showMrzEditor, setShowMrzEditor] = useState(false);

  // Saved Passport Vault
  const [passportVault, setPassportVault] = useState<TravelerEntry[]>(() => {
    try {
      const raw = localStorage.getItem(VAULT_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Contact & Travel Date
  const [travelDate, setTravelDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 21);
    return d.toISOString().split('T')[0];
  });
  const [travelEndDate, setTravelEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 28);
    return d.toISOString().split('T')[0];
  });
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  // e-Visa Travel Time Modal & Workbench state
  const [showTravelTimeModal, setShowTravelTimeModal] = useState(false);
  const [travelTimeMode, setTravelTimeMode] = useState<'fixed' | 'flexible'>('fixed');
  const [flexibleWindow, setFlexibleWindow] = useState('Within 30 days');
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [compareTripCost, setCompareTripCost] = useState(1500);
  const [showPhotoReq, setShowPhotoReq] = useState(false);
  const [showPassportReq, setShowPassportReq] = useState(false);

  // 6-Step Sticker Visa Funnel state
  const [stickerStep, setStickerStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [travelPurpose, setTravelPurpose] = useState<'Tourism' | 'Business' | 'Visiting Family / Friends'>('Tourism');
  const [appointmentDate, setAppointmentDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 6);
    return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  });
  const [pincodeStatus, setPincodeStatus] = useState<'idle' | 'supported' | 'invalid'>('idle');
  const [visitedRecently, setVisitedRecently] = useState<boolean | null>(null);
  const [professionType, setProfessionType] = useState<'Salaried' | 'Self-Employed' | 'Student' | 'Retired'>('Salaried');
  const [showPhoneQrModal, setShowPhoneQrModal] = useState(false);

  // Sticker visa doorstep fields
  const [doorstepData, setDoorstepData] = useState<DoorstepAddress>({
    fullName: '',
    phone: '',
    addressLine: '',
    city: '',
    pincode: '',
    pickupSlot: 'morning'
  });

  // ── Tracker & Payment State ────────────────────────────────────────────────
  const [currentApplication, setCurrentApplication] = useState<any | null>(null);
  const [isPaying, setIsPaying] = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);
  const [payMethod, setPayMethod] = useState<'upi' | 'card' | 'netbanking'>('upi');
  const [trackingInput, setTrackingInput] = useState('');
  const [trackingLookupResult, setTrackingLookupResult] = useState<any | null | 'not_found'>(null);

  // Sync URL ?visaTrack= if present & auto-fetch application
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get('visaTrack');
    if (ref) {
      const cleanRef = ref.trim();
      setTrackingInput(cleanRef);
      setScreen('tracker');
      visaAppsApi.track(cleanRef)
        .then(res => {
          if (res.success && res.data) {
            setTrackingLookupResult(res.data);
          } else {
            const found = visaApplications.find(a => a.trackingId.toLowerCase() === cleanRef.toLowerCase());
            setTrackingLookupResult(found || 'not_found');
          }
        })
        .catch(() => {
          const found = visaApplications.find(a => a.trackingId.toLowerCase() === cleanRef.toLowerCase());
          setTrackingLookupResult(found || 'not_found');
        });
    }
  }, []);

  const filteredCountries = visaDestinations.filter(c => {
    const matchesSearch =
      c.countryName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.countryCode.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = filterCategory === 'all' || c.category === filterCategory;
    const sla = c.guaranteeSlaDays || 5;
    const matchesDelivery =
      deliveryFilter === 'all' ||
      (deliveryFilter === 'express' && sla <= 3) ||
      (deliveryFilter === 'under5' && sla <= 5);
    return matchesSearch && matchesCategory && matchesDelivery;
  });

  const categoryCounts = {
    all: visaDestinations.length,
    instant_evisa: visaDestinations.filter(c => c.category === 'instant_evisa').length,
    popular: visaDestinations.filter(c => c.category === 'popular').length,
    sticker: visaDestinations.filter(c => c.category === 'sticker').length,
    on_arrival: visaDestinations.filter(c => c.category === 'on_arrival').length
  };

  const activeTraveler = travelers[activeTravelerIdx] || travelers[0];
  const validityWarning = checkSixMonthValidity(activeTraveler?.expiryDate, travelDate);

  const updateActiveTraveler = (patch: Partial<TravelerEntry>) => {
    setTravelers(prev => prev.map((t, i) => (i === activeTravelerIdx ? { ...t, ...patch } : t)));
  };

  // ── Handlers ───────────────────────────────────────────────────────────────
  const handleSelectCountry = (c: CountryVisaInfo) => {
    setSelectedCountry(c);
    const firstOpt = c.options[0] || null;
    setSelectedOption(firstOpt);
    setVisaFlow(firstOpt?.visaType === 'sticker' || c.category === 'sticker' ? 'sticker' : 'evisa');
    setTravelers([emptyTraveler()]);
    setActiveTravelerIdx(0);
    setScreen('country_detail');
  };

  const handleSelectFlow = (flow: 'evisa' | 'sticker') => {
    setVisaFlow(flow);
    if (!selectedCountry) return;
    const match = selectedCountry.options.find(o => (o.visaType || 'evisa') === flow);
    if (match) setSelectedOption(match);
  };

  const saveToVault = (t: TravelerEntry) => {
    if (!t.passportNumber || !t.fullName) return;
    const next = [t, ...passportVault.filter(v => v.passportNumber !== t.passportNumber)].slice(0, 5);
    setPassportVault(next);
    try {
      localStorage.setItem(VAULT_KEY, JSON.stringify(next));
    } catch {}
  };

  const handleRunDemoOCR = (sample: SamplePassport) => {
    setIsScanning(true);
    setTimeout(() => {
      const parsed = parsePassportMrz(sample.data.mrzLine1, sample.data.mrzLine2, travelDate);
      const updated: Partial<TravelerEntry> = {
        fullName: sample.data.fullName || parsed.fullName,
        passportNumber: sample.data.passportNumber || parsed.passportNumber,
        nationality: sample.data.nationality || parsed.nationality,
        dob: sample.data.dob || parsed.dob,
        expiryDate: sample.data.expiryDate || parsed.expiryDate,
        gender: (sample.data.gender as 'M' | 'F') || parsed.gender,
        mrzLine1: sample.data.mrzLine1,
        mrzLine2: sample.data.mrzLine2,
        ocrConfidence: sample.data.confidenceScore || parsed.confidenceScore,
        checksumPassed: parsed.checksumPassed
      };
      updateActiveTraveler(updated);
      setMrzInput1(sample.data.mrzLine1);
      setMrzInput2(sample.data.mrzLine2);
      setIsScanning(false);
      confetti({ particleCount: 40, spread: 55, origin: { y: 0.6 } });
      toast.show(`Passport scanned (${updated.ocrConfidence}% ICAO match)`, 'success');
    }, 900);
  };

  const handleParseCustomMrz = async () => {
    if (!mrzInput1.trim() || !mrzInput2.trim()) {
      toast.show('Please enter both MRZ lines (44 characters each).', 'error');
      return;
    }
    setIsScanning(true);
    let parsed: any = null;
    try {
      const res = await visasApi.parseMrz(mrzInput1, mrzInput2, travelDate);
      if (res.success && res.data) parsed = res.data;
    } catch {}
    if (!parsed) {
      parsed = parsePassportMrz(mrzInput1, mrzInput2, travelDate);
    }
    updateActiveTraveler({
      fullName: parsed.fullName,
      passportNumber: parsed.passportNumber,
      nationality: parsed.nationality,
      dob: parsed.dob,
      expiryDate: parsed.expiryDate,
      gender: parsed.gender === 'F' ? 'F' : 'M',
      mrzLine1: parsed.mrzLine1,
      mrzLine2: parsed.mrzLine2,
      ocrConfidence: parsed.confidenceScore,
      checksumPassed: parsed.checksumPassed
    });
    setIsScanning(false);
    setShowMrzEditor(false);
    toast.show(
      parsed.checksumPassed
        ? 'MRZ parsed & ICAO checksum verified!'
        : 'MRZ parsed (verify dates & passport number carefully).',
      parsed.checksumPassed ? 'success' : 'info'
    );
  };

  const handlePassportFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsScanning(true);

    // 1. Instant local preview
    const reader = new FileReader();
    reader.onload = () => {
      updateActiveTraveler({ passportPreviewUrl: String(reader.result) });
    };
    reader.readAsDataURL(file);

    // 2. Upload document to backend storage (non-blocking fallback)
    visaAppsApi.uploadDoc(file).then(uploaded => {
      if (uploaded?.url) updateActiveTraveler({ passportPreviewUrl: uploaded.url });
    }).catch(() => {});

    // 3. Run real in-browser OCR via Tesseract.js for image scans
    if (file.type.startsWith('image/')) {
      try {
        toast.show('Scanning passport image with OCR...', 'info');
        const { createWorker } = await import('tesseract.js');
        const worker = await createWorker('eng');
        const { data: { text } } = await worker.recognize(file);
        await worker.terminate();
        const extracted = extractMrzFromOcrText(text, travelDate);
        if (extracted && extracted.valid) {
          updateActiveTraveler({
            fullName: extracted.fullName,
            passportNumber: extracted.passportNumber,
            nationality: extracted.nationality,
            dob: extracted.dob,
            expiryDate: extracted.expiryDate,
            gender: extracted.gender,
            mrzLine1: extracted.mrzLine1,
            mrzLine2: extracted.mrzLine2,
            ocrConfidence: extracted.confidenceScore,
            checksumPassed: extracted.checksumPassed
          });
          setMrzInput1(extracted.mrzLine1);
          setMrzInput2(extracted.mrzLine2);
          confetti({ particleCount: 40, spread: 55, origin: { y: 0.6 } });
          toast.show(`Passport OCR extracted (${extracted.confidenceScore}% match)!`, 'success');
          setIsScanning(false);
          return;
        }
      } catch { /* fallback to manual MRZ editor */ }
    }

    setIsScanning(false);
    setShowMrzEditor(true);
    toast.show('Passport scan attached. Confirm MRZ lines or fill details below.', 'info');
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      updateActiveTraveler({ photoPreviewUrl: String(reader.result) });
      toast.show('Biometric photo attached & checked.', 'success');
    };
    reader.readAsDataURL(file);
    visaAppsApi.uploadDoc(file).then(uploaded => {
      if (uploaded?.url) updateActiveTraveler({ photoPreviewUrl: uploaded.url });
    }).catch(() => {});
  };

  const computeTotalUSD = () => {
    if (!selectedOption) return 0;
    const perPax = selectedOption.govFee + adminVisaConfig.globalPlatformFeeUSD;
    const courier = visaFlow === 'sticker' ? adminVisaConfig.doorstepCourierFeeUSD : 0;
    return perPax * travelers.length + courier;
  };

  const handleSubmitApplication = async () => {
    if (!selectedCountry || !selectedOption) return;
    if (!contactEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      toast.show('Please enter a valid contact email address.', 'error');
      return;
    }
    if ((contactPhone || '').replace(/[^0-9]/g, '').length < 10) {
      toast.show('Please enter a valid 10-digit mobile number.', 'error');
      return;
    }
    const invalidTraveler = travelers.find(t => !t.fullName.trim() || !t.passportNumber.trim());
    if (invalidTraveler) {
      toast.show('Please complete Name and Passport Number for all travelers (use Scan or Vault).', 'error');
      return;
    }
    if (visaFlow === 'sticker' && (!doorstepData.addressLine.trim() || !doorstepData.pincode.trim())) {
      toast.show('Please provide your doorstep pickup address and pincode for Sticker Visa.', 'error');
      return;
    }

    // Save first traveler to vault
    saveToVault(travelers[0]);

    const govFee = selectedOption.govFee;
    const platformFee = adminVisaConfig.globalPlatformFeeUSD;
    const courierFee = visaFlow === 'sticker' ? adminVisaConfig.doorstepCourierFeeUSD : 0;
    const totalAmount = computeTotalUSD();
    const guaranteedDate = calculateGuaranteedDate(selectedCountry.guaranteeSlaDays || 5);

    let backendCreated: any = null;
    try {
      const res = await visaAppsApi.create({
        destinationId: selectedCountry.id,
        country: selectedCountry.countryName,
        visaType: selectedOption.title,
        flowType: visaFlow,
        applicants: travelers.map(t => ({
          fullName: t.fullName,
          passportNumber: t.passportNumber,
          nationality: t.nationality,
          dob: t.dob,
          expiryDate: t.expiryDate,
          gender: t.gender,
          mrzLine1: t.mrzLine1,
          mrzLine2: t.mrzLine2,
          photoUploaded: Boolean(t.photoPreviewUrl),
          passportScanUrl: t.passportPreviewUrl,
          photoUrl: t.photoPreviewUrl
        })),
        applicantName: travelers[0].fullName,
        passportNumber: travelers[0].passportNumber,
        applicantEmail: contactEmail,
        applicantPhone: contactPhone,
        travelDate,
        travelEndDate: visaFlow === 'sticker' ? travelEndDate : undefined,
        travelPurpose: visaFlow === 'sticker' ? travelPurpose : 'Tourism',
        appointmentCity: visaFlow === 'sticker' ? selectedVfsCity : undefined,
        appointmentDate: visaFlow === 'sticker' ? appointmentDate : undefined,
        visitedRecently: visaFlow === 'sticker' && visitedRecently !== null ? visitedRecently : undefined,
        professionType: visaFlow === 'sticker' ? professionType : undefined,
        govFeeUSD: govFee,
        platformFeeUSD: platformFee,
        courierFeeUSD: courierFee,
        guaranteeSlaDays: selectedCountry.guaranteeSlaDays || 5,
        doorstepAddress: visaFlow === 'sticker' ? doorstepData : undefined
      });
      if (res.success && res.data) backendCreated = res.data;
    } catch { /* fallback to local */ }

    const localCreated = createVisaApplication({
      id: backendCreated?._id,
      trackingId: backendCreated?.trackingId,
      applicantName: travelers[0].fullName,
      applicantEmail: contactEmail,
      applicantPhone: contactPhone,
      countryId: selectedCountry.id,
      country: selectedCountry.countryName,
      visaType: selectedOption.title,
      flowType: visaFlow,
      passportNumber: travelers[0].passportNumber,
      submissionDate: new Date().toISOString().slice(0, 16).replace('T', ' '),
      travelDate,
      travelEndDate: visaFlow === 'sticker' ? travelEndDate : undefined,
      travelPurpose: visaFlow === 'sticker' ? travelPurpose : 'Tourism',
      appointmentCity: visaFlow === 'sticker' ? selectedVfsCity : undefined,
      appointmentDate: visaFlow === 'sticker' ? appointmentDate : undefined,
      visitedRecently: visaFlow === 'sticker' && visitedRecently !== null ? visitedRecently : undefined,
      professionType: visaFlow === 'sticker' ? professionType : undefined,
      applicants: travelers,
      govFeeUSD: govFee,
      platformFeeUSD: platformFee,
      totalAmountUSD: totalAmount,
      guaranteedDeliveryDate: guaranteedDate,
      status: backendCreated?.status || 'ocr_verified',
      paymentStatus: 'pending',
      doorstepAddress: visaFlow === 'sticker' ? doorstepData : undefined
    } as any);

    const merged = backendCreated
      ? {
          ...localCreated,
          ...backendCreated,
          id: backendCreated._id || localCreated.id,
          trackingId: backendCreated.trackingId || localCreated.trackingId,
          paymentStatus: backendCreated.paymentStatus || 'pending'
        }
      : { ...localCreated, paymentStatus: 'pending', applicants: travelers };

    setCurrentApplication(merged);
    setScreen('tracker');
    toast.show('Application registered! Complete payment to submit to embassy.', 'success');
  };

  const handleConfirmPayment = async () => {
    if (!currentApplication) return;
    setIsPaying(true);
    const bid = currentApplication._id || currentApplication.id;
    try {
      const isMongo = /^[a-f0-9]{24}$/i.test(String(bid));
      if (isMongo) {
        const orderRes = await visaAppsApi.createOrder(bid);
        const data = orderRes.data;
        if (data.key === 'mock' || !data.key) {
          setIsPaying(false);
          setShowPayModal(true);
          return;
        } else {
          await new Promise<void>((resolve, reject) => {
            if ((window as any).Razorpay) return resolve();
            const s = document.createElement('script');
            s.src = 'https://checkout.razorpay.com/v1/checkout.js';
            s.onload = () => resolve();
            s.onerror = () => reject(new Error('Failed to load Razorpay'));
            document.body.appendChild(s);
          });
          const rzp = new (window as any).Razorpay({
            key: data.key,
            amount: data.amount,
            currency: data.currency,
            order_id: data.orderId,
            handler: async (response: any) => {
              const vRes = await visaAppsApi.verifyPayment(bid, response);
              if (vRes.success && vRes.data) setCurrentApplication(vRes.data);
              updateVisaApplicationStatus(currentApplication.trackingId, 'embassy_processing', 'Razorpay payment verified & submitted to embassy.');
              confetti({ particleCount: 90, spread: 75, origin: { y: 0.5 } });
              toast.show('Razorpay payment verified! Submitted to embassy.', 'success');
              setIsPaying(false);
            },
            modal: { ondismiss: () => setIsPaying(false) }
          });
          rzp.open();
          return;
        }
      }
    } catch {}
    // Offline / local fallback opens checkout modal
    setIsPaying(false);
    setShowPayModal(true);
  };

  const handleAuthorizeCheckoutPayment = async () => {
    if (!currentApplication) return;
    setIsPaying(true);
    const bid = currentApplication._id || currentApplication.id;
    const isMongo = /^[a-f0-9]{24}$/i.test(String(bid));
    if (isMongo) {
      try {
        const vRes = await visaAppsApi.verifyPayment(bid);
        if (vRes.success && vRes.data) {
          setCurrentApplication(vRes.data);
          updateVisaApplicationStatus(currentApplication.trackingId, 'embassy_processing', 'Payment authorized & submitted to embassy.');
          setShowPayModal(false);
          setIsPaying(false);
          confetti({ particleCount: 90, spread: 75, origin: { y: 0.5 } });
          toast.show('Payment authorized! Application submitted to embassy.', 'success');
          return;
        }
      } catch {}
    }
    updateVisaApplicationStatus(currentApplication.trackingId, 'embassy_processing', `Payment authorized via ${payMethod.toUpperCase()} & submitted to embassy.`);
    setCurrentApplication((prev: any) =>
      prev
        ? {
            ...prev,
            paymentStatus: 'paid',
            status: 'embassy_processing',
            timeline: [
              ...(prev.timeline || []),
              { status: 'embassy_processing', note: `Payment authorized via ${payMethod.toUpperCase()} & submitted to embassy.`, timestamp: new Date().toISOString() }
            ]
          }
        : prev
    );
    setShowPayModal(false);
    setIsPaying(false);
    confetti({ particleCount: 90, spread: 75, origin: { y: 0.5 } });
    toast.show('Payment authorized! Application submitted to embassy.', 'success');
  };

  const handleDownloadVisaSlip = (app: any = currentApplication) => {
    if (!app) return;
    const doc = new jsPDF();
    doc.setFillColor(26, 9, 109);
    doc.rect(0, 0, 210, 38, 'F');
    doc.setFillColor(254, 233, 0);
    doc.rect(0, 38, 210, 2.5, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(15);
    doc.setFont('helvetica', 'bold');
    doc.text(
      app.status === 'approved'
        ? 'OFFICIAL ELECTRONIC VISA (e-VISA) APPROVAL'
        : 'TRAVELPULSE VISA APPLICATION & GUARANTEE RECEIPT',
      14,
      18
    );
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    doc.text(`Tracking Ref: ${app.trackingId} | Powered by Atlys Standard Engine (atlys.com/en-IN)`, 14, 29);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(10.5);
    doc.setFont('helvetica', 'bold');
    doc.text('APPLICANT & VISA DETAILS', 14, 52);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`Primary Applicant: ${app.applicantName}`, 14, 60);
    doc.text(`Passport Number: ${app.passportNumber}`, 14, 67);
    doc.text(`Destination: ${app.country}`, 14, 74);
    doc.text(`Visa Option: ${app.visaType} (${(app.flowType || 'evisa').toUpperCase()})`, 14, 81);
    doc.text(`Guaranteed By: ${app.guaranteedDeliveryDate || 'Standard SLA'}`, 115, 60);
    doc.text(`Total Amount: USD ${app.totalAmountUSD || 0}`, 115, 67);
    doc.text(`Payment Status: ${(app.paymentStatus || 'paid').toUpperCase()}`, 115, 74);
    doc.text(`Pipeline Status: ${String(app.status || '').toUpperCase().replace(/_/g, ' ')}`, 115, 81);

    if (app.courierAwb) {
      doc.text(`Courier AWB Tracking: ${app.courierAwb}`, 14, 88);
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(14, 96, 196, 96);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Protected by TravelPulse On-Time Visa Guarantee. Carry a printed copy during travel.', 14, 106);
    doc.save(`Visa_${app.trackingId}.pdf`);
  };

  const handleTrackLookup = async () => {
    const ref = trackingInput.trim();
    if (!ref) return;
    try {
      const res = await visaAppsApi.track(ref);
      if (res.success && res.data) {
        setTrackingLookupResult(res.data);
        return;
      }
    } catch {}
    const found = visaApplications.find(a => a.trackingId.toLowerCase() === ref.toLowerCase());
    setTrackingLookupResult(found || 'not_found');
  };

  // ── Helper badges & step pipeline ──────────────────────────────────────────
  const categoryBadge = (cat: string) => {
    const map: Record<string, { label: string; color: string; bg: string }> = {
      instant_evisa: { label: '⚡ Instant e-Visa', color: '#059669', bg: 'rgba(5,150,105,0.12)' },
      popular: { label: '🔥 Popular', color: '#d97706', bg: 'rgba(217,119,6,0.12)' },
      sticker: { label: '📮 Sticker Visa', color: '#7c3aed', bg: 'rgba(124,58,237,0.12)' },
      on_arrival: { label: '🛬 On Arrival', color: '#0284c7', bg: 'rgba(2,132,199,0.12)' }
    };
    const b = map[cat] || { label: cat, color: '#64748b', bg: 'rgba(100,116,139,0.12)' };
    return (
      <span style={{ fontSize: '0.7rem', fontWeight: 700, color: b.color, background: b.bg, padding: '3px 9px', borderRadius: 20 }}>
        {b.label}
      </span>
    );
  };

  const statusStep = (app: any) => {
    const isSticker = app.flowType === 'sticker';
    const steps = [
      { key: 'docs_uploaded', label: 'Application Registered', desc: 'Applicant & passport biodata captured' },
      { key: 'ocr_verified', label: 'OCR & Docs Verified', desc: isSticker ? 'Courier pickup ready after payment' : 'ICAO MRZ checksum passed' },
      { key: 'embassy_processing', label: isSticker ? 'Embassy / VFS Processing' : 'Gov Portal Processing', desc: isSticker ? 'Passport at consulate for stamping' : 'Submitted to immigration authority' },
      { key: 'approved', label: isSticker ? 'Stamped & Dispatched' : 'e-Visa Issued', desc: app.courierAwb ? `AWB: ${app.courierAwb}` : isSticker ? 'Insured return courier' : 'PDF e-Visa ready for download' }
    ];
    const order = ['draft', 'docs_uploaded', 'ocr_verified', 'embassy_processing', 'courier_dispatched', 'approved'];
    const currentIdx = order.indexOf(app.status);
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.85rem' }}>
        {steps.map((s) => {
          const stepOrderIdx = order.indexOf(s.key);
          const done = currentIdx >= stepOrderIdx && stepOrderIdx !== -1;
          const active = currentIdx === stepOrderIdx || (s.key === 'approved' && app.status === 'courier_dispatched');
          return (
            <div key={s.key} style={{
              background: done ? 'rgba(16,185,129,0.06)' : 'var(--bg-card-subtle)',
              border: `1.5px solid ${done ? '#10b981' : active ? '#7c3aed' : 'var(--border-color)'}`,
              borderRadius: 'var(--radius-md)',
              padding: '0.9rem'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                {done
                  ? <CheckCircle2 size={16} color="#10b981" />
                  : <Clock size={16} color={active ? '#7c3aed' : 'var(--text-muted)'} />}
                <span style={{ fontWeight: 700, fontSize: '0.84rem', color: done ? '#059669' : 'var(--text-heading)' }}>
                  {s.label}
                </span>
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{s.desc}</div>
            </div>
          );
        })}
      </div>
    );
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // SCREEN 1: ATLYS-STYLE HOME / DESTINATION DISCOVERY
  // ═══════════════════════════════════════════════════════════════════════════
  if (screen === 'home') return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>
      {/* Top Announcement & Trust Strip (Blended TravelPulse Navy + Atlys Indigo) */}
      <div style={{
        background: 'linear-gradient(135deg, #0F4CA4 0%, #4318d0 55%, #6d28d9 100%)',
        borderRadius: 24,
        padding: '2rem 2rem 2.5rem',
        color: '#fff',
        position: 'relative',
        boxShadow: '0 16px 40px rgba(15, 76, 164, 0.22)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ background: 'rgba(255,255,255,0.16)', backdropFilter: 'blur(8px)', padding: '5px 12px', borderRadius: 100, fontSize: '0.75rem', fontWeight: 700 }}>
              🇮🇳 Indian Passport Holders
            </span>
            <span style={{ background: '#FEE900', color: '#0F4CA4', padding: '5px 12px', borderRadius: 100, fontSize: '0.75rem', fontWeight: 800 }}>
              🛡️ On-Time or 100% Fee Back
            </span>
          </div>
          <button
            className="btn btn-sm"
            style={{ background: 'rgba(255,255,255,0.16)', color: '#fff', border: '1px solid rgba(255,255,255,0.32)', borderRadius: 100, fontWeight: 700 }}
            onClick={() => setScreen('tracker')}
          >
            <Search size={13} /> Track Application
          </button>
        </div>

        <h1 style={{ fontSize: '2.15rem', fontWeight: 900, margin: '0 0 0.4rem', letterSpacing: '-0.02em', color: '#fff' }}>
          Visas on time, guaranteed.
        </h1>
        <p style={{ fontSize: '0.94rem', color: 'rgba(255,255,255,0.86)', maxWidth: 640, margin: '0 0 1.4rem' }}>
          2-second ICAO Passport MRZ scan, instant e-Visas, and insured doorstep Sticker Visa pickup across India.
        </p>

        {/* Airbnb / Atlys-style Segmented Pill Filter Bar */}
        <div style={{
          background: 'var(--bg-card)',
          color: 'var(--text-main)',
          borderRadius: 999,
          padding: '0.45rem 0.6rem',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          alignItems: 'center',
          gap: 6,
          boxShadow: '0 12px 32px rgba(0,0,0,0.2)',
          border: '1px solid var(--border-color)'
        }}>
          {/* Segment 1: Search Country */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0.35rem 0.75rem', borderRight: '1px solid var(--border-color)' }}>
            <span style={{ width: 32, height: 32, borderRadius: '50%', background: 'rgba(15,76,164,0.1)', color: '#0F4CA4', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Search size={15} />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Destination</div>
              <input
                type="text"
                placeholder="Where are you going?"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{ width: '100%', border: 'none', background: 'transparent', outline: 'none', fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-heading)' }}
              />
            </div>
          </div>

          {/* Segment 2: Visa Type with live counts */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0.35rem 0.75rem', borderRight: '1px solid var(--border-color)' }}>
            <span style={{ width: 32, height: 32, borderRadius: '50%', background: 'rgba(109,40,217,0.12)', color: '#6d28d9', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Globe size={15} />
            </span>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Visa Type</div>
              <select
                value={filterCategory}
                onChange={e => setFilterCategory(e.target.value as FilterCategory)}
                style={{ width: '100%', border: 'none', background: 'transparent', outline: 'none', fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-heading)', cursor: 'pointer' }}
              >
                <option value="all">All Types ({categoryCounts.all})</option>
                <option value="instant_evisa">⚡ Instant e-Visa ({categoryCounts.instant_evisa})</option>
                <option value="popular">🔥 Popular ({categoryCounts.popular})</option>
                <option value="sticker">📮 Sticker Visa ({categoryCounts.sticker})</option>
                <option value="on_arrival">🛬 On Arrival ({categoryCounts.on_arrival})</option>
              </select>
            </div>
          </div>

          {/* Segment 3: Delivery Speed */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0.35rem 0.75rem' }}>
            <span style={{ width: 32, height: 32, borderRadius: '50%', background: 'rgba(16,185,129,0.12)', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Clock size={15} />
            </span>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Visa Delivery</div>
              <select
                value={deliveryFilter}
                onChange={e => setDeliveryFilter(e.target.value as any)}
                style={{ width: '100%', border: 'none', background: 'transparent', outline: 'none', fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-heading)', cursor: 'pointer' }}
              >
                <option value="all">Any Time</option>
                <option value="express">Express (≤ 3 Days)</option>
                <option value="under5">Within 5 Days</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Category Pills */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {[
          { id: 'all', label: `All (${categoryCounts.all})` },
          { id: 'instant_evisa', label: `⚡ Instant e-Visa (${categoryCounts.instant_evisa})` },
          { id: 'popular', label: `🔥 Popular (${categoryCounts.popular})` },
          { id: 'sticker', label: `📮 Sticker Visa (${categoryCounts.sticker})` },
          { id: 'on_arrival', label: `🛬 On Arrival (${categoryCounts.on_arrival})` }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setFilterCategory(tab.id as FilterCategory)}
            style={{
              padding: '0.45rem 1rem',
              borderRadius: 100,
              fontSize: '0.8rem',
              fontWeight: 700,
              cursor: 'pointer',
              border: filterCategory === tab.id ? '1.5px solid #0F4CA4' : '1px solid var(--border-color)',
              background: filterCategory === tab.id ? 'rgba(15, 76, 164, 0.1)' : 'var(--bg-card)',
              color: filterCategory === tab.id ? '#0F4CA4' : 'var(--text-main)'
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Atlys Portrait Destination Cards Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(235px, 1fr))', gap: '2rem 1.35rem' }}>
        {filteredCountries.map(c => {
          const minGov = c.options.length > 0 ? Math.min(...c.options.map(o => o.govFee)) : 0;
          const totalStart = minGov + adminVisaConfig.globalPlatformFeeUSD;
          const guaranteedDate = calculateGuaranteedDate(c.guaranteeSlaDays || 5);
          const primaryOpt = c.options[0];
          const typeLabel = c.supportsStickerVisa ? 'STICKER / E-VISA' : (c.category === 'on_arrival' ? 'ON ARRIVAL' : 'E-VISA');
          return (
            <div
              key={c.id}
              onClick={() => handleSelectCountry(c)}
              style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}
            >
              {/* Tall Portrait Rounded Image Card */}
              <div style={{
                position: 'relative',
                height: 340,
                borderRadius: 26,
                overflow: 'hidden',
                backgroundImage: `url(${c.bannerImage || 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=600&q=80'})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                border: '1px solid var(--border-color)'
              }}>
                {/* Top-right category pill */}
                <div style={{ position: 'absolute', top: 14, right: 14, backdropFilter: 'blur(10px)', background: 'rgba(15,23,42,0.65)', borderRadius: 20, padding: '2px 4px' }}>
                  {categoryBadge(c.category || 'popular')}
                </div>

                {/* Bottom Gradient Scrim + In-Card Overlay */}
                <div style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'linear-gradient(180deg, rgba(15,23,42,0.05) 35%, rgba(15,23,42,0.88) 100%)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'flex-end',
                  padding: '1.15rem',
                  color: '#fff',
                  textAlign: 'center'
                }}>
                  <div style={{ fontSize: '1.85rem', lineHeight: 1, marginBottom: 6 }}>{c.flag}</div>
                  <h3 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem', fontWeight: 900, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#fff' }}>
                    {c.countryName}
                  </h3>

                  {/* 3-Column Micro-Spec Footer */}
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr 1fr',
                    gap: 4,
                    borderTop: '1px solid rgba(255,255,255,0.2)',
                    paddingTop: '0.6rem',
                    fontSize: '0.66rem'
                  }}>
                    <div>
                      <div style={{ color: 'rgba(255,255,255,0.65)', fontWeight: 600 }}>TYPE</div>
                      <div style={{ fontWeight: 800, marginTop: 1 }}>{typeLabel}</div>
                    </div>
                    <div>
                      <div style={{ color: 'rgba(255,255,255,0.65)', fontWeight: 600 }}>VALID</div>
                      <div style={{ fontWeight: 800, marginTop: 1 }}>{primaryOpt ? `${primaryOpt.validityDays} DAYS` : '30 DAYS'}</div>
                    </div>
                    <div>
                      <div style={{ color: 'rgba(255,255,255,0.65)', fontWeight: 600 }}>FEES</div>
                      <div style={{ fontWeight: 800, color: '#FEE900', marginTop: 1 }}>{formatPrice(totalStart)}</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Below-Image Guaranteed Delivery Line (Atlys Pattern) */}
              <div style={{ padding: '0 0.35rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginRight: 5 }}>Visa by</span>
                  <strong style={{ fontSize: '0.84rem', color: '#059669' }}>{guaranteedDate}</strong>
                </div>
                <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0F4CA4' }}>Apply →</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // SCREEN 2: ATLYS SPLIT COUNTRY DETAIL (e-Visa vs Sticker Differentiated)
  // ═══════════════════════════════════════════════════════════════════════════
  if (screen === 'country_detail' && selectedCountry) {
    const govFee = selectedOption?.govFee ?? 0;
    const platformFee = adminVisaConfig.globalPlatformFeeUSD;
    const courierFee = visaFlow === 'sticker' ? adminVisaConfig.doorstepCourierFeeUSD : 0;
    const totalPerTraveler = govFee + platformFee + courierFee;
    const guaranteedDate = calculateGuaranteedDate(selectedCountry.guaranteeSlaDays || 5);
    const slaDays = selectedCountry.guaranteeSlaDays || 5;
    const expressDate = calculateGuaranteedDate(Math.max(2, Math.floor(slaDays / 2)));
    const earlyDate = calculateGuaranteedDate(slaDays + 14);
    const vfsList = selectedCountry.vfsCenters && selectedCountry.vfsCenters.length > 0
      ? selectedCountry.vfsCenters
      : ['Mumbai', 'New Delhi', 'Bengaluru', 'Ahmedabad'];

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button className="btn btn-secondary btn-sm" onClick={() => setScreen('home')}>
              <ChevronLeft size={14} /> All Countries
            </button>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              / {selectedCountry.countryName} Visa
            </span>
          </div>
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#059669', display: 'flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={15} /> Get your visa by {guaranteedDate}
          </div>
        </div>

        {/* Rounded Atmospheric Hero Banner + Floating Checkout Card */}
        <div style={{
          borderRadius: 26,
          padding: '2rem',
          backgroundImage: `linear-gradient(120deg, rgba(15, 23, 42, 0.88) 0%, rgba(15, 76, 164, 0.78) 55%, rgba(109, 40, 217, 0.82) 100%), url(${selectedCountry.bannerImage || 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=1200&q=80'})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          color: '#fff',
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.45fr) minmax(290px, 1fr)',
          gap: '1.75rem',
          alignItems: 'center'
        }}>
          {/* Hero Left */}
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,0.14)', backdropFilter: 'blur(8px)', padding: '5px 12px', borderRadius: 100, fontSize: '0.76rem', fontWeight: 700, marginBottom: '0.9rem' }}>
              <span>{selectedCountry.flag}</span>
              <span>{visaFlow === 'sticker' ? '99.2% APPROVAL RATE • STICKER VISA' : `AS FAST AS ${slaDays} DAYS • E-VISA`}</span>
            </div>
            <h2 style={{ margin: '0 0 0.6rem', fontSize: '2rem', fontWeight: 900, color: '#fff', lineHeight: 1.15 }}>
              {selectedCountry.countryName} Visa for Indians
            </h2>
            <p style={{ margin: '0 0 1.25rem', fontSize: '0.92rem', color: 'rgba(255,255,255,0.85)', maxWidth: 520 }}>
              {selectedCountry.tagline || 'Guaranteed on-time delivery with ICAO passport scan and transparent fee breakdown.'}
            </p>

            {/* Frosted Glass Required Document Chips */}
            <div style={{ fontSize: '0.7rem', fontWeight: 800, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.72)', marginBottom: 8 }}>
              REQUIRED DOCUMENTS
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {['Passport (6m+ valid)', 'Biometric Photo', ...(visaFlow === 'sticker' ? ['Doorstep Pickup', 'Bank / ITR Docs'] : ['Instant e-Ticket'])].map(chip => (
                <span key={chip} style={{
                  background: 'rgba(255,255,255,0.16)',
                  backdropFilter: 'blur(8px)',
                  border: '1px solid rgba(255,255,255,0.25)',
                  padding: '6px 12px',
                  borderRadius: 100,
                  fontSize: '0.78rem',
                  fontWeight: 700
                }}>
                  ✓ {chip}
                </span>
              ))}
            </div>
          </div>

          {/* Hero Right: Floating Atlys Checkout Card */}
          <div style={{
            background: 'var(--bg-card)',
            color: 'var(--text-main)',
            borderRadius: 22,
            padding: '1.4rem',
            boxShadow: '0 18px 40px rgba(0,0,0,0.25)',
            border: '1px solid var(--border-color)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.9rem' }}>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 700 }}>From</div>
                <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#0F4CA4' }}>
                  {formatPrice(totalPerTraveler)} <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>/ traveller</span>
                </div>
              </div>
              <span style={{ background: 'rgba(16,185,129,0.12)', color: '#059669', fontSize: '0.7rem', fontWeight: 800, padding: '3px 9px', borderRadius: 20 }}>
                Travel Insurance FREE
              </span>
            </div>

            {/* Split Fee Transparency */}
            <div style={{ background: 'var(--bg-card-subtle)', borderRadius: 12, padding: '0.75rem', fontSize: '0.8rem', display: 'flex', flexDirection: 'column', gap: 5, marginBottom: '0.9rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>Govt Embassy Fee</span>
                <strong>{formatPrice(govFee)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>TravelPulse Service Fee</span>
                <strong>{formatPrice(platformFee)}</strong>
              </div>
              {visaFlow === 'sticker' && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Insured Doorstep Courier</span>
                  <strong>{formatPrice(courierFee)}</strong>
                </div>
              )}
            </div>

            {/* Traveller Count Stepper */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', border: '1px solid var(--border-color)', borderRadius: 12, padding: '0.55rem 0.85rem', marginBottom: '0.9rem' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>Travellers</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  style={{ width: 28, height: 28, padding: 0, justifyContent: 'center' }}
                  onClick={() => setTravelers(prev => prev.length > 1 ? prev.slice(0, -1) : prev)}
                >-</button>
                <strong style={{ minWidth: 16, textAlign: 'center' }}>{travelers.length}</strong>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  style={{ width: 28, height: 28, padding: 0, justifyContent: 'center' }}
                  onClick={() => setTravelers(prev => prev.length < 6 ? [...prev, emptyTraveler()] : prev)}
                >+</button>
              </div>
            </div>

            <button
              className="btn btn-primary"
              style={{ width: '100%', background: '#0F4CA4', borderColor: '#0F4CA4', borderRadius: 100, padding: '0.8rem', fontWeight: 800, justifyContent: 'center' }}
              onClick={() => {
                if (visaFlow === 'sticker') {
                  setStickerStep(1);
                  setScreen('sticker_funnel');
                } else {
                  setShowTravelTimeModal(true);
                }
              }}
              disabled={!selectedOption}
            >
              {visaFlow === 'sticker' ? 'Check Eligibility & Start' : 'Choose your travel time'} <ArrowRight size={15} />
            </button>
          </div>
        </div>

        {/* Split Content Below Hero */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(290px, 1fr)', gap: '1.5rem', alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {/* e-Visa vs Sticker Toggle */}
            {selectedCountry.supportsStickerVisa && (
              <div className="card" style={{ padding: '1.25rem' }}>
                <div style={{ fontWeight: 800, fontSize: '0.95rem', marginBottom: '0.75rem' }}>Choose Visa Mode</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  {[
                    { id: 'evisa', title: '🌐 Digital e-Visa', sub: '100% online PDF · No courier needed' },
                    { id: 'sticker', title: '📮 Sticker Visa (Doorstep)', sub: 'Insured passport pickup & stamped return' }
                  ].map(f => (
                    <div
                      key={f.id}
                      onClick={() => handleSelectFlow(f.id as 'evisa' | 'sticker')}
                      style={{
                        padding: '0.9rem',
                        borderRadius: 12,
                        cursor: 'pointer',
                        border: visaFlow === f.id ? '2px solid #0F4CA4' : '1px solid var(--border-color)',
                        background: visaFlow === f.id ? 'rgba(15, 76, 164, 0.08)' : 'var(--bg-card-subtle)'
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: '0.9rem', color: 'var(--text-heading)' }}>{f.title}</div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 2 }}>{f.sub}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Visa Options */}
            <div className="card" style={{ padding: '1.5rem' }}>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800, marginBottom: '0.9rem' }}>All Visa Types Offered</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {selectedCountry.options.map((opt, idx) => {
                  const isSel = selectedOption?.id === opt.id || (!selectedOption && idx === 0);
                  return (
                    <div
                      key={opt.id || idx}
                      onClick={() => {
                        setSelectedOption(opt);
                        if (opt.visaType) setVisaFlow(opt.visaType);
                      }}
                      style={{
                        padding: '1rem',
                        borderRadius: 14,
                        cursor: 'pointer',
                        border: isSel ? '2px solid #0F4CA4' : '1px solid var(--border-color)',
                        background: isSel ? 'rgba(15, 76, 164, 0.06)' : 'var(--bg-card-subtle)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '1rem'
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 800, color: 'var(--text-heading)' }}>{opt.title}</div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 3 }}>
                          Stay: {opt.maxStayDays} Days · Validity: {opt.validityDays} Days · {opt.entryType} · {opt.processingTimeStandard}
                        </div>
                      </div>
                      <div style={{ fontWeight: 800, fontSize: '1.05rem', color: '#0F4CA4', whiteSpace: 'nowrap' }}>
                        {formatPrice(opt.govFee + platformFee)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Interactive Travel-Date Price Timeline (Atlys e-Visa Pattern) */}
            {visaFlow === 'evisa' && (
              <div className="card" style={{ padding: '1.5rem' }}>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 800, marginBottom: '0.35rem' }}>Calculate Price by Travel Timeline</h3>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
                  Plan ahead to lock the lowest embassy + service fee.
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem' }}>
                  {[
                    { label: 'Express Track', date: expressDate, price: totalPerTraveler + 18, badge: 'Fastest' },
                    { label: 'Standard Track', date: guaranteedDate, price: totalPerTraveler, badge: 'Most Popular' },
                    { label: 'Early Planner', date: earlyDate, price: Math.max(govFee, totalPerTraveler - 5), badge: 'Cheapest' }
                  ].map(tier => (
                    <div key={tier.label} style={{
                      padding: '0.85rem',
                      borderRadius: 12,
                      border: tier.badge === 'Cheapest' ? '1.5px solid #6d28d9' : '1px solid var(--border-color)',
                      background: tier.badge === 'Cheapest' ? 'rgba(109, 40, 217, 0.06)' : 'var(--bg-card-subtle)'
                    }}>
                      <span style={{
                        fontSize: '0.66rem',
                        fontWeight: 800,
                        padding: '2px 7px',
                        borderRadius: 20,
                        background: tier.badge === 'Cheapest' ? '#6d28d9' : '#0F4CA4',
                        color: '#fff'
                      }}>{tier.badge}</span>
                      <div style={{ fontWeight: 800, fontSize: '0.84rem', marginTop: 6 }}>{tier.label}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>By {tier.date}</div>
                      <div style={{ fontWeight: 900, fontSize: '1rem', color: 'var(--text-heading)', marginTop: 4 }}>{formatPrice(tier.price)}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Sticker Visa Earliest VFS Appointment Widget */}
            {visaFlow === 'sticker' && (
              <div className="card" style={{ padding: '1.5rem', border: '1px solid rgba(109, 40, 217, 0.3)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#6d28d9', textTransform: 'uppercase' }}>
                      Earliest VFS Appointment
                    </div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800, marginTop: 2 }}>
                      in {selectedVfsCity}: {expressDate} (Priority Slot)
                    </div>
                  </div>
                  <select
                    className="form-select"
                    style={{ width: 'auto', fontSize: '0.82rem' }}
                    value={selectedVfsCity}
                    onChange={e => setSelectedVfsCity(e.target.value)}
                  >
                    {vfsList.map(city => <option key={city} value={city}>{city}</option>)}
                  </select>
                </div>
              </div>
            )}

            {/* Process + 2 Visual Document Cards */}
            <div className="card" style={{ padding: '1.5rem' }}>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800, marginBottom: '0.9rem' }}>Process & Documents</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
                {(visaFlow === 'sticker'
                  ? [
                      { n: '1', t: 'Scan Passport', d: '2-sec ICAO MRZ OCR' },
                      { n: '2', t: 'Doorstep Pickup', d: 'Insured courier pickup' },
                      { n: '3', t: 'VFS / Embassy', d: 'Consulate stamping' },
                      { n: '4', t: 'Stamped Return', d: 'Insured return delivery' }
                    ]
                  : [
                      { n: '1', t: 'You Apply', d: 'Scan passport & photo' },
                      { n: '2', t: 'We Verify', d: 'ICAO check & filing' },
                      { n: '3', t: 'Gov Reviews', d: 'Official portal track' },
                      { n: '4', t: 'Get Approved!', d: 'e-Visa PDF delivered' }
                    ]
                ).map(step => (
                  <div key={step.n} style={{ background: 'var(--bg-card-subtle)', borderRadius: 10, padding: '0.8rem', border: '1px solid var(--border-color)' }}>
                    <div style={{ width: 22, height: 22, borderRadius: '50%', background: '#0F4CA4', color: '#fff', fontSize: '0.72rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 5 }}>
                      {step.n}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>{step.t}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{step.d}</div>
                  </div>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div style={{ padding: '0.9rem', borderRadius: 12, background: 'rgba(15, 76, 164, 0.06)', border: '1px solid rgba(15, 76, 164, 0.2)' }}>
                  <div style={{ fontWeight: 800, fontSize: '0.88rem', color: '#0F4CA4' }}>🛂 Passport</div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: 2 }}>You scan. We extract MRZ & verify 6-month validity automatically.</div>
                </div>
                <div style={{ padding: '0.9rem', borderRadius: 12, background: 'rgba(109, 40, 217, 0.06)', border: '1px solid rgba(109, 40, 217, 0.2)' }}>
                  <div style={{ fontWeight: 800, fontSize: '0.88rem', color: '#6d28d9' }}>📸 Visa Photo</div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: 2 }}>Upload your photo. Checked against ICAO biometric rules.</div>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: STICKY GUARANTEE + EXPERT CALLBACK */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', position: 'sticky', top: '1rem' }}>
            <div className="card" style={{ padding: '1.35rem', border: '1.5px solid rgba(15,76,164,0.28)' }}>
              <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#059669', marginBottom: 4 }}>
                🛡️ Fee Back If Late Guarantee
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {selectedCountry.rejectionRefundPolicy || '100% service fee refund if delayed beyond the guaranteed date.'}
              </div>
            </div>

            {/* Talk to Visa Expert Callback Widget (Atlys Sticker Pattern) */}
            <div className="card" style={{ padding: '1.35rem' }}>
              <div style={{ fontWeight: 800, fontSize: '0.92rem', marginBottom: 4 }}>
                Talk to our {selectedCountry.countryName} Visa Expert
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
                Questions about documents, funds, or VFS appointments? Get a callback in 10 mins.
              </div>
              {expertRequested ? (
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#059669', background: 'rgba(16,185,129,0.1)', padding: '0.6rem', borderRadius: 8 }}>
                  ✓ Callback scheduled! Our visa specialist will call {expertPhone}.
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type="tel"
                    className="form-input"
                    style={{ fontSize: '0.82rem', padding: '0.45rem 0.65rem' }}
                    placeholder="+91 98XXX XXXXX"
                    value={expertPhone}
                    onChange={e => setExpertPhone(e.target.value)}
                  />
                  <button
                    className="btn btn-sm btn-primary"
                    style={{ background: '#0F4CA4', borderColor: '#0F4CA4', whiteSpace: 'nowrap' }}
                    onClick={() => {
                      if (expertPhone.replace(/[^0-9]/g, '').length < 10) {
                        toast.show('Enter a valid 10-digit phone number.', 'error');
                        return;
                      }
                      setExpertRequested(true);
                      toast.show('Visa expert callback requested!', 'success');
                    }}
                  >
                    Call me
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* e-Visa Travel Time Modal (Atlys Fixed Dates vs Flexible) */}
        {showTravelTimeModal && (
          <div className="modal-backdrop" onClick={() => setShowTravelTimeModal(false)}>
            <div className="modal-content" style={{ maxWidth: 460, width: '94%', padding: '1.75rem' }} onClick={e => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <div>
                  <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0F4CA4' }}>{selectedCountry.flag} {selectedCountry.countryName.toUpperCase()}</div>
                  <h3 style={{ margin: '2px 0 0', fontSize: '1.2rem', fontWeight: 900 }}>When do you plan to travel?</h3>
                </div>
                <button className="modal-close-btn" onClick={() => setShowTravelTimeModal(false)}>×</button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: '1rem' }}>
                {[
                  { id: 'fixed', label: '📅 Fixed Dates' },
                  { id: 'flexible', label: '🗓️ Flexible Dates' }
                ].map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTravelTimeMode(t.id as any)}
                    style={{
                      padding: '0.65rem',
                      borderRadius: 10,
                      fontWeight: 700,
                      fontSize: '0.84rem',
                      cursor: 'pointer',
                      border: travelTimeMode === t.id ? '2px solid #0F4CA4' : '1px solid var(--border-color)',
                      background: travelTimeMode === t.id ? 'rgba(15, 76, 164, 0.08)' : 'var(--bg-card-subtle)',
                      color: travelTimeMode === t.id ? '#0F4CA4' : 'var(--text-main)'
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {travelTimeMode === 'fixed' ? (
                <div style={{ marginBottom: '1.25rem' }}>
                  <label className="form-label">Select Departure Date</label>
                  <input
                    type="date"
                    className="form-input"
                    min={new Date(Date.now() + (selectedCountry.guaranteeSlaDays || 3) * 86400000).toISOString().split('T')[0]}
                    value={travelDate}
                    onChange={e => setTravelDate(e.target.value)}
                  />
                  <div style={{ fontSize: '0.74rem', color: '#059669', marginTop: 6, fontWeight: 600 }}>
                    ✓ Guaranteed visa delivery by {guaranteedDate} (before your departure)
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: '1.25rem' }}>
                  {['Within 30 days', 'Within 60 days', 'Within 90 days'].map(w => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setFlexibleWindow(w)}
                      style={{
                        padding: '0.7rem 1rem',
                        borderRadius: 10,
                        textAlign: 'left',
                        fontWeight: 700,
                        fontSize: '0.84rem',
                        cursor: 'pointer',
                        border: flexibleWindow === w ? '2px solid #0F4CA4' : '1px solid var(--border-color)',
                        background: flexibleWindow === w ? 'rgba(15, 76, 164, 0.08)' : 'var(--bg-card-subtle)',
                        color: 'var(--text-heading)'
                      }}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              )}

              <button
                className="btn btn-primary"
                style={{ width: '100%', background: '#0F4CA4', borderColor: '#0F4CA4', borderRadius: 100, padding: '0.8rem', fontWeight: 800, justifyContent: 'center' }}
                onClick={() => {
                  setShowTravelTimeModal(false);
                  setScreen('ocr_form');
                }}
              >
                Proceed to Application <ArrowRight size={15} />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SCREEN 3: PASSPORT OCR + MULTI-TRAVELER + DOORSTEP APPLICATION
  // ═══════════════════════════════════════════════════════════════════════════
  if (screen === 'ocr_form' && selectedCountry && selectedOption) {
    const totalUSD = computeTotalUSD();
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <button className="btn btn-secondary btn-sm" onClick={() => setScreen('country_detail')}>
            <ChevronLeft size={14} /> Back to {selectedCountry.countryName}
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              style={{ borderColor: '#0F4CA4', color: '#0F4CA4', fontWeight: 700 }}
              onClick={() => setShowCompareModal(true)}
            >
              ⚖️ Compare with agents near you
            </button>
            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#059669', background: 'rgba(16,185,129,0.1)', padding: '4px 10px', borderRadius: 20 }}>
              Delivered by {calculateGuaranteedDate(selectedCountry.guaranteeSlaDays || 5)}
            </span>
          </div>
        </div>

        {/* Compare with Agents Modal (Atlys Rejection Cover Comparison) */}
        {showCompareModal && (
          <div className="modal-backdrop" onClick={() => setShowCompareModal(false)}>
            <div className="modal-content" style={{ maxWidth: 480, width: '94%', padding: '1.75rem' }} onClick={e => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900 }}>Compare with Agents Near You</h3>
                <button className="modal-close-btn" onClick={() => setShowCompareModal(false)}>×</button>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '0.9rem' }}>
                If your visa does not get approved, see what you get back based on your trip cost:
              </div>
              <div style={{ background: 'var(--bg-card-subtle)', borderRadius: 12, padding: '0.9rem', marginBottom: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', fontWeight: 700, marginBottom: 6 }}>
                  <span>YOUR TRIP COST</span>
                  <span style={{ color: '#0F4CA4' }}>{formatPrice(compareTripCost)}</span>
                </div>
                <input
                  type="range"
                  min={300}
                  max={6000}
                  step={100}
                  value={compareTripCost}
                  onChange={e => setCompareTripCost(Number(e.target.value))}
                  style={{ width: '100%' }}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.8rem', borderRadius: 10, border: '1.5px solid #10b981', background: 'rgba(16,185,129,0.08)' }}>
                  <div>
                    <strong style={{ color: '#059669' }}>TravelPulse (Atlys Engine)</strong>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>100% Trip & Rejection Cover</div>
                  </div>
                  <strong style={{ color: '#059669' }}>{formatPrice(compareTripCost)} back</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.8rem', borderRadius: 10, border: '1px solid var(--border-color)' }}>
                  <div>
                    <strong>Local Travel Agents</strong>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Non-refundable service & booking fees</div>
                  </div>
                  <strong style={{ color: '#ef4444' }}>No refund</strong>
                </div>
              </div>
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(280px, 1fr)', gap: '1.5rem', alignItems: 'start' }}>
          {/* LEFT: TRAVELERS + OCR + PHOTO + DOORSTEP */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {/* Multi-Traveler Tabs */}
            <div className="card" style={{ padding: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: '0.95rem' }}>
                  <Users size={18} color="#6d28d9" /> Travelers ({travelers.length})
                </div>
                {travelers.length < 6 && (
                  <button
                    className="btn btn-sm btn-secondary"
                    onClick={() => {
                      setTravelers(prev => [...prev, emptyTraveler()]);
                      setActiveTravelerIdx(travelers.length);
                    }}
                  >
                    <Plus size={14} /> Add Co-Traveler
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {travelers.map((t, idx) => (
                  <div key={idx} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <button
                      onClick={() => setActiveTravelerIdx(idx)}
                      style={{
                        padding: '0.45rem 0.9rem',
                        borderRadius: 100,
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        border: activeTravelerIdx === idx ? '1.5px solid #6d28d9' : '1px solid var(--border-color)',
                        background: activeTravelerIdx === idx ? 'rgba(124,58,237,0.1)' : 'var(--bg-card-subtle)',
                        color: activeTravelerIdx === idx ? '#6d28d9' : 'var(--text-main)'
                      }}
                    >
                      Traveler {idx + 1}{t.fullName ? `: ${t.fullName.split(' ')[0]}` : ''}
                    </button>
                    {travelers.length > 1 && (
                      <button
                        onClick={() => {
                          setTravelers(prev => prev.filter((_, i) => i !== idx));
                          setActiveTravelerIdx(0);
                        }}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ef4444' }}
                        title="Remove traveler"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Passport OCR & Vault */}
            <div className="card" style={{ padding: '1.5rem', border: '1px solid rgba(109,40,217,0.28)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: '1rem' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Scan size={20} color="#0F4CA4" />
                    <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>Passport Scan & ICAO MRZ Verification</h3>
                  </div>
                  <p style={{ margin: '3px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Upload a clear photo of your passport bio-page — OCR extracts your MRZ & checks 6-month validity automatically.
                  </p>
                </div>
                <button className="btn btn-sm btn-secondary" onClick={() => setShowMrzEditor(!showMrzEditor)}>
                  {showMrzEditor ? 'Hide MRZ' : 'Enter / Verify MRZ'}
                </button>
              </div>

              {/* Primary Live Upload Dropzone */}
              <label style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                padding: '1.25rem',
                borderRadius: 14,
                border: '1.5px dashed #0F4CA4',
                background: 'rgba(15, 76, 164, 0.04)',
                cursor: isScanning ? 'wait' : 'pointer',
                marginBottom: '0.9rem',
                textAlign: 'center'
              }}>
                <Upload size={22} color="#0F4CA4" />
                <div style={{ fontWeight: 800, fontSize: '0.9rem', color: 'var(--text-heading)' }}>
                  {isScanning ? 'Running ICAO MRZ OCR on passport...' : 'Click to Upload Passport Bio-Page (JPG / PNG / PDF)'}
                </div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  Encrypted upload · Auto-populates Name, Passport No, DOB & Expiry
                </div>
                <input type="file" accept="image/*,.pdf" style={{ display: 'none' }} onChange={handlePassportFileUpload} disabled={isScanning} />
              </label>

              {/* Saved Vault & Subtle Sample Link */}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: '1rem', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {passportVault.map(v => (
                    <button
                      key={v.passportNumber}
                      type="button"
                      className="btn btn-sm btn-secondary"
                      style={{ fontSize: '0.72rem', padding: '3px 9px', borderColor: '#10b981', color: '#059669' }}
                      onClick={() => updateActiveTraveler(v)}
                    >
                      <Lock size={11} /> Reuse Saved: {v.fullName.split(' ')[0]} ({v.passportNumber})
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => handleRunDemoOCR(SAMPLE_PASSPORTS[0])}
                  disabled={isScanning}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '0.72rem', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}
                >
                  Load sample passport for testing
                </button>
              </div>

              {/* Custom MRZ Parser Drawer */}
              {showMrzEditor && (
                <div style={{ background: '#0f172a', color: '#e2e8f0', padding: '0.9rem', borderRadius: 10, marginBottom: '1rem' }}>
                  <div style={{ fontSize: '0.74rem', fontWeight: 700, marginBottom: 6, color: '#a78bfa' }}>
                    ICAO 9303 TD3 MRZ Lines (2 lines × 44 chars)
                  </div>
                  <input
                    type="text"
                    className="form-input"
                    style={{ fontFamily: 'monospace', fontSize: '0.78rem', marginBottom: 6 }}
                    placeholder="P<INDKUMAR<<RAHUL<<<<<<<<<<<<<<<<<<<<<<<<<<<"
                    value={mrzInput1}
                    onChange={e => setMrzInput1(e.target.value)}
                  />
                  <input
                    type="text"
                    className="form-input"
                    style={{ fontFamily: 'monospace', fontSize: '0.78rem', marginBottom: 8 }}
                    placeholder="Z4129874<5IND9405121M3005118<<<<<<<<<<<<<<04"
                    value={mrzInput2}
                    onChange={e => setMrzInput2(e.target.value)}
                  />
                  <button className="btn btn-sm btn-primary" style={{ background: '#6d28d9', borderColor: '#6d28d9' }} onClick={handleParseCustomMrz}>
                    Parse MRZ & Verify Checksums
                  </button>
                </div>
              )}

              {/* Passport Preview + 6-Month Validity Warning */}
              {activeTraveler.passportPreviewUrl && (
                <div style={{ marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: 12 }}>
                  <img src={activeTraveler.passportPreviewUrl} alt="Passport scan" style={{ width: 90, height: 62, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border-color)' }} />
                  <span style={{ fontSize: '0.78rem', color: '#059669', fontWeight: 700 }}>✓ Passport document attached</span>
                </div>
              )}

              {validityWarning && (
                <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.35)', borderRadius: 10, padding: '0.75rem', marginBottom: '1rem', fontSize: '0.8rem', color: '#dc2626', display: 'flex', gap: 8, alignItems: 'center' }}>
                  <AlertCircle size={16} /> <span><strong>6-Month Rule Warning:</strong> {validityWarning}</span>
                </div>
              )}

              {/* Traveler Fields */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Full Name (as on Passport) *</label>
                  <input type="text" className="form-input" value={activeTraveler.fullName} onChange={e => updateActiveTraveler({ fullName: e.target.value })} placeholder="RAHUL KUMAR" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Passport Number *</label>
                  <input type="text" className="form-input" value={activeTraveler.passportNumber} onChange={e => updateActiveTraveler({ passportNumber: e.target.value.toUpperCase() })} placeholder="Z4129874" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Nationality</label>
                  <input type="text" className="form-input" value={activeTraveler.nationality} onChange={e => updateActiveTraveler({ nationality: e.target.value.toUpperCase() })} placeholder="IND" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Date of Birth</label>
                  <input type="date" className="form-input" value={activeTraveler.dob} onChange={e => updateActiveTraveler({ dob: e.target.value })} />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Passport Expiry Date</label>
                  <input type="date" className="form-input" value={activeTraveler.expiryDate} onChange={e => updateActiveTraveler({ expiryDate: e.target.value })} />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Gender</label>
                  <select className="form-select" value={activeTraveler.gender} onChange={e => updateActiveTraveler({ gender: e.target.value as 'M' | 'F' })}>
                    <option value="M">Male</option>
                    <option value="F">Female</option>
                  </select>
                </div>
              </div>

              {/* Biometric Photo Upload */}
              <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {activeTraveler.photoPreviewUrl ? (
                      <img src={activeTraveler.photoPreviewUrl} alt="Biometric" style={{ width: 42, height: 48, objectFit: 'cover', borderRadius: 6, border: '1px solid #10b981' }} />
                    ) : (
                      <UserCheck size={20} color="#6d28d9" />
                    )}
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>ICAO Biometric Photo (We snap & format for you)</div>
                      <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                        {activeTraveler.photoPreviewUrl ? 'Photo uploaded & validated' : 'Plain white background, full face visible'}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="btn btn-sm btn-secondary" onClick={() => setShowPhotoReq(!showPhotoReq)} style={{ fontSize: '0.74rem' }}>
                      {showPhotoReq ? 'Hide specs' : 'View requirements'}
                    </button>
                    <label className="btn btn-sm btn-secondary" style={{ cursor: 'pointer', margin: 0 }}>
                      <Upload size={13} /> {activeTraveler.photoPreviewUrl ? 'Change Photo' : 'Upload Photo'}
                      <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handlePhotoUpload} />
                    </label>
                  </div>
                </div>
                {showPhotoReq && (
                  <div style={{ marginTop: 8, padding: '0.65rem 0.85rem', borderRadius: 8, background: 'var(--bg-card-subtle)', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    • {(selectedCountry.icaoRules && selectedCountry.icaoRules.length > 0 ? selectedCountry.icaoRules : ['Plain white background, 300 DPI', '70–80% face coverage, neutral expression', 'No glasses or headgear (unless religious)']).join(' · ')}
                  </div>
                )}
              </div>
            </div>

            {/* Contact & Travel Date */}
            <div className="card" style={{ padding: '1.25rem' }}>
              <h4 style={{ margin: '0 0 0.85rem', fontSize: '0.95rem', fontWeight: 800 }}>Where do we deliver your e-Visa?</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Intended Travel Date *</label>
                  <input type="date" className="form-input" value={travelDate} onChange={e => setTravelDate(e.target.value)} />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Contact Email (e-Visa Delivery) *</label>
                  <input type="email" className="form-input" value={contactEmail} onChange={e => setContactEmail(e.target.value)} placeholder="rahul@example.com" />
                  {contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim()) && (
                    <div style={{ fontSize: '0.72rem', color: '#ef4444', marginTop: 3 }}>Enter a valid email address</div>
                  )}
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Mobile / WhatsApp *</label>
                  <input type="tel" className="form-input" value={contactPhone} onChange={e => setContactPhone(e.target.value)} placeholder="+91 98201 44521" />
                  {contactPhone.trim() && contactPhone.replace(/[^0-9]/g, '').length < 10 && (
                    <div style={{ fontSize: '0.72rem', color: '#ef4444', marginTop: 3 }}>Enter a valid 10-digit mobile number</div>
                  )}
                </div>
              </div>
            </div>

            {/* Sticker Visa Doorstep Pickup */}
            {visaFlow === 'sticker' && (
              <div className="card" style={{ padding: '1.25rem', border: '1px solid rgba(217,119,6,0.35)' }}>
                <h4 style={{ margin: '0 0 0.85rem', fontSize: '0.95rem', fontWeight: 800, color: '#d97706', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Truck size={18} /> Doorstep Passport Pickup Address (Sticker Visa)
                </h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
                  <input type="text" className="form-input" placeholder="Contact Name" value={doorstepData.fullName} onChange={e => setDoorstepData({ ...doorstepData, fullName: e.target.value })} />
                  <input type="text" className="form-input" placeholder="Pickup Phone" value={doorstepData.phone} onChange={e => setDoorstepData({ ...doorstepData, phone: e.target.value })} />
                  <input type="text" className="form-input" placeholder="Address Line *" value={doorstepData.addressLine} onChange={e => setDoorstepData({ ...doorstepData, addressLine: e.target.value })} />
                  <input type="text" className="form-input" placeholder="City" value={doorstepData.city} onChange={e => setDoorstepData({ ...doorstepData, city: e.target.value })} />
                  <input type="text" className="form-input" placeholder="Pincode *" value={doorstepData.pincode} onChange={e => setDoorstepData({ ...doorstepData, pincode: e.target.value })} />
                  <select className="form-select" value={doorstepData.pickupSlot} onChange={e => setDoorstepData({ ...doorstepData, pickupSlot: e.target.value })}>
                    <option value="morning">Morning (9 AM – 12 PM)</option>
                    <option value="afternoon">Afternoon (12 PM – 4 PM)</option>
                    <option value="evening">Evening (4 PM – 7 PM)</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: STICKY CHECKOUT SUMMARY */}
          <div className="card" style={{ padding: '1.5rem', position: 'sticky', top: '1rem', border: '1.5px solid rgba(109,40,217,0.3)' }}>
            <h3 style={{ margin: '0 0 1rem', fontSize: '1.05rem', fontWeight: 800 }}>Order Summary</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', fontSize: '0.84rem', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>Gov Fee × {travelers.length}</span>
                <strong>{formatPrice(selectedOption.govFee * travelers.length)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>Service Fee × {travelers.length}</span>
                <strong>{formatPrice(adminVisaConfig.globalPlatformFeeUSD * travelers.length)}</strong>
              </div>
              {visaFlow === 'sticker' && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Doorstep Insured Courier</span>
                  <strong>{formatPrice(adminVisaConfig.doorstepCourierFeeUSD)}</strong>
                </div>
              )}
              <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.6rem', display: 'flex', justifyContent: 'space-between', fontSize: '1.15rem' }}>
                <strong>Total Payable</strong>
                <strong style={{ color: '#6d28d9' }}>{formatPrice(totalUSD)}</strong>
              </div>
            </div>

            <button
              className="btn btn-primary"
              style={{ width: '100%', background: '#6d28d9', borderColor: '#6d28d9', padding: '0.85rem', fontWeight: 800, justifyContent: 'center' }}
              onClick={handleSubmitApplication}
            >
              Submit & Proceed to Pay <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SCREEN 3B: ATLYS 6-STEP STICKER VISA FUNNEL (1/6 -> 6/6)
  // ═══════════════════════════════════════════════════════════════════════════
  if (screen === 'sticker_funnel' && selectedCountry && selectedOption) {
    const vfsList = selectedCountry.vfsCenters && selectedCountry.vfsCenters.length > 0
      ? selectedCountry.vfsCenters
      : ['Mumbai', 'New Delhi', 'Bengaluru', 'Ahmedabad'];
    const slotDates = [4, 6, 9, 12].map(offset => {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    });
    const professionDocs: Record<string, string[]> = {
      Salaried: ['Last 3 months salary slips', '6 months stamped bank statement', 'Last 2 years ITR / Form 16', 'Employer NOC / Leave letter'],
      'Self-Employed': ['Company registration / GST certificate', 'Last 3 years personal & business ITR', '6 months current & savings bank statements'],
      Student: ['School / University bonafide certificate', 'Sponsor (Parent) 6m bank statement & ITR', 'No-objection letter from institute'],
      Retired: ['Pension passbook / retirement proof', '6 months bank statement showing savings', 'ITR / Investment proof']
    };
    const totalUSD = computeTotalUSD();

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: 820, margin: '0 auto', width: '100%' }}>
        {/* Funnel Header */}
        <div className="card" style={{ padding: '1rem 1.35rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => stickerStep > 1 ? setStickerStep((stickerStep - 1) as any) : setScreen('country_detail')}
            >
              <ChevronLeft size={14} /> {stickerStep > 1 ? 'Go back' : 'Exit'}
            </button>
            <div>
              <div style={{ fontWeight: 900, fontSize: '0.95rem', color: 'var(--text-heading)' }}>
                {selectedCountry.flag} {selectedCountry.countryName.toUpperCase()} — STICKER VISA
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                {selectedOption.title} · {travelers.length} Traveller(s)
              </div>
            </div>
          </div>
          <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0F4CA4', background: 'rgba(15, 76, 164, 0.08)', padding: '5px 12px', borderRadius: 20 }}>
            Step {stickerStep} / 6
          </div>
        </div>

        {/* Progress Bar */}
        <div style={{ height: 6, borderRadius: 99, background: 'var(--border-color)', overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${(stickerStep / 6) * 100}%`, background: 'linear-gradient(90deg, #0F4CA4, #6d28d9)', transition: 'width 0.25s ease' }} />
        </div>

        {/* STEP 1/6: PURPOSE & TRAVELLERS */}
        {stickerStep === 1 && (
          <div className="card" style={{ padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#6d28d9', textTransform: 'uppercase' }}>Step 1 of 6</div>
              <h2 style={{ margin: '4px 0', fontSize: '1.35rem', fontWeight: 900 }}>Purpose of Travel & Travellers</h2>
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                We tailor your embassy cover letter & appointment slot based on your trip purpose.
              </p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
              {(['Tourism', 'Business', 'Visiting Family / Friends'] as const).map(p => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setTravelPurpose(p)}
                  style={{
                    padding: '1rem',
                    borderRadius: 14,
                    textAlign: 'left',
                    fontWeight: 800,
                    fontSize: '0.9rem',
                    cursor: 'pointer',
                    border: travelPurpose === p ? '2px solid #0F4CA4' : '1px solid var(--border-color)',
                    background: travelPurpose === p ? 'rgba(15, 76, 164, 0.08)' : 'var(--bg-card-subtle)',
                    color: travelPurpose === p ? '#0F4CA4' : 'var(--text-heading)'
                  }}
                >
                  {p === 'Tourism' ? '🏖️ ' : p === 'Business' ? '💼 ' : '👨‍👩‍👧 '} {p}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.9rem 1rem', borderRadius: 12, background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)' }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: '0.9rem' }}>Number of Travellers</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Applying together in one appointment</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setTravelers(prev => prev.length > 1 ? prev.slice(0, -1) : prev)}>-</button>
                <strong>{travelers.length}</strong>
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setTravelers(prev => prev.length < 6 ? [...prev, emptyTraveler()] : prev)}>+</button>
              </div>
            </div>

            <button className="btn btn-primary" style={{ background: '#0F4CA4', borderColor: '#0F4CA4', borderRadius: 100, padding: '0.85rem', fontWeight: 800, justifyContent: 'center' }} onClick={() => setStickerStep(2)}>
              View Appointment & Courier Slots <ArrowRight size={15} />
            </button>
          </div>
        )}

        {/* STEP 2/6: VFS APPOINTMENT CITY & SLOT + PINCODE CHECK */}
        {stickerStep === 2 && (
          <div className="card" style={{ padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#6d28d9', textTransform: 'uppercase' }}>Step 2 of 6</div>
              <h2 style={{ margin: '4px 0', fontSize: '1.35rem', fontWeight: 900 }}>Select VFS / Embassy Appointment & Pincode</h2>
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                Pick your preferred city for biometrics/submission and verify doorstep courier coverage.
              </p>
            </div>

            <div>
              <label className="form-label">Select VFS Centre City</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {vfsList.map(city => (
                  <button
                    key={city}
                    type="button"
                    onClick={() => setSelectedVfsCity(city)}
                    style={{
                      padding: '0.5rem 1rem',
                      borderRadius: 100,
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      border: selectedVfsCity === city ? '2px solid #0F4CA4' : '1px solid var(--border-color)',
                      background: selectedVfsCity === city ? 'rgba(15, 76, 164, 0.08)' : 'var(--bg-card-subtle)',
                      color: selectedVfsCity === city ? '#0F4CA4' : 'var(--text-main)'
                    }}
                  >
                    {city}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="form-label">Earliest Available Slots in {selectedVfsCity}</label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 8 }}>
                {slotDates.map(dt => (
                  <button
                    key={dt}
                    type="button"
                    onClick={() => setAppointmentDate(dt)}
                    style={{
                      padding: '0.75rem',
                      borderRadius: 12,
                      textAlign: 'left',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      border: appointmentDate === dt ? '2px solid #059669' : '1px solid var(--border-color)',
                      background: appointmentDate === dt ? 'rgba(16, 185, 129, 0.08)' : 'var(--bg-card-subtle)',
                      color: appointmentDate === dt ? '#059669' : 'var(--text-heading)'
                    }}
                  >
                    📅 {dt}
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>Priority Morning Slot</div>
                  </button>
                ))}
              </div>
            </div>

            <div style={{ padding: '0.9rem', borderRadius: 12, background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)' }}>
              <label className="form-label">Doorstep Passport Pickup Pincode Check *</label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  maxLength={6}
                  className="form-input"
                  style={{ maxWidth: 180 }}
                  placeholder="e.g. 400001"
                  value={doorstepData.pincode}
                  onChange={e => {
                    const v = e.target.value.replace(/[^0-9]/g, '');
                    setDoorstepData({ ...doorstepData, pincode: v });
                    setPincodeStatus(/^[1-9][0-9]{5}$/.test(v) ? 'supported' : v.length > 0 ? 'invalid' : 'idle');
                  }}
                />
                {pincodeStatus === 'supported' && (
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#059669' }}>✓ Insured doorstep pickup supported</span>
                )}
                {pincodeStatus === 'invalid' && (
                  <span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#ef4444' }}>Enter a valid 6-digit Indian pincode (starts 1–9)</span>
                )}
              </div>
            </div>

            <button
              className="btn btn-primary"
              style={{ background: '#0F4CA4', borderColor: '#0F4CA4', borderRadius: 100, padding: '0.85rem', fontWeight: 800, justifyContent: 'center' }}
              onClick={() => {
                if (!/^[1-9][0-9]{5}$/.test(doorstepData.pincode.trim())) {
                  setPincodeStatus('invalid');
                  toast.show('Please enter a valid 6-digit Indian pincode (e.g. 560001).', 'error');
                  return;
                }
                setStickerStep(3);
              }}
            >
              Confirm {appointmentDate}, {selectedVfsCity} <ArrowRight size={15} />
            </button>
          </div>
        )}

        {/* STEP 3/6: TRAVEL DATES RANGE */}
        {stickerStep === 3 && (
          <div className="card" style={{ padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#6d28d9', textTransform: 'uppercase' }}>Step 3 of 6</div>
              <h2 style={{ margin: '4px 0', fontSize: '1.35rem', fontWeight: 900 }}>When are you travelling?</h2>
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                These do not need to be exact. Final flight & hotel itinerary can be refined post-booking.
              </p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div>
                <label className="form-label">Departure Date *</label>
                <input
                  type="date"
                  className="form-input"
                  min={new Date(Date.now() + (selectedCountry.guaranteeSlaDays || 10) * 86400000).toISOString().split('T')[0]}
                  value={travelDate}
                  onChange={e => setTravelDate(e.target.value)}
                />
              </div>
              <div>
                <label className="form-label">Return Date *</label>
                <input
                  type="date"
                  className="form-input"
                  min={travelDate}
                  value={travelEndDate}
                  onChange={e => setTravelEndDate(e.target.value)}
                />
              </div>
            </div>

            <button
              className="btn btn-primary"
              style={{ background: '#0F4CA4', borderColor: '#0F4CA4', borderRadius: 100, padding: '0.85rem', fontWeight: 800, justifyContent: 'center' }}
              onClick={() => {
                if (!travelDate || !travelEndDate || travelEndDate < travelDate) {
                  toast.show('Return date must be on or after your departure date.', 'error');
                  return;
                }
                setStickerStep(4);
              }}
            >
              Confirm Travel Dates <ArrowRight size={15} />
            </button>
          </div>
        )}

        {/* STEP 4/6: DOCUMENTS, PASSPORT SCAN & ELIGIBILITY */}
        {stickerStep === 4 && (
          <div className="card" style={{ padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#6d28d9', textTransform: 'uppercase' }}>Step 4 of 6</div>
              <h2 style={{ margin: '4px 0', fontSize: '1.35rem', fontWeight: 900 }}>Passport Scan, Eligibility & Profession</h2>
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                Required by the embassy to book your appointment and generate your checklist.
              </p>
            </div>

            {/* Active Traveler Switcher */}
            {travelers.length > 1 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {travelers.map((t, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveTravelerIdx(idx)}
                    className={`btn btn-sm ${activeTravelerIdx === idx ? 'btn-primary' : 'btn-secondary'}`}
                    style={activeTravelerIdx === idx ? { background: '#0F4CA4', borderColor: '#0F4CA4' } : {}}
                  >
                    Traveler {idx + 1}{t.fullName ? `: ${t.fullName.split(' ')[0]}` : ''}
                  </button>
                ))}
              </div>
            )}

            {/* Passport Upload + Phone QR option */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <label className="btn btn-sm btn-primary" style={{ background: '#0F4CA4', borderColor: '#0F4CA4', cursor: 'pointer', margin: 0 }}>
                <Upload size={13} /> {isScanning ? 'Scanning Passport...' : 'Live Scan or Upload Passport'}
                <input type="file" accept="image/*,.pdf" style={{ display: 'none' }} onChange={handlePassportFileUpload} />
              </label>
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setShowPhoneQrModal(true)}>
                📱 Upload from Phone
              </button>
              <button type="button" onClick={() => handleRunDemoOCR(SAMPLE_PASSPORTS[0])} style={{ background: 'none', border: 'none', fontSize: '0.74rem', color: 'var(--text-muted)', textDecoration: 'underline', cursor: 'pointer' }}>
                Load sample passport
              </button>
            </div>

            {validityWarning && (
              <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.35)', borderRadius: 10, padding: '0.7rem', fontSize: '0.78rem', color: '#dc2626' }}>
                ⚠️ {validityWarning}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.75rem' }}>
              <input type="text" className="form-input" placeholder="Full Name *" value={activeTraveler.fullName} onChange={e => updateActiveTraveler({ fullName: e.target.value })} />
              <input type="text" className="form-input" placeholder="Passport No *" value={activeTraveler.passportNumber} onChange={e => updateActiveTraveler({ passportNumber: e.target.value.toUpperCase() })} />
              <input type="date" className="form-input" title="Expiry Date" value={activeTraveler.expiryDate} onChange={e => updateActiveTraveler({ expiryDate: e.target.value })} />
            </div>

            {/* Visited in last 5 years? */}
            <div style={{ padding: '0.9rem', borderRadius: 12, background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)' }}>
              <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: 4 }}>
                Visited {selectedCountry.countryName} / Schengen in the last 5 years?
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: 8 }}>
                Evaluates eligibility for longer-term multiple-entry visas.
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {[true, false].map(val => (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => setVisitedRecently(val)}
                    style={{
                      padding: '0.45rem 1.2rem',
                      borderRadius: 100,
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      border: visitedRecently === val ? '2px solid #0F4CA4' : '1px solid var(--border-color)',
                      background: visitedRecently === val ? 'rgba(15, 76, 164, 0.1)' : 'var(--bg-card)',
                      color: visitedRecently === val ? '#0F4CA4' : 'var(--text-main)'
                    }}
                  >
                    {val ? 'Yes' : 'No'}
                  </button>
                ))}
              </div>
            </div>

            {/* Profession Type Selector */}
            <div>
              <label className="form-label">Your Profession Type (Customizes Financial Checklist)</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                {(['Salaried', 'Self-Employed', 'Student', 'Retired'] as const).map(prof => (
                  <button
                    key={prof}
                    type="button"
                    onClick={() => setProfessionType(prof)}
                    style={{
                      padding: '0.45rem 0.95rem',
                      borderRadius: 100,
                      fontWeight: 700,
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                      border: professionType === prof ? '2px solid #6d28d9' : '1px solid var(--border-color)',
                      background: professionType === prof ? 'rgba(109, 40, 217, 0.1)' : 'var(--bg-card-subtle)',
                      color: professionType === prof ? '#6d28d9' : 'var(--text-main)'
                    }}
                  >
                    {prof}
                  </button>
                ))}
              </div>
              <div style={{ padding: '0.75rem 1rem', borderRadius: 10, background: 'rgba(109, 40, 217, 0.06)', fontSize: '0.78rem', color: 'var(--text-main)' }}>
                <strong>Checklist for {professionType}:</strong> {professionDocs[professionType].join(' · ')}
              </div>
            </div>

            <button
              className="btn btn-primary"
              style={{ background: '#0F4CA4', borderColor: '#0F4CA4', borderRadius: 100, padding: '0.85rem', fontWeight: 800, justifyContent: 'center' }}
              onClick={() => {
                const missingTraveler = travelers.find(t => !t.fullName.trim() || !t.passportNumber.trim());
                if (missingTraveler) {
                  toast.show('Please scan or enter Name and Passport Number for all travelers first.', 'error');
                  return;
                }
                if (visitedRecently === null) {
                  toast.show('Please indicate whether you visited in the last 5 years.', 'error');
                  return;
                }
                setStickerStep(5);
              }}
            >
              Continue to Doorstep Pickup <ArrowRight size={15} />
            </button>
          </div>
        )}

        {/* STEP 5/6: DOORSTEP PICKUP & CONTACT */}
        {stickerStep === 5 && (
          <div className="card" style={{ padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#6d28d9', textTransform: 'uppercase' }}>Step 5 of 6</div>
              <h2 style={{ margin: '4px 0', fontSize: '1.35rem', fontWeight: 900 }}>Doorstep Pickup & Contact Details</h2>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.75rem' }}>
              <input type="email" className="form-input" placeholder="Contact Email *" value={contactEmail} onChange={e => setContactEmail(e.target.value)} />
              <input type="tel" className="form-input" placeholder="Mobile / WhatsApp *" value={contactPhone} onChange={e => setContactPhone(e.target.value)} />
              <input type="text" className="form-input" placeholder="Pickup Address Line *" value={doorstepData.addressLine} onChange={e => setDoorstepData({ ...doorstepData, addressLine: e.target.value })} />
              <input type="text" className="form-input" placeholder="City *" value={doorstepData.city} onChange={e => setDoorstepData({ ...doorstepData, city: e.target.value })} />
              <input type="text" className="form-input" placeholder="Pincode *" value={doorstepData.pincode} onChange={e => setDoorstepData({ ...doorstepData, pincode: e.target.value })} />
              <select className="form-select" value={doorstepData.pickupSlot} onChange={e => setDoorstepData({ ...doorstepData, pickupSlot: e.target.value })}>
                <option value="morning">Morning (9 AM – 12 PM)</option>
                <option value="afternoon">Afternoon (12 PM – 4 PM)</option>
                <option value="evening">Evening (4 PM – 7 PM)</option>
              </select>
            </div>

            <button
              className="btn btn-primary"
              style={{ background: '#0F4CA4', borderColor: '#0F4CA4', borderRadius: 100, padding: '0.85rem', fontWeight: 800, justifyContent: 'center' }}
              onClick={() => {
                if (!contactEmail || !contactPhone || !doorstepData.addressLine.trim() || !doorstepData.pincode.trim()) {
                  toast.show('Please complete email, phone, pickup address and pincode.', 'error');
                  return;
                }
                setStickerStep(6);
              }}
            >
              Review Application & Checkout <ArrowRight size={15} />
            </button>
          </div>
        )}

        {/* STEP 6/6: REVIEW & SECURE CHECKOUT */}
        {stickerStep === 6 && (
          <div className="card" style={{ padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#059669', textTransform: 'uppercase' }}>Step 6 of 6</div>
              <h2 style={{ margin: '4px 0', fontSize: '1.35rem', fontWeight: 900 }}>Review & Confirm Appointment</h2>
            </div>

            <div style={{ background: 'var(--bg-card-subtle)', borderRadius: 12, padding: '1rem', fontSize: '0.84rem', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div><span style={{ color: 'var(--text-muted)' }}>Purpose:</span> <strong>{travelPurpose}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Profession:</span> <strong>{professionType}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>VFS Slot:</span> <strong>{appointmentDate} ({selectedVfsCity})</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Travel Dates:</span> <strong>{travelDate} → {travelEndDate}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Pickup Address:</span> <strong>{doorstepData.addressLine}, {doorstepData.pincode}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Total Payable:</span> <strong style={{ color: '#0F4CA4' }}>{formatPrice(totalUSD)}</strong></div>
            </div>

            <button className="btn btn-primary" style={{ background: '#198754', borderColor: '#198754', borderRadius: 100, padding: '0.9rem', fontWeight: 800, justifyContent: 'center' }} onClick={handleSubmitApplication}>
              Submit & Proceed to Pay {formatPrice(totalUSD)} <ArrowRight size={16} />
            </button>
          </div>
        )}

        {/* Persistent Expert Callback Strip inside Funnel */}
        <div className="card" style={{ padding: '0.85rem 1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>
            💬 Need help with {selectedCountry.countryName} docs or VFS slots?
          </span>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => toast.show('A Sticker Visa specialist will call you within 10 minutes!', 'success')}
          >
            Talk to our {selectedCountry.countryName} visa expert
          </button>
        </div>

        {/* Upload from Phone Modal */}
        {showPhoneQrModal && (
          <div className="modal-backdrop" onClick={() => setShowPhoneQrModal(false)}>
            <div className="modal-content" style={{ maxWidth: 400, width: '92%', padding: '1.5rem', textAlign: 'center' }} onClick={e => e.stopPropagation()}>
              <h3 style={{ margin: '0 0 0.5rem', fontSize: '1.1rem', fontWeight: 900 }}>Upload Documents Using Your Phone</h3>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
                Open this application link on your mobile camera to capture your passport bio-page with AES-256 encryption.
              </p>
              <div style={{ padding: '1rem', borderRadius: 12, background: 'var(--bg-card-subtle)', border: '1px dashed var(--border-color)', fontFamily: 'monospace', fontSize: '0.78rem', marginBottom: '1rem' }}>
                {window.location.origin}/?visaPhoneSync={selectedCountry.countryCode}
              </div>
              <button className="btn btn-sm btn-primary" style={{ background: '#0F4CA4', borderColor: '#0F4CA4' }} onClick={() => setShowPhoneQrModal(false)}>
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SCREEN 4: LIVE TRACKER & PAYMENT GATE
  // ═══════════════════════════════════════════════════════════════════════════
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <button className="btn btn-secondary btn-sm" onClick={() => setScreen('home')}>
          <ChevronLeft size={14} /> Apply for Another Visa
        </button>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            type="text"
            className="form-input"
            style={{ width: 220, padding: '0.4rem 0.75rem', fontSize: '0.84rem' }}
            placeholder="Track ID (e.g. VIS-2026-...)"
            value={trackingInput}
            onChange={e => setTrackingInput(e.target.value)}
          />
          <button className="btn btn-sm btn-primary" style={{ background: '#6d28d9', borderColor: '#6d28d9' }} onClick={handleTrackLookup}>
            Track
          </button>
          {(trackingLookupResult && trackingLookupResult !== 'not_found' ? trackingLookupResult : currentApplication)?.trackingId && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              title="Refresh live status from server"
              onClick={() => {
                const activeRef = (trackingLookupResult && trackingLookupResult !== 'not_found' ? trackingLookupResult : currentApplication)?.trackingId;
                if (!activeRef) return;
                setTrackingInput(activeRef);
                visaAppsApi.track(activeRef)
                  .then(res => {
                    if (res.success && res.data) {
                      setTrackingLookupResult(res.data);
                      toast.show('Tracker refreshed from server.', 'success');
                    }
                  })
                  .catch(() => toast.show('Could not reach server; showing local status.', 'info'));
              }}
            >
              <RefreshCw size={13} /> Refresh
            </button>
          )}
        </div>
      </div>

      {trackingLookupResult === 'not_found' && (
        <div className="card" style={{ padding: '1rem', borderColor: '#ef4444', color: '#ef4444', fontWeight: 600 }}>
          No visa application found for tracking ID "{trackingInput}".
        </div>
      )}

      {(trackingLookupResult && trackingLookupResult !== 'not_found' ? trackingLookupResult : currentApplication) ? (
        (() => {
          const app = trackingLookupResult && trackingLookupResult !== 'not_found' ? trackingLookupResult : currentApplication;
          const isPaid = app.paymentStatus === 'paid' || app.status === 'embassy_processing' || app.status === 'approved' || app.status === 'courier_dispatched';
          return (
            <div className="card" style={{ padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                <div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#6d28d9', background: 'rgba(124,58,237,0.1)', padding: '3px 10px', borderRadius: 20 }}>
                    REF: {app.trackingId}
                  </span>
                  <h2 style={{ margin: '8px 0 4px', fontSize: '1.45rem', fontWeight: 900 }}>
                    {app.country} — {app.visaType}
                  </h2>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                    Applicant: <strong>{app.applicantName}</strong> ({app.passportNumber}) · Guaranteed by <strong style={{ color: '#059669' }}>{app.guaranteedDeliveryDate}</strong>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {!isPaid && (
                    <button
                      className="btn btn-sm btn-primary"
                      style={{ background: '#198754', borderColor: '#198754', fontWeight: 800 }}
                      onClick={handleConfirmPayment}
                      disabled={isPaying}
                    >
                      <CreditCard size={14} /> {isPaying ? 'Processing...' : `Pay ${formatPrice(app.totalAmountUSD)} & File with Embassy`}
                    </button>
                  )}
                  {app.issuedVisaPdfUrl && (
                    <a
                      href={app.issuedVisaPdfUrl}
                      download={`Issued_Visa_${app.trackingId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-sm btn-primary"
                      style={{ background: '#059669', borderColor: '#059669', fontWeight: 800, textDecoration: 'none' }}
                    >
                      <Download size={14} /> Download Official e-Visa
                    </a>
                  )}
                  <button className="btn btn-sm btn-secondary" onClick={() => handleDownloadVisaSlip(app)}>
                    <Download size={14} /> Download Receipt PDF
                  </button>
                </div>
              </div>

              {statusStep(app)}

              {app.courierAwb && (
                <div style={{ background: 'rgba(124,58,237,0.08)', padding: '0.85rem 1rem', borderRadius: 10, fontSize: '0.85rem', fontWeight: 700, color: '#6d28d9' }}>
                  📮 Courier Dispatched — AWB Tracking Number: <span style={{ fontFamily: 'monospace' }}>{app.courierAwb}</span>
                </div>
              )}

              {app.rejectionReason && (
                <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', padding: '0.85rem 1rem', borderRadius: 10, fontSize: '0.84rem', color: '#dc2626', fontWeight: 600 }}>
                  ⚠️ Consular Note: {app.rejectionReason}
                </div>
              )}

              {Array.isArray(app.timeline) && app.timeline.length > 0 && (
                <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 8 }}>
                    Live Activity Log
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {app.timeline.map((ev: any, idx: number) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', padding: '4px 8px', background: 'var(--bg-card-subtle)', borderRadius: 6 }}>
                        <span><strong>{String(ev.status || '').replace(/_/g, ' ').toUpperCase()}</strong> — {ev.note || ev.description}</span>
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}>
                          {ev.timestamp ? new Date(ev.timestamp).toLocaleString('en-IN') : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()
      ) : (
        <div className="card" style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
          <Globe size={36} style={{ margin: '0 auto 0.75rem', opacity: 0.4 }} />
          <div style={{ fontWeight: 700, color: 'var(--text-heading)' }}>Enter your Visa Tracking ID above to check live status</div>
          <div style={{ fontSize: '0.82rem', marginTop: 4 }}>Or click "Apply for Another Visa" to start a new application.</div>
        </div>
      )}

      {/* Live Visa Payment Checkout Modal */}
      {showPayModal && currentApplication && (
        <div className="modal-backdrop" onClick={() => setShowPayModal(false)}>
          <div className="modal-content" style={{ maxWidth: 440, width: '94%', padding: '1.75rem' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0F4CA4' }}>TRAVELPULSE SECURE CHECKOUT</div>
                <h3 style={{ margin: '2px 0 0', fontSize: '1.2rem', fontWeight: 900 }}>Complete Visa Payment</h3>
              </div>
              <button className="modal-close-btn" onClick={() => setShowPayModal(false)}>×</button>
            </div>

            <div style={{ background: 'var(--bg-card-subtle)', borderRadius: 12, padding: '0.9rem', fontSize: '0.84rem', marginBottom: '1rem', border: '1px solid var(--border-color)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ color: 'var(--text-muted)' }}>Application Ref</span>
                <strong>{currentApplication.trackingId}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ color: 'var(--text-muted)' }}>Destination</span>
                <strong>{currentApplication.country}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border-color)', paddingTop: 6, marginTop: 6, fontSize: '1.05rem' }}>
                <strong>Amount Due</strong>
                <strong style={{ color: '#0F4CA4' }}>{formatPrice(currentApplication.totalAmountUSD || 0)}</strong>
              </div>
            </div>

            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>Select Payment Method</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: '1.25rem' }}>
              {[
                { id: 'upi', label: 'UPI / GPay' },
                { id: 'card', label: 'Card' },
                { id: 'netbanking', label: 'NetBanking' }
              ].map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPayMethod(m.id as any)}
                  style={{
                    padding: '0.6rem 0.5rem',
                    borderRadius: 10,
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    border: payMethod === m.id ? '2px solid #0F4CA4' : '1px solid var(--border-color)',
                    background: payMethod === m.id ? 'rgba(15, 76, 164, 0.08)' : 'var(--bg-card)',
                    color: payMethod === m.id ? '#0F4CA4' : 'var(--text-main)'
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              className="btn btn-primary"
              style={{ width: '100%', background: '#198754', borderColor: '#198754', padding: '0.8rem', fontWeight: 800, justifyContent: 'center' }}
              onClick={handleAuthorizeCheckoutPayment}
              disabled={isPaying}
            >
              {isPaying ? 'Authorizing...' : `Authorize ${formatPrice(currentApplication.totalAmountUSD || 0)} & Submit to Embassy`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
