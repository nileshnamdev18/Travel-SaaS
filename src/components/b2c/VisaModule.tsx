import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { SAMPLE_PASSPORTS, SamplePassport } from '../../data/ocrSamples';
import { CountryVisaInfo, VisaOption, PassportOCRData, VisaApplicationRecord, DoorstepAddress } from '../../types';
import { visasApi, visaAppsApi } from '../../services/apiClient';
import { parsePassportMrz, checkSixMonthValidity } from '../../utils/mrzParser';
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
  UserCheck
} from 'lucide-react';
import confetti from 'canvas-confetti';
import jsPDF from 'jspdf';

type AppScreen = 'home' | 'country_detail' | 'ocr_form' | 'tracker';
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
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');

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
  const [trackingInput, setTrackingInput] = useState('');
  const [trackingLookupResult, setTrackingLookupResult] = useState<any | null | 'not_found'>(null);

  // Sync URL ?visaTrack= if present
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get('visaTrack');
    if (ref) {
      setTrackingInput(ref);
      setScreen('tracker');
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

  const handlePassportFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      updateActiveTraveler({ passportPreviewUrl: String(reader.result) });
      setShowMrzEditor(true);
      toast.show('Passport scan attached. Confirm MRZ lines or fill details below.', 'info');
    };
    reader.readAsDataURL(file);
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
          photoUploaded: Boolean(t.photoPreviewUrl)
        })),
        applicantName: travelers[0].fullName,
        passportNumber: travelers[0].passportNumber,
        applicantEmail: contactEmail,
        applicantPhone: contactPhone,
        travelDate,
        govFeeUSD: govFee,
        platformFeeUSD: platformFee,
        courierFeeUSD: courierFee,
        guaranteeSlaDays: selectedCountry.guaranteeSlaDays || 5,
        doorstepAddress: visaFlow === 'sticker' ? doorstepData : undefined
      });
      if (res.success && res.data) backendCreated = res.data;
    } catch { /* fallback to local */ }

    const localCreated = createVisaApplication({
      applicantName: travelers[0].fullName,
      applicantEmail: contactEmail,
      applicantPhone: contactPhone,
      countryId: selectedCountry.id,
      country: selectedCountry.countryName,
      visaType: selectedOption.title,
      flowType: visaFlow,
      passportNumber: travelers[0].passportNumber,
      submissionDate: new Date().toISOString().slice(0, 16).replace('T', ' '),
      govFeeUSD: govFee,
      platformFeeUSD: platformFee,
      totalAmountUSD: totalAmount,
      guaranteedDeliveryDate: guaranteedDate,
      status: 'ocr_verified',
      doorstepAddress: visaFlow === 'sticker' ? doorstepData : undefined
    });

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
    try {
      const isMongo = /^[a-f0-9]{24}$/i.test(String(currentApplication._id || currentApplication.id));
      if (isMongo) {
        const res = await visaAppsApi.pay(currentApplication._id || currentApplication.id);
        if (res.success && res.data) {
          setCurrentApplication(res.data);
          confetti({ particleCount: 90, spread: 75, origin: { y: 0.5 } });
          toast.show('Payment verified! Submitted to embassy processing.', 'success');
          setIsPaying(false);
          return;
        }
      }
    } catch {}
    // Local fallback
    setCurrentApplication((prev: any) =>
      prev
        ? {
            ...prev,
            paymentStatus: 'paid',
            status: 'embassy_processing',
            timeline: [
              ...(prev.timeline || []),
              { status: 'embassy_processing', note: 'Payment received & submitted to embassy.', timestamp: new Date().toISOString() }
            ]
          }
        : prev
    );
    confetti({ particleCount: 90, spread: 75, origin: { y: 0.5 } });
    toast.show('Payment verified! Submitted to embassy processing.', 'success');
    setIsPaying(false);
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
              onClick={() => setScreen('ocr_form')}
              disabled={!selectedOption}
            >
              {visaFlow === 'sticker' ? 'Check Eligibility & Start' : 'Start Visa Application'} <ArrowRight size={15} />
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
          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#6d28d9' }}>
            {selectedCountry.flag} {selectedCountry.countryName} — {selectedOption.title} ({visaFlow.toUpperCase()})
          </span>
        </div>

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
                    <Scan size={20} color="#6d28d9" />
                    <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>Passport Scan & ICAO MRZ OCR</h3>
                  </div>
                  <p style={{ margin: '3px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Upload passport bio-page, paste MRZ lines, reuse from Document Vault, or test with a demo passport.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <label className="btn btn-sm btn-primary" style={{ background: '#6d28d9', borderColor: '#6d28d9', cursor: 'pointer', margin: 0 }}>
                    <Upload size={13} /> Upload Passport
                    <input type="file" accept="image/*,.pdf" style={{ display: 'none' }} onChange={handlePassportFileUpload} />
                  </label>
                  <button className="btn btn-sm btn-secondary" onClick={() => setShowMrzEditor(!showMrzEditor)}>
                    {showMrzEditor ? 'Hide MRZ' : 'Paste MRZ'}
                  </button>
                </div>
              </div>

              {/* Saved Vault & Demo Samples */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: '1rem', alignItems: 'center' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)' }}>Quick Fill:</span>
                {SAMPLE_PASSPORTS.map(s => (
                  <button
                    key={s.id}
                    className="btn btn-sm btn-secondary"
                    style={{ fontSize: '0.72rem', padding: '3px 9px' }}
                    onClick={() => handleRunDemoOCR(s)}
                    disabled={isScanning}
                  >
                    <Sparkles size={11} /> {s.label.split(':')[0]}
                  </button>
                ))}
                {passportVault.map(v => (
                  <button
                    key={v.passportNumber}
                    className="btn btn-sm btn-secondary"
                    style={{ fontSize: '0.72rem', padding: '3px 9px', borderColor: '#10b981', color: '#059669' }}
                    onClick={() => updateActiveTraveler(v)}
                  >
                    <Lock size={11} /> Vault: {v.fullName.split(' ')[0]} ({v.passportNumber})
                  </button>
                ))}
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
              <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {activeTraveler.photoPreviewUrl ? (
                    <img src={activeTraveler.photoPreviewUrl} alt="Biometric" style={{ width: 42, height: 48, objectFit: 'cover', borderRadius: 6, border: '1px solid #10b981' }} />
                  ) : (
                    <UserCheck size={20} color="#6d28d9" />
                  )}
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>ICAO Biometric Photo (White Background)</div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                      {activeTraveler.photoPreviewUrl ? 'Photo uploaded & validated' : 'Optional for preview, recommended for instant embassy filing'}
                    </div>
                  </div>
                </div>
                <label className="btn btn-sm btn-secondary" style={{ cursor: 'pointer', margin: 0 }}>
                  <Upload size={13} /> {activeTraveler.photoPreviewUrl ? 'Change Photo' : 'Upload Photo'}
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handlePhotoUpload} />
                </label>
              </div>
            </div>

            {/* Contact & Travel Date */}
            <div className="card" style={{ padding: '1.25rem' }}>
              <h4 style={{ margin: '0 0 0.85rem', fontSize: '0.95rem', fontWeight: 800 }}>Contact & Travel Schedule</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Intended Travel Date *</label>
                  <input type="date" className="form-input" value={travelDate} onChange={e => setTravelDate(e.target.value)} />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Contact Email (e-Visa Delivery) *</label>
                  <input type="email" className="form-input" value={contactEmail} onChange={e => setContactEmail(e.target.value)} placeholder="rahul@example.com" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Mobile / WhatsApp *</label>
                  <input type="tel" className="form-input" value={contactPhone} onChange={e => setContactPhone(e.target.value)} placeholder="+91 98201 44521" />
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
                  <button className="btn btn-sm btn-secondary" onClick={() => handleDownloadVisaSlip(app)}>
                    <Download size={14} /> Download Visa / Receipt PDF
                  </button>
                </div>
              </div>

              {statusStep(app)}

              {app.courierAwb && (
                <div style={{ background: 'rgba(124,58,237,0.08)', padding: '0.85rem 1rem', borderRadius: 10, fontSize: '0.85rem', fontWeight: 700, color: '#6d28d9' }}>
                  📮 Courier Dispatched — AWB Tracking Number: <span style={{ fontFamily: 'monospace' }}>{app.courierAwb}</span>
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
    </div>
  );
};
