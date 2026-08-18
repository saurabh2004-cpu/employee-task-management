import mongoose, { Schema, Document } from 'mongoose';



export interface IJobTasks extends Document {
    jobId: mongoose.Types.ObjectId;
    tasks: {
        _id?: mongoose.Types.ObjectId;
        taskId: mongoose.Types.ObjectId;
        employeeId: mongoose.Types.ObjectId;
        status: string;
        taskImage?: string | null;
    }[];
}

const jobTasksSchema = new Schema<IJobTasks>({
    jobId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Job',
        required: true
    },
    tasks: [{
        taskId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'TaskLibrary',
            required: true
        },
        employeeId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true
        },
        status: {
            type: String,
            enum: ['pending', 'in-progress', 'in_progress', 'completed'],
            default: 'pending'
        },
        taskImage: {
            type: String,
            default: null
        }
    }],

}, { timestamps: true })

export const JobTasks = mongoose.model<IJobTasks>('JobTasks', jobTasksSchema);