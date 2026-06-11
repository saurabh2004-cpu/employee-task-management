import type { Request, Response } from 'express';
import { JobTaskStatus } from '../models/jobTaskStatus.model.js';
import { Job } from '../models/job.model.js';
import { TaskLibrary } from '../models/taskLibrary.model.js';
import { AuditLog } from '../models/auditLog.model.js';
import { z } from 'zod';
import { create } from 'domain';

export const createJobSchema = z.object({
  body: z.object({
    trailerBrand: z.string().min(1),
    trailerSerial: z.string().min(1),
    category: z.enum(['internal_pdi', 'customer_repair', 'warranty']),
    taskLibraryIds: z.array(z.string()).optional(),
    newTasks: z.array(z.object({
      name: z.string().min(1),
      category: z.enum(['internal_pdi', 'customer_repair', 'warranty']).optional(),
      estimatedMinutes: z.coerce.number().optional(),
      displayOrder: z.coerce.number().optional(),
      isActive: z.boolean().optional(),
      employees: z.array(z.string()).optional()
    })).optional()
  }),
});

export const updateJobStatusSchema = z.object({
  body: z.object({
    status: z.enum(['completed', 'deleted']),
    deletedReason: z.string().optional(),
  }),
});

export const updateJobSchema = z.object({
  body: z.object({
    trailerBrand: z.string().optional(),
    trailerSerial: z.string().optional(),
    category: z.enum(['internal_pdi', 'customer_repair', 'warranty']).optional(),
    taskLibraryIds: z.array(z.string()).optional(),
    newTasks: z.array(z.object({
      name: z.string().min(1),
      category: z.enum(['internal_pdi', 'customer_repair', 'warranty']).optional(),
      estimatedMinutes: z.coerce.number().optional(),
      displayOrder: z.coerce.number().optional(),
      isActive: z.boolean().optional(),
      employees: z.array(z.string()).optional()
    })).optional()
  }),
});


export const createJob = async (req: Request, res: Response): Promise<void> => {
  try {
    const { trailerBrand, trailerSerial, category, taskLibraryIds, newTasks } = req.body;

    let finalTaskIds: string[] = taskLibraryIds || [];

    if (taskLibraryIds && taskLibraryIds.length > 0) {
      const taskLibraryItems = await TaskLibrary.find({ _id: { $in: taskLibraryIds } });
      if (taskLibraryItems.length !== taskLibraryIds.length) {
        res.status(400).json({ success: false, message: 'Some tasks were not found in the library' });
        return;
      }
    }

    if (newTasks && newTasks.length > 0) {
      const createdTasks = await TaskLibrary.insertMany(
        newTasks.map((t: any) => ({
          name: t.name,
          category: t.category || category,
          estimatedMinutes: t.estimatedMinutes || 0,
          displayOrder: t.displayOrder || 0,
          isActive: t.isActive !== undefined ? t.isActive : true,
          employees: t.employees || []
        }))
      );
      finalTaskIds = [...finalTaskIds, ...createdTasks.map(t => t._id.toString())];
    }

    if (!req.user?._id) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    // Generate a job number
    const jobNumber = 'JOB-' + Date.now().toString().slice(-6);

    const job = await Job.create({
      jobNumber,
      trailerBrand,
      trailerSerial,
      category,
      tasks: finalTaskIds as any,
      createdBy: req.user._id,
    });

    res.status(201).json({ success: true, job });
  } catch (error: any) {
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      res.status(400).json({ success: false, message: `A job with this ${field} already exists.` });
      return;
    }
    console.error('Error creating job:', error);
    res.status(500).json({ success: false, message: 'Internal server error creating job' });
  }
};

export const getJobs = async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, category } = req.query;
    const filter: any = {};
    if (status) filter.status = status;
    else filter.status = { $ne: 'deleted' }; // Default to not deleted
    if (category) filter.category = category;

    const jobs = await Job.find(filter).sort({ createdAt: -1 });
    res.status(200).json({ success: true, jobs });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error fetching jobs' });
  }
};

export const updateJobStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { status, deletedReason } = req.body;

    if (!req.user?._id) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const job = await Job.findById(id);
    if (!job) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }

    if (job.status !== 'active') {
      res.status(400).json({ success: false, message: `Cannot update a job that is already ${job.status}` });
      return;
    }

    job.status = status;
    if (status === 'completed') {
      job.completedAt = new Date();
    } else if (status === 'deleted') {
      job.deletedAt = new Date();
      job.deletedReason = deletedReason;

      // Audit log for deletion
      await AuditLog.create({
        action: 'JOB_DELETED',
        performedBy: req.user._id,
        targetId: job._id,
        targetCollection: 'jobs',
        reason: deletedReason,
      });
    }

    await job.save();

    res.status(200).json({ success: true, job });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error updating job status' });
  }
};

