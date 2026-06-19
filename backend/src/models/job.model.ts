import mongoose, { Schema, Document } from 'mongoose';
import type { required } from 'zod/v4/mini';

export interface IJob extends Document {
  jobNumber: string;
  customerName?: string;
  customerNumber?: string;
  trailerBrand: string;
  trailerSerial: string;
  category: string;
  status: 'active' | 'completed' | 'deleted';
  tasks: mongoose.Types.ObjectId[] | any[];
  createdBy: mongoose.Types.ObjectId;
  completedAt?: Date;
  deletedAt?: Date;
  deletedReason?: string;
  createdAt: Date;
  updatedAt: Date;
}



enum Statuses {
  ACTIVE = 'active',
  COMPLETED = 'completed',
  DELETED = 'deleted',
}

const jobSchema = new Schema<IJob>(
  {
    jobNumber: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    customerName: {
      type: String,
    },
    customerNumber: {
      type: String,
    },
    trailerBrand: {
      type: String,
      required: true
    },
    trailerSerial: {
      type: String,
      required: true,
      unique: true,
    },
    category: {
      type: String,
      required: true
    },
    status: {
      type: String,
      enum: Statuses,
      default: 'active',
      index: true
    },
    tasks: [{
      type: mongoose.Schema.ObjectId,
      ref: 'TaskLibrary',
      required: true
    }],
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    completedAt: {
      type: Date
    },
    deletedAt: {
      type: Date
    },
    deletedReason: {
      type: String
    },
  },
  { timestamps: true }
);

export const Job = mongoose.model<IJob>('Job', jobSchema);
