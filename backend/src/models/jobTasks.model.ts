import mongoose, { Schema, Document } from 'mongoose';

export interface IJobTaskEmployee {
    _id?: mongoose.Types.ObjectId;
    employeeId: mongoose.Types.ObjectId;
    status: 'pending' | 'in-progress' | 'in_progress' | 'paused' | 'completed' | string;
    taskImage?: string | null;
}

export interface IJobTaskItem {
    _id?: mongoose.Types.ObjectId;
    taskId: mongoose.Types.ObjectId;
    employees: IJobTaskEmployee[];
    // Legacy fields for backward compatibility
    employeeId?: mongoose.Types.ObjectId;
    status?: string;
    taskImage?: string | null;
}

export interface IJobTasks extends Document {
    jobId: mongoose.Types.ObjectId;
    tasks: IJobTaskItem[];
}

const jobTaskEmployeeSchema = new Schema<IJobTaskEmployee>({
    employeeId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    status: {
        type: String,
        enum: ['pending', 'in-progress', 'in_progress', 'paused', 'completed'],
        default: 'pending'
    },
    taskImage: {
        type: String,
        default: null
    }
}, { _id: true });

const jobTaskItemSchema = new Schema<IJobTaskItem>({
    taskId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'TaskLibrary',
        required: true
    },
    employees: {
        type: [jobTaskEmployeeSchema],
        default: []
    },
    // Optional legacy fields for backward compatibility with existing documents
    employeeId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    status: {
        type: String,
        default: 'pending'
    },
    taskImage: {
        type: String,
        default: null
    }
}, { _id: true });

const jobTasksSchema = new Schema<IJobTasks>({
    jobId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Job',
        required: true
    },
    tasks: [jobTaskItemSchema]
}, { timestamps: true });

/**
 * Helper to safely extract assigned employee objects from a task item,
 * supporting `employees` and legacy flat task schema.
 */
export const getTaskEmployeesList = (taskItem: any): any[] => {
    if (!taskItem) return [];
    if (Array.isArray(taskItem.employees) && taskItem.employees.length > 0) {
        return taskItem.employees;
    }
    if (taskItem.employeeId) {
        return [{
            _id: taskItem._id,
            employeeId: taskItem.employeeId,
            status: taskItem.status || 'pending',
            taskImage: taskItem.taskImage || null
        }];
    }
    return [];
};

export const JobTasks = mongoose.model<IJobTasks>('JobTasks', jobTasksSchema); 