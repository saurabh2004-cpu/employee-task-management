import mongoose, { Schema, Document } from 'mongoose';

export interface ITimepunch extends Document {
  userId: mongoose.Types.ObjectId;
  punchType: 'ready' | 'pause' | 'meal' | 'out' | 'other' | 'domenica';
  punchedAt: Date;
  jobId?: mongoose.Types.ObjectId;
  isManual: boolean;
  correctedBy?: mongoose.Types.ObjectId;
  correctionReason?: string;
  editedPunchedAt?: Date | undefined;
  isEdited: boolean;
  editHistory?: Array<{
    editedPunchedAt: Date;
    editedBy: mongoose.Types.ObjectId;
    editedAt: Date;
    editReason: string;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

export enum PunchType {
  READY = 'ready',
  PAUSE = 'pause',
  MEAL = 'meal',
  OUT = 'out',
  OTHER = 'other',
  DOMENICA = 'domenica',
}

const timepunchSchema = new Schema<ITimepunch>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    punchType: {
      type: String,
      enum: PunchType,
      required: true
    },
    punchedAt: {
      type: Date,
      required: true,
      index: true
    },
    jobId: {
      type: Schema.Types.ObjectId,
      ref: 'Job'
    },
    isManual: {
      type: Boolean,
      default: false
    },
    correctedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User'
    },
    correctionReason: {
      type: String
    },
    editedPunchedAt: {
      type: Date
    },
    isEdited: {
      type: Boolean,
      default: false
    },
    editHistory: [{
      editedPunchedAt: { type: Date, required: true },
      editedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
      editedAt: { type: Date, default: Date.now },
      editReason: { type: String, required: true }
    }]
  },
  { timestamps: true } 
);

timepunchSchema.index({ userId: 1, punchedAt: -1 });

export const Timepunch = mongoose.model<ITimepunch>('Timepunch', timepunchSchema);
