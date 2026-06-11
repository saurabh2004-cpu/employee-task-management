import mongoose, { Schema, Document } from 'mongoose';
import type { required } from 'zod/v4/mini';

export interface IJob extends Document {
  jobNumber: string;
  trailerBrand: TrailerBrand;
  trailerSerial: string;
  category: 'internal_pdi' | 'customer_repair' | 'warranty' | 'garage_maintenance';
  status: 'active' | 'completed' | 'deleted';
  tasks: mongoose.Types.ObjectId[] | any[];
  createdBy: mongoose.Types.ObjectId;
  completedAt?: Date;
  deletedAt?: Date;
  deletedReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

enum TrailerBrand {
  THIBAULT = 'Thibault',
  CROSS = 'Cross ',
  COUNTRY = 'Country',
  COBRA = 'Cobra',
}

export enum Categories {
  INTERNAL_PDI = 'internal_pdi',
  CUSTOMER_REPAIR = 'customer_repair',
  WARRANTY = 'warranty',
  GARAGE_MAINTENANCE = 'garage_maintenance',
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
    trailerBrand: {
      type: String,
      required: true,
      enum: TrailerBrand
    },
    trailerSerial: {
      type: String,
      required: true,
      unique: true,
    },
    category: {
      type: String,
      enum: Categories,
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
