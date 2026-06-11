import mongoose, { Schema, Document } from 'mongoose';

export interface IJobTimeLog extends Document {
  userId: mongoose.Types.ObjectId;
  jobId: mongoose.Types.ObjectId;
  startedAt: Date;
  endedAt?: Date;
  durationMinutes?: number;
  createdAt: Date;
  updatedAt: Date;
}

const jobTimeLogSchema = new Schema<IJobTimeLog>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    jobId: {
      type: Schema.Types.ObjectId,
      ref: 'Job',
      required: true,
      index: true
    },
    startedAt: {
      type: Date,
      required: true
    },
    endedAt: {
      type: Date
    },
    durationMinutes: {
      type: Number
    },
  },
  { timestamps: true }
);

export const JobTimeLog = mongoose.model<IJobTimeLog>('JobTimeLog', jobTimeLogSchema);
