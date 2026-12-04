import mongoose, { Schema, Document } from 'mongoose';

export interface IVisaOption {
  id?: string;
  title: string;
  visaType: 'evisa' | 'sticker';
  stayDuration: string;
  validity: string;
  processingTime: string;
  validityDays?: number;
  maxStayDays?: number;
  processingTimeStandard?: string;
  processingTimeExpress?: string;
  govFee: number;
  platformFee?: number;
  expressSurcharge?: number;
  entryType?: string;
}

export interface IVisaRequirement {
  id: string;
  title?: string;
  label?: string;
  description: string;
  isRequired?: boolean;
  mandatory?: boolean;
  acceptedFormats?: string;
  appliesTo?: 'all' | 'evisa' | 'sticker';
}

export interface IVisaDestination extends Document {
  slug?: string;
  countryName: string;
  countryCode: string;
  flag: string;
  region: string;
  category: 'popular' | 'instant_evisa' | 'sticker' | 'on_arrival';
  heroImage?: string;
  bannerImage?: string;
  popular?: boolean;
  fastestTurnaround?: string;
  tagline?: string;
  guaranteeSlaDays: number;
  approvalRate: number;
  requiresPassportOCR: boolean;
  supportsStickerVisa: boolean;
  vfsCenters: string[];
  icaoRules?: string[];
  rejectionRefundPolicy: string;
  options: IVisaOption[];
  requirements: IVisaRequirement[];
  isActive: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

const VisaDestinationSchema = new Schema<IVisaDestination>(
  {
    slug: { type: String, trim: true, sparse: true, index: true },
    countryName: { type: String, required: true, trim: true },
    countryCode: { type: String, required: true, trim: true, uppercase: true },
    flag: { type: String, default: '🛂' },
    region: { type: String, default: 'Asia' },
    category: {
      type: String,
      enum: ['popular', 'instant_evisa', 'sticker', 'on_arrival'],
      default: 'popular'
    },
    heroImage: { type: String, default: '' },
    bannerImage: { type: String, default: '' },
    popular: { type: Boolean, default: true },
    fastestTurnaround: { type: String, default: '' },
    tagline: { type: String, default: '' },
    guaranteeSlaDays: { type: Number, default: 5, min: 1 },
    approvalRate: { type: Number, default: 98.5, min: 0, max: 100 },
    requiresPassportOCR: { type: Boolean, default: true },
    supportsStickerVisa: { type: Boolean, default: false },
    vfsCenters: [String],
    icaoRules: [String],
    rejectionRefundPolicy: {
      type: String,
      default: '100% platform fee refund on unexpected rejection (T&C apply).'
    },
    options: [
      {
        id: String,
        title: { type: String, required: true },
        visaType: { type: String, enum: ['evisa', 'sticker'], default: 'evisa' },
        stayDuration: { type: String, default: '30 Days' },
        validity: { type: String, default: '60 Days' },
        processingTime: { type: String, default: '3-5 Business Days' },
        validityDays: { type: Number, default: 60 },
        maxStayDays: { type: Number, default: 30 },
        processingTimeStandard: { type: String, default: '3-5 Business Days' },
        processingTimeExpress: String,
        govFee: { type: Number, required: true, min: 0 },
        platformFee: { type: Number, default: 18 },
        expressSurcharge: Number,
        entryType: { type: String, default: 'Single' }
      }
    ],
    requirements: [
      {
        id: String,
        title: String,
        label: String,
        description: { type: String, default: '' },
        isRequired: { type: Boolean, default: true },
        mandatory: { type: Boolean, default: true },
        acceptedFormats: { type: String, default: 'PDF, JPG' },
        appliesTo: { type: String, enum: ['all', 'evisa', 'sticker'], default: 'all' }
      }
    ],
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 }
  },
  { timestamps: true }
);

VisaDestinationSchema.index({ countryName: 'text', region: 'text' });
VisaDestinationSchema.index({ category: 1, isActive: 1 });

export const VisaDestination = mongoose.model<IVisaDestination>('VisaDestination', VisaDestinationSchema);
