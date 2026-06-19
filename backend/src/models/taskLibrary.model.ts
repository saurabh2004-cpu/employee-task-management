import mongoose, { Schema, Document } from 'mongoose';


export interface ITaskLibrary extends Document {
  employees: mongoose.Types.ObjectId[];
  name: string;
  category: string;
  estimatedMinutes?: number;
  displayOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const taskLibrarySchema = new Schema<ITaskLibrary>(
  {
    employees: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    }],
    name: { 
      type: String,
      required: true
    },
    category: {
      type: String,
      required: true
    },
    estimatedMinutes: {
      type: Number,
      default: 0
    },
    displayOrder: {
      type: Number,
      required: true,
      default: 0
    },
    isActive: {
      type: Boolean,
      default: true
    },
  },
  { timestamps: true }
);

export const TaskLibrary = mongoose.model<ITaskLibrary>('TaskLibrary', taskLibrarySchema);
