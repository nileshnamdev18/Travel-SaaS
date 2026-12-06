import mongoose, { Schema, Document } from 'mongoose';

export type VisaAppStatus =
  | 'draft'
  | 'docs_uploaded'
  | 'ocr_verified'
  | 'embassy_processing'
  | 'courier_dispatched'
  | 'approved'
  | 'rejected';

export interface IVisaApplicant {
  fullName: string;
  passportNumber: string;
  nationality: string;
  dob: string;
  expiryDate: string;
  gender: 'M' | 'F' | 'X';
  mrzLine1?: string;
  mrzLine2?: string;
  photoUploaded?: boolean;
  passportScanUrl?: string;
  photoUrl?: string;
}

export interface IVisaApplication extends Document {
  trackingId: string;
  destinationId?: mongoose.Types.ObjectId | string;
  country: string;
  visaType: string;
  flowType: 'evisa' | 'sticker';
  applicants: IVisaApplicant[];
  applicantName: string;
  passportNumber: string;
  applicantEmail: string;
  applicantPhone: string;
  travelDate: string;
  travelEndDate?: string;
  travelPurpose?: string;
  appointmentCity?: string;
  appointmentDate?: string;
  visitedRecently?: boolean;
  professionType?: string;
  govFeeUSD: number;
  platformFeeUSD: number;
  courierFeeUSD: number;
  totalAmountUSD: number;
  paymentStatus: 'pending' | 'paid';
  razorpayOrderId?: string;
  status: VisaAppStatus;
  guaranteedDeliveryDate: string;
  courierAwb?: string;
  issuedVisaPdfUrl?: string;
  rejectionReason?: string;
  doorstepAddress?: {
    fullName: string;
    phone: string;
    addressLine: string;
    city: string;
    pincode: string;
    pickupSlot: string;
  };
  timeline: Array<{
    status: string;
    note: string;
    timestamp: Date;
  }>;
  adminNotes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const VisaApplicationSchema = new Schema<IVisaApplication>(
  {
    trackingId: { type: String, required: true, unique: true, index: true },
    destinationId: { type: Schema.Types.Mixed },
    country: { type: String, required: true },
    visaType: { type: String, required: true },
    flowType: { type: String, enum: ['evisa', 'sticker'], default: 'evisa' },
    applicants: [
      {
        fullName: { type: String, required: true },
        passportNumber: { type: String, required: true },
        nationality: { type: String, default: 'IND' },
        dob: { type: String, default: '' },
        expiryDate: { type: String, default: '' },
        gender: { type: String, enum: ['M', 'F', 'X'], default: 'M' },
        mrzLine1: String,
        mrzLine2: String,
        photoUploaded: { type: Boolean, default: false },
        passportScanUrl: String,
        photoUrl: String
      }
    ],
    applicantName: { type: String, required: true },
    passportNumber: { type: String, required: true },
    applicantEmail: { type: String, required: true },
    applicantPhone: { type: String, required: true },
    travelDate: { type: String, required: true },
    travelEndDate: String,
    travelPurpose: String,
    appointmentCity: String,
    appointmentDate: String,
    visitedRecently: Boolean,
    professionType: String,
    govFeeUSD: { type: Number, default: 0 },
    platformFeeUSD: { type: Number, default: 0 },
    courierFeeUSD: { type: Number, default: 0 },
    totalAmountUSD: { type: Number, required: true },
    paymentStatus: { type: String, enum: ['pending', 'paid'], default: 'pending' },
    razorpayOrderId: String,
    status: {
      type: String,
      enum: [
        'draft',
        'docs_uploaded',
        'ocr_verified',
        'embassy_processing',
        'courier_dispatched',
        'approved',
        'rejected'
      ],
      default: 'ocr_verified'
    },
    guaranteedDeliveryDate: { type: String, default: '' },
    courierAwb: String,
    issuedVisaPdfUrl: String,
    rejectionReason: String,
    doorstepAddress: {
      fullName: String,
      phone: String,
      addressLine: String,
      city: String,
      pincode: String,
      pickupSlot: String
    },
    timeline: [
      {
        status: { type: String, required: true },
        note: { type: String, default: '' },
        timestamp: { type: Date, default: Date.now }
      }
    ],
    adminNotes: String
  },
  { timestamps: true }
);

VisaApplicationSchema.index({ status: 1, createdAt: -1 });

export const VisaApplication = mongoose.model<IVisaApplication>('VisaApplication', VisaApplicationSchema);
