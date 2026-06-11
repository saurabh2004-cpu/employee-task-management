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
  },
  { timestamps: true }
);

export const User = mongoose.model<IUser>('User', userSchema);
