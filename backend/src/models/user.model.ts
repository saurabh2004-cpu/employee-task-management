import mongoose, { Schema, Document } from 'mongoose';
import { number } from 'zod';


export enum Roles { EMPLOYEE = 'employee', MANAGER = 'manager', ADMIN = 'admin' }

export interface IUser extends Document {
  employeeNumber: string;
  name: string;
  email: string;
  phone: number;
  passwordHash: string;
  role: Roles;
  isActive: boolean;
  resetOtp?: string | null;
  resetOtpExpiresAt?: Date | null;
  resetOtpVerified?: boolean;
  resetOtpRetries?: number;
  suspendedWork?: {
    jobId: mongoose.Types.ObjectId;
    taskId: mongoose.Types.ObjectId;
  } | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    employeeNumber: {
      type: String,
      unique: true,
      sparse: true,
      index: true
    },
    name: {
      type: String,
      required: true
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      index: true
    },
    phone: {
      type: Number,
    },
    passwordHash: {
      type: String,
      required: true
    },
    role: {
      type: String,
      enum: Roles,
      required: true
    },
    isActive: {
      type: Boolean,
      default: true
    },
    resetOtp: {
      type: String,
      default: null
    },
    resetOtpExpiresAt: {
      type: Date,
      default: null
    },
    resetOtpVerified: {
      type: Boolean,
      default: false
    },
    resetOtpRetries: { 
      type: Number,
      default: 0
    },
    suspendedWork: {
      jobId: { type: Schema.Types.ObjectId, ref: 'Job' },
      taskId: { type: Schema.Types.ObjectId, ref: 'TaskLibrary' }
    }
  },
  { timestamps: true }
);

export const User = mongoose.model<IUser>('User', userSchema);
