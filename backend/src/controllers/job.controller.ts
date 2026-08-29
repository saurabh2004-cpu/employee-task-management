import type { Request, Response } from 'express';
import { Job } from '../models/job.model.js';
import { JobTasks } from '../models/jobTasks.model.js';
import { TaskLibrary } from '../models/taskLibrary.model.js';
import { AuditLog } from '../models/auditLog.model.js';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { Roles, isEmployeeRole } from '../models/user.model.js';
import { getFullImageUrl } from '../utils/image.utils.js';
import { z } from 'zod';
import mongoose from 'mongoose';

export const createJobSchema = z.object({
  body: z.object({
    jobDescription: z.string().min(1, 'Job description is required'),
    trailerBrand: z.string().min(1),
    trailerSerial: z.string().min(1),
    customerName: z.string().optional(),
    customerNumber: z.string().optional(),
    category: z.string().min(1),
    taskLibraryIds: z.array(z.string()).optional(),
    tasks: z.array(z.object({
      taskId: z.string().min(1),
      employeeId: z.string().min(1),
      status: z.string().optional()
    })).optional(),
    newTasks: z.array(z.object({
      name: z.string().min(1),
      category: z.string().min(1).optional(),
      estimatedMinutes: z.coerce.number().min(0, 'Estimated minutes cannot be negative').optional(),
      displayOrder: z.coerce.number().optional(),
      isActive: z.boolean().optional(),
      employees: z.array(z.string()).optional()
    })).optional()
  }),
});

export const updateJobStatusSchema = z.object({
  body: z.object({
    status: z.enum(['active', 'completed', 'deleted']),
    deletedReason: z.string().optional(),
  }),
});

export const updateJobSchema = z.object({
  body: z.object({
    jobDescription: z.string().optional(),
    trailerBrand: z.string().optional(),
    trailerSerial: z.string().optional(),
    customerName: z.string().optional(),
    customerNumber: z.string().optional(),
    category: z.string().min(1).optional(),
    taskLibraryIds: z.array(z.string()).optional(),
    tasks: z.array(z.object({
      taskId: z.string().min(1),
      employeeId: z.string().min(1),
      status: z.string().optional()
    })).optional(),
    newTasks: z.array(z.object({
      name: z.string().min(1),
      category: z.string().min(1).optional(),
      estimatedMinutes: z.coerce.number().min(0, 'Estimated minutes cannot be negative').optional(),
      displayOrder: z.coerce.number().optional(),
      isActive: z.boolean().optional(),
      employees: z.array(z.string()).optional()
    })).optional()
  }),
});

