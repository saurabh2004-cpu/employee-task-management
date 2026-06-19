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

jobTimeLogSchema.index({ startedAt: -1, endedAt: -1 });
jobTimeLogSchema.index({ userId: 1, startedAt: -1 });

export const JobTimeLog = mongoose.model<IJobTimeLog>('JobTimeLog', jobTimeLogSchema);
