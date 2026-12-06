import mongoose, { Schema, Document } from 'mongoose';

export interface IPromoRedemption extends Document {
  promoId: mongoose.Types.ObjectId;
  code: string;
  bookingId: mongoose.Types.ObjectId;
  customerId?: mongoose.Types.ObjectId;
  customerEmail: string;
  customerPhone: string;
  discountAmountUSD: number;
  status: 'reserved' | 'redeemed' | 'released';
  releasedAt?: Date;
  releaseReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PromoRedemptionSchema = new Schema<IPromoRedemption>(
  {
    promoId: { type: Schema.Types.ObjectId, ref: 'PromoCode', required: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    bookingId: { type: Schema.Types.ObjectId, ref: 'HolidayBooking', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User' },
    customerEmail: { type: String, lowercase: true, trim: true, default: '' },
    customerPhone: { type: String, trim: true, default: '' },
    discountAmountUSD: { type: Number, required: true, min: 0 },
    status: { type: String, enum: ['reserved', 'redeemed', 'released'], default: 'reserved' },
    releasedAt: Date,
    releaseReason: String
  },
  { timestamps: true }
);

PromoRedemptionSchema.index({ promoId: 1, status: 1 });
PromoRedemptionSchema.index({ bookingId: 1 });
PromoRedemptionSchema.index({ customerEmail: 1, customerPhone: 1 });

export const PromoRedemption = mongoose.model<IPromoRedemption>('PromoRedemption', PromoRedemptionSchema);