export const createJob = async (req: Request, res: Response): Promise<void> => {
  try {
    const { jobDescription, trailerBrand, trailerSerial, customerName, customerNumber, category, taskLibraryIds, tasks, newTasks } = req.body;

    if (!req.user?._id) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    // Build task items array for JobTasks document
    let taskItems: { taskId: any; employeeId: any; status: string }[] = [];

    if (tasks && Array.isArray(tasks) && tasks.length > 0) {
      taskItems = tasks.map((t: any) => ({
        taskId: new mongoose.Types.ObjectId(t.taskId),
        employeeId: new mongoose.Types.ObjectId(t.employeeId),
        status: t.status || 'pending',
      }));
    } else {
      let libraryIds: string[] = taskLibraryIds || [];

      // If newTasks are passed, insert into TaskLibrary template master
      if (newTasks && newTasks.length > 0) {
        const createdTasks = await TaskLibrary.insertMany(
          newTasks.map((t: any) => ({
            name: t.name,
            category: t.category || category,
            estimatedMinutes: t.estimatedMinutes || 0,
            displayOrder: t.displayOrder || 0,
            isActive: t.isActive !== undefined ? t.isActive : true,
          }))
        );
        const createdIds = createdTasks.map((t: any) => t._id.toString());
        libraryIds = [...libraryIds, ...createdIds];

        // Map employees array from newTasks if provided
        newTasks.forEach((t: any, idx: number) => {
          const tId = createdIds[idx];
          if (t.employees && Array.isArray(t.employees)) {
            t.employees.forEach((empId: string) => {
              taskItems.push({
                taskId: new mongoose.Types.ObjectId(tId),
                employeeId: new mongoose.Types.ObjectId(empId),
                status: 'pending'
              });
            });
          }
        });
      }

      // For any libraryIds not yet in taskItems
      if (libraryIds.length > 0) {
        libraryIds.forEach((tId: string) => {
          const exists = taskItems.some(ti => ti.taskId.toString() === tId);
          if (!exists) {
            taskItems.push({
              taskId: new mongoose.Types.ObjectId(tId),
              employeeId: req.user!._id as any,
              status: 'pending'
            });
          }
        });
      }
    }

    // Generate job number
    const jobNumber = 'JOB-' + Date.now().toString().slice(-6);

    const job = await Job.create({
      jobNumber,
      jobDescription,
      trailerBrand,
      trailerSerial,
      customerName,
      customerNumber,
      category,
      createdBy: req.user._id,
    });

    // Create runtime JobTasks document
    const jobTasks = await JobTasks.create({
      jobId: job._id,
      tasks: taskItems,
    });

    res.status(201).json({ success: true, job, jobTasks });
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
    else filter.status = 'active'; // Default to active only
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

    if (job.status === status) {
      res.status(400).json({ success: false, message: `Job is already ${job.status}` });
      return;
    }

    const previousStatus = job.status;
    job.status = status;

    if (status === 'completed') {
      job.completedAt = new Date();
    } else if (status === 'deleted') {
      job.deletedAt = new Date();
      job.deletedReason = deletedReason;

      await AuditLog.create({
        action: 'JOB_DELETED',
        performedBy: req.user._id,
        targetId: job._id,
        targetCollection: 'jobs',
        reason: deletedReason,
      });

      // Optionally delete JobTasks execution doc on hard delete/status delete
      // await JobTasks.deleteOne({ jobId: job._id });
    } else if (status === 'active') {
      job.deletedAt = undefined as any;
      job.deletedReason = undefined as any;
      job.completedAt = undefined as any;

      if (previousStatus === 'deleted') {
        await AuditLog.create({
          action: 'JOB_RESTORED',
          performedBy: req.user._id,
          targetId: job._id,
          targetCollection: 'jobs',
          reason: 'Restored from trash',
        });
      }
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
    const job = await Job.findById(id);

    if (!job) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }

    // Fetch JobTasks for this job
    const jobTasksDoc = await JobTasks.findOne({ jobId: job._id })
      .populate('tasks.taskId')
      .populate('tasks.employeeId', 'name email role');

    const userId = req.user?._id;
    let employeeJobTime = 0;
    const taskTimeMap = new Map<string, number>();

    if (userId) {
      const jobLogs = await JobTimeLog.find({ jobId: job._id, userId });
      jobLogs.forEach(log => {
        const end = log.endedAt ? new Date(log.endedAt) : new Date();
        const start = new Date(log.startedAt);
        employeeJobTime += (end.getTime() - start.getTime()) / 60000;
      });

      const taskLogs = await TaskTimeLog.find({ jobId: job._id, userId });
      taskLogs.forEach(log => {
        const taskIdStr = log.taskId.toString();
        const end = log.endedAt ? new Date(log.endedAt) : new Date();
        const start = new Date(log.startedAt);
        const mins = (end.getTime() - start.getTime()) / 60000;
        const currentSum = taskTimeMap.get(taskIdStr) || 0;
        taskTimeMap.set(taskIdStr, currentSum + mins);
      });
    }

    const jobObj = job.toObject() as any;
    jobObj.employeeJobTime = Math.round(employeeJobTime);

    // Map tasks from JobTasks for frontend compatibility
    const populatedTasks: any[] = [];
    if (jobTasksDoc && jobTasksDoc.tasks) {
      jobTasksDoc.tasks.forEach((t: any) => {
        const taskLib = t.taskId;
        if (!taskLib) return;

        const emp = t.employeeId;
        const empIdStr = emp?._id ? emp._id.toString() : emp ? emp.toString() : '';

        // If user is a dedicated employee role, only return tasks assigned to this employee
        const isPureEmployee = req.user?.role === Roles.EMPLOYEE_OFFICE || req.user?.role === Roles.EMPLOYEE_GARAGE || req.user?.role === 'employee';
        if (isPureEmployee && userId) {
          if (empIdStr !== userId.toString()) {
            return;
          }
        }


        populatedTasks.push({
          _id: taskLib._id,
          jobTaskId: t._id,
          name: taskLib.name,
          category: taskLib.category,
          estimatedMinutes: taskLib.estimatedMinutes || 0,
          displayOrder: taskLib.displayOrder || 0,
          isActive: taskLib.isActive !== undefined ? taskLib.isActive : true,
          status: t.status || 'pending',
          taskImage: getFullImageUrl(req, t.taskImage),
          employee: emp,
          employees: empIdStr ? [empIdStr] : [],
          employeeTaskTime: Math.round(taskTimeMap.get(taskLib._id.toString()) || 0)
        });
      });
    }

    jobObj.tasks = populatedTasks;
    jobObj.jobTasks = jobTasksDoc;

    res.status(200).json({ success: true, job: jobObj });
  } catch (error) {
    console.error('Error fetching job details:', error);
    res.status(500).json({ success: false, message: 'Internal server error fetching job details' });
  }
};

