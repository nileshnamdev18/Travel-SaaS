import mongoose, { Schema, Document } from 'mongoose';

export interface IPromoCode extends Document {
  code: string;
  description: string;
  discountType: 'percentage' | 'flat';
  discountValue: number;
  maxDiscountCapUSD?: number;
  appliesTo: 'all' | 'specific_packages' | 'destinations_categories';
  targetPackageIds: mongoose.Types.ObjectId[];
  targetDestinations: string[];
  targetCategories: string[];
  eligibility: 'everyone' | 'new_customers' | 'repeat_customers';
  repeatCondition: 'any' | 'same_package' | 'specific_package_or_category';
  repeatTargetPackageIds: mongoose.Types.ObjectId[];
  repeatTargetCategories: string[];
  lookbackMonths?: number;
  validFrom: Date;
  validTo: Date;
  totalUsageLimit?: number;
  perCustomerLimit: number;
  minBookingAmountUSD: number;
  isActive: boolean;
  combinableWithOtherOffers: boolean;
  isAutoIssued?: boolean;
  issuedToEmail?: string;
  issuedToPhone?: string;
  usageCount: number;
  createdBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const PromoCodeSchema = new Schema<IPromoCode>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    description: { type: String, default: '' },
    discountType: { type: String, enum: ['percentage', 'flat'], default: 'percentage' },
    discountValue: { type: Number, required: true, min: 0 },
    maxDiscountCapUSD: { type: Number, min: 0 },
    appliesTo: { type: String, enum: ['all', 'specific_packages', 'destinations_categories'], default: 'all' },
    targetPackageIds: [{ type: Schema.Types.ObjectId, ref: 'HolidayPackage' }],
    targetDestinations: [String],
    targetCategories: [String],
    eligibility: { type: String, enum: ['everyone', 'new_customers', 'repeat_customers'], default: 'everyone' },
    repeatCondition: { type: String, enum: ['any', 'same_package', 'specific_package_or_category'], default: 'any' },
    repeatTargetPackageIds: [{ type: Schema.Types.ObjectId, ref: 'HolidayPackage' }],
    repeatTargetCategories: [String],
    lookbackMonths: { type: Number, min: 1 },
    validFrom: { type: Date, default: Date.now },
    validTo: { type: Date, required: true },
    totalUsageLimit: { type: Number, min: 1 },
    perCustomerLimit: { type: Number, default: 1, min: 1 },
    minBookingAmountUSD: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
    combinableWithOtherOffers: { type: Boolean, default: false },
    isAutoIssued: { type: Boolean, default: false },
    issuedToEmail: { type: String, lowercase: true, trim: true },
    issuedToPhone: { type: String, trim: true },
    usageCount: { type: Number, default: 0, min: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' }
  },
  { timestamps: true }
);

PromoCodeSchema.index({ isActive: 1, validTo: 1 });

export const PromoCode = mongoose.model<IPromoCode>('PromoCode', PromoCodeSchema);
