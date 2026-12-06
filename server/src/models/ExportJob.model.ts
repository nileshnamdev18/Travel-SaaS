import mongoose, { Schema, Document } from 'mongoose';

export interface IExportJob extends Document {
  requestedBy: mongoose.Types.ObjectId;
  requestedByName: string;
  requestedByEmail: string;
  format: 'csv' | 'xlsx';
  scope: 'filtered' | 'all';
  filters: Record<string, unknown>;
  columns: string[];
  status: 'pending' | 'processing' | 'ready' | 'failed';
  rowCount: number;
  filename: string;
  fileDataBase64?: string;
  error?: string;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ExportJobSchema = new Schema<IExportJob>(
  {
    requestedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    requestedByName: { type: String, required: true },
    requestedByEmail: { type: String, required: true },
    format: { type: String, enum: ['csv', 'xlsx'], required: true },
    scope: { type: String, enum: ['filtered', 'all'], default: 'filtered' },
    filters: { type: Schema.Types.Mixed, default: {} },
    columns: [String],
    status: { type: String, enum: ['pending', 'processing', 'ready', 'failed'], default: 'pending' },
    rowCount: { type: Number, default: 0 },
    filename: { type: String, required: true },
    fileDataBase64: String,
    error: String,
    completedAt: Date
  },
  { timestamps: true }
);

ExportJobSchema.index({ requestedBy: 1, createdAt: -1 });

export const ExportJob = mongoose.model<IExportJob>('ExportJob', ExportJobSchema);