export const updateJob = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { jobDescription, trailerBrand, trailerSerial, customerName, customerNumber, category, taskLibraryIds, tasks, newTasks } = req.body;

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

    if (jobDescription !== undefined) job.jobDescription = jobDescription;
    if (trailerBrand !== undefined) job.trailerBrand = trailerBrand;
    if (trailerSerial !== undefined) job.trailerSerial = trailerSerial;
    if (customerName !== undefined) job.customerName = customerName;
    if (customerNumber !== undefined) job.customerNumber = customerNumber;
    if (category !== undefined) job.category = category;

    await job.save();

    // Update JobTasks if task assignments passed
    let jobTasks = await JobTasks.findOne({ jobId: job._id });
    if (!jobTasks) {
      jobTasks = new JobTasks({ jobId: job._id, tasks: [] });
    }

    if (tasks && Array.isArray(tasks)) {
      jobTasks.tasks = tasks.map((t: any) => ({
        taskId: new mongoose.Types.ObjectId(t.taskId),
        employeeId: new mongoose.Types.ObjectId(t.employeeId),
        status: t.status || 'pending',
      }));
      await jobTasks.save();
    } else if (taskLibraryIds || newTasks) {
      let finalTaskItems: any[] = jobTasks.tasks || [];

      if (taskLibraryIds && Array.isArray(taskLibraryIds)) {
        // Retain existing or append
        taskLibraryIds.forEach((tId: string) => {
          const exists = finalTaskItems.some((ti: any) => ti.taskId.toString() === tId);
          if (!exists) {
            finalTaskItems.push({
              taskId: new mongoose.Types.ObjectId(tId),
              employeeId: req.user!._id,
              status: 'pending'
            });
          }
        });
      }

      if (newTasks && newTasks.length > 0) {
        const createdTasks = await TaskLibrary.insertMany(
          newTasks.map((t: any) => ({
            name: t.name,
            category: t.category || category || job.category,
            estimatedMinutes: t.estimatedMinutes || 0,
            displayOrder: t.displayOrder || 0,
            isActive: t.isActive !== undefined ? t.isActive : true,
          }))
        );

        createdTasks.forEach((ct: any, idx: number) => {
          const origTask = newTasks[idx];
          if (origTask?.employees && Array.isArray(origTask.employees)) {
            origTask.employees.forEach((empId: string) => {
              finalTaskItems.push({
                taskId: ct._id,
                employeeId: new mongoose.Types.ObjectId(empId),
                status: 'pending'
              });
            });
          } else {
            finalTaskItems.push({
              taskId: ct._id,
              employeeId: req.user!._id,
              status: 'pending'
            });
          }
        });
      }

      jobTasks.tasks = finalTaskItems;
      await jobTasks.save();
    }

    res.status(200).json({ success: true, job, jobTasks });
  } catch (error: any) {
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      res.status(400).json({ success: false, message: `A job with this ${field} already exists.` });
      return;
    }
    console.error('Error updating job:', error);
    res.status(500).json({ success: false, message: 'Internal server error updating job' });
  }
};

export const getTaskEmployees = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id, taskId } = req.params;

    const filterObj: any = { jobId: id };
    const jobTasksDoc = await JobTasks.findOne(filterObj).populate('tasks.employeeId', '-passwordHash');
    if (!jobTasksDoc) {
      res.status(404).json({ success: false, message: 'Job tasks not found' });
      return;
    }

    const matchingTasks = jobTasksDoc.tasks.filter((t: any) => t.taskId.toString() === taskId);
    if (matchingTasks.length === 0) {
      res.status(404).json({ success: false, message: 'Task not found in this job' });
      return;
    }

    const task = await TaskLibrary.findById(taskId);
    const employees = matchingTasks.map((t: any) => t.employeeId);

    res.status(200).json({ success: true, task, employees });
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

    // Find JobTasks containing tasks assigned to this employee
    const jobTasksDocs = await JobTasks.find({ 'tasks.employeeId': userId })
      .populate({
        path: 'jobId',
        match: { status: { $in: ['active', 'completed'] } }
      });

    const filteredJobs: any[] = [];

    jobTasksDocs.forEach((jt: any) => {
      const job = jt.jobId;
      if (!job) return;

      const assignedTasks = jt.tasks.filter(
        (t: any) => t.employeeId && t.employeeId.toString() === userId.toString()
      );

      filteredJobs.push({
        _id: job._id,
        jobNumber: job.jobNumber,
        customerName: job.customerName,
        customerNumber: job.customerNumber,
        jobDescription: job.jobDescription,
        trailerBrand: job.trailerBrand,
        trailerSerial: job.trailerSerial,
        category: job.category,
        status: job.status,
        assignedTasksCount: assignedTasks.length,
        createdAt: job.createdAt
      });
    });

    // Sort by createdAt descending
    filteredJobs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.status(200).json({ success: true, jobs: filteredJobs });
  } catch (error) {
    console.error('Error fetching my jobs:', error);
    res.status(500).json({ success: false, message: 'Internal server error fetching your jobs' });
  }
};
