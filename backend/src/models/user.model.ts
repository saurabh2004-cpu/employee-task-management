import mongoose, { Schema, Document } from 'mongoose';
import { number } from 'zod';


export enum Roles {
  EMPLOYEE_OFFICE = 'employee_office',
  EMPLOYEE_GARAGE = 'employee_garage',
  EMPLOYEE_MANAGER = 'employee-manager',
  MANAGER = 'manager',  
  ADMIN = 'admin'
}

export const isEmployeeRole = (role: string): boolean => {
  return (
    role === Roles.EMPLOYEE_OFFICE ||
    role === Roles.EMPLOYEE_GARAGE ||
    role === Roles.EMPLOYEE_MANAGER ||
    role === 'employee-manager' ||
    role === 'employee_manager' ||
    role === 'employee'
  );
};

export const isManagerRole = (role: string): boolean => {
  return (
    role === Roles.MANAGER ||
    role === Roles.ADMIN ||
    role === Roles.EMPLOYEE_MANAGER ||
    role === 'employee-manager' ||
    role === 'employee_manager'
  );
};

export interface IUser extends Document {
  employeeNumber: string;
  name: string;
  email: string;
  phone: number;
  passwordHash: string;
  role: Roles | string;
  isEmployee?: boolean;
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
    isEmployee: {
      type: Boolean,
      default: false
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