export const getJobById = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const job = await Job.findById(id).populate('tasks');
    
    if (!job) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }

    const taskStatuses = await JobTaskStatus.find({ jobId: id as string });
    const statusMap = new Map(taskStatuses.map(ts => [ts.taskId.toString(), ts.status]));

    const jobObj = job.toObject();
    jobObj.tasks = jobObj.tasks.map((task: any) => ({
      ...task,
      status: statusMap.get(task._id.toString()) || 'pending'
    }));

    res.status(200).json({ success: true, job: jobObj });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error fetching job details' });
  }
};

export const updateJob = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { trailerBrand, trailerSerial, category, taskLibraryIds, newTasks } = req.body;

    if (!req.user?._id) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const job = await Job.findById(id);
    if (!job) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }

    if (job.status !== 'active') {
      res.status(400).json({ success: false, message: `Cannot edit a job that is already ${job.status}` });
      return;
    }

    let finalTaskIds: string[] = [];

    // Verify task IDs exist if passed
    if (taskLibraryIds && taskLibraryIds.length > 0) {
      const taskLibraryItems = await TaskLibrary.find({ _id: { $in: taskLibraryIds } });
      if (taskLibraryItems.length !== taskLibraryIds.length) {
        res.status(400).json({ success: false, message: 'Some tasks were not found in the library' });
        return;
      }
      finalTaskIds = taskLibraryIds;
    }

    if (newTasks && newTasks.length > 0) {
      const createdTasks = await TaskLibrary.insertMany(
        newTasks.map((t: any) => ({
          name: t.name,
          category: t.category || category || job.category,
          estimatedMinutes: t.estimatedMinutes || 0,
          displayOrder: t.displayOrder || 0,
          isActive: t.isActive !== undefined ? t.isActive : true,
          employees: t.employees || []
        }))
      );
      finalTaskIds = [...finalTaskIds, ...createdTasks.map(t => t._id.toString())];
    }
    
    if (taskLibraryIds !== undefined || (newTasks && newTasks.length > 0)) {
      job.tasks = finalTaskIds as any;
    }

    if (trailerBrand) job.trailerBrand = trailerBrand;
    if (trailerSerial) job.trailerSerial = trailerSerial;
    if (category) job.category = category;

    await job.save();
    res.status(200).json({ success: true, job });
  } catch (error: any) {
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      res.status(400).json({ success: false, message: `A job with this ${field} already exists.` });
      return;
    }
    console.error('Error updating job:', error);
  }
};

export const getTaskEmployees = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id, taskId } = req.params;
    
    const job = await Job.findById(id);
    if (!job) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }

    if (!job.tasks.includes(taskId as any)) {
      res.status(404).json({ success: false, message: 'Task not found in this job' });
      return;
    }

    const task = await TaskLibrary.findById(taskId).populate({
      path: 'employees',
      select: '-passwordHash'
    });

    if (!task) {
      res.status(404).json({ success: false, message: 'Task not found' });
      return;
    }

    res.status(200).json({ success: true, task, employees: task.employees });
  } catch (error) {
    console.error('Error fetching task employees:', error);
    res.status(500).json({ success: false, message: 'Internal server error fetching task employees' });
  }
};

export const getMyJobs = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    // 1. Find TaskLibraries assigned to this employee
    const assignedTaskLibraries = await TaskLibrary.find({ employees: userId, isActive: true });
    const taskLibraryIds = assignedTaskLibraries.map(t => t._id);

    // 2. Find Jobs containing those TaskLibraries
    const activeJobs = await Job.find({ status: { $in: ['active', 'completed'] }, tasks: { $in: taskLibraryIds } }).populate('tasks').sort({ createdAt: -1 });

    const filteredJobs = activeJobs.map(job => {
      // Filter out tasks not assigned to this user if needed, or return the whole job.
      const assignedTasks = job.tasks.filter((t: any) => 
        t.employees && t.employees.some((empId: any) => empId.toString() === userId.toString())
      );

      return {
        _id: job._id,
        jobNumber: job.jobNumber,
        trailerBrand: job.trailerBrand,
        trailerSerial: job.trailerSerial,
        category: job.category,
        status: job.status,
        assignedTasksCount: assignedTasks.length,
        createdAt: job.createdAt
      };
    });

    res.status(200).json({ success: true, jobs: filteredJobs });
  } catch (error) {
    console.error('Error fetching my jobs:', error);
    res.status(500).json({ success: false, message: 'Internal server error fetching your jobs' });
  }
};
