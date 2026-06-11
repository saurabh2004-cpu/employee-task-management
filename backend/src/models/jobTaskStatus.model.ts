import mongoose, { Schema, Document } from 'mongoose';

export interface IJobTaskStatus extends Document {
  jobId: mongoose.Types.ObjectId;
  taskId: mongoose.Types.ObjectId;
  status: 'pending' | 'in_progress' | 'completed';
  completedBy?: mongoose.Types.ObjectId;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const jobTaskStatusSchema = new Schema<IJobTaskStatus>(
  {
    jobId: {
      type: Schema.Types.ObjectId,
      ref: 'Job',
      required: true,
      index: true
    },
    taskId: {
      type: Schema.Types.ObjectId,
      ref: 'TaskLibrary',
      required: true,
      index: true
    },
    status: {
      type: String,
      enum: ['pending', 'in_progress', 'completed'],
      default: 'pending'
    },
    completedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User'
    },
    completedAt: {
      type: Date
    }
  },
  { timestamps: true }
);

// Compound index to quickly find a specific task status for a job
jobTaskStatusSchema.index({ jobId: 1, taskId: 1 }, { unique: true });

export const JobTaskStatus = mongoose.model<IJobTaskStatus>('JobTaskStatus', jobTaskStatusSchema);
