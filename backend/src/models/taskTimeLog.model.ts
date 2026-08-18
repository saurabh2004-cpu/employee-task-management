import mongoose, { Schema, Document } from 'mongoose';

export interface ITaskTimeLog extends Document {
  userId: mongoose.Types.ObjectId;
  jobId: mongoose.Types.ObjectId;
  taskId: mongoose.Types.ObjectId;
  startedAt: Date;
  endedAt?: Date;
  durationMinutes?: number;
  editedStartedAt?: Date | undefined;
  editedEndedAt?: Date | undefined;
  editedDurationMinutes?: number | undefined;
  isEdited: boolean;
  editHistory?: Array<{
    editedStartedAt: Date;
    editedEndedAt: Date;
    editedDurationMinutes: number;
    editedBy: mongoose.Types.ObjectId;
    editedAt: Date;
    editReason: string;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const taskTimeLogSchema = new Schema<ITaskTimeLog>(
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
    taskId: {
      type: Schema.Types.ObjectId,
      ref: 'TaskLibrary',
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
    editedStartedAt: {
      type: Date
    },
    editedEndedAt: {
      type: Date
    },
    editedDurationMinutes: {
      type: Number
    },
    isEdited: {
      type: Boolean,
      default: false
    },
    editHistory: [{
      editedStartedAt: { type: Date, required: true },
      editedEndedAt: { type: Date, required: true },
      editedDurationMinutes: { type: Number, required: true },
      editedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
      editedAt: { type: Date, default: Date.now },
      editReason: { type: String, required: true }
    }]
  },
  { timestamps: true }
);

taskTimeLogSchema.index({ startedAt: -1, endedAt: -1 });
taskTimeLogSchema.index({ userId: 1, startedAt: -1 });

export const TaskTimeLog = mongoose.model<ITaskTimeLog>('TaskTimeLog', taskTimeLogSchema);
