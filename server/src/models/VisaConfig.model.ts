import mongoose, { Schema, Document } from 'mongoose';

export interface IVisaConfig extends Document {
  key: 'visa_global_config';
  onTimeGuaranteeActive: boolean;
  globalPlatformFeeUSD: number;
  expressTurnaroundSurchargeUSD: number;
  doorstepCourierFeeUSD: number;
  supportHelpline: string;
  whatsappSupportNumber: string;
  updatedBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const VisaConfigSchema = new Schema<IVisaConfig>(
  {
    key: { type: String, default: 'visa_global_config', unique: true },
    onTimeGuaranteeActive: { type: Boolean, default: true },
    globalPlatformFeeUSD: { type: Number, default: 18, min: 0 },
    expressTurnaroundSurchargeUSD: { type: Number, default: 25, min: 0 },
    doorstepCourierFeeUSD: { type: Number, default: 15, min: 0 },
    supportHelpline: { type: String, default: '+91 22 4066 6400' },
    whatsappSupportNumber: { type: String, default: '919876543210' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' }
  },
  { timestamps: true }
);

export const VisaConfig = mongoose.model<IVisaConfig>('VisaConfig', VisaConfigSchema);
