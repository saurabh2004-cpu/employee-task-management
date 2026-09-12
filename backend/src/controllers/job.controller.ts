import type { Request, Response } from 'express';
import { Job, type IJob } from '../models/job.model.js';
import { JobTasks, getTaskEmployeesList } from '../models/jobTasks.model.js';
import { TaskLibrary } from '../models/taskLibrary.model.js';
import { AuditLog } from '../models/auditLog.model.js';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { Roles, isEmployeeRole } from '../models/user.model.js';
import { getFullImageUrl } from '../utils/image.utils.js';
import { generateNextJobNumber } from '../utils/job.utils.js';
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
      employeeId: z.string().optional(),
      employeeIds: z.array(z.string()).optional(),
      employees: z.array(z.string()).optional(),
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
      employeeId: z.string().optional(),
      employeeIds: z.array(z.string()).optional(),
      employees: z.array(z.string()).optional(),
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

    // Build task items array for JobTasks document in nested structure
    const taskMap = new Map<string, { taskId: mongoose.Types.ObjectId; employees: any[] }>();

    if (tasks && Array.isArray(tasks) && tasks.length > 0) {
      tasks.forEach((t: any) => {
        const tIdStr = t.taskId?.toString();
        if (!tIdStr) return;
        if (!taskMap.has(tIdStr)) {
          taskMap.set(tIdStr, {
            taskId: new mongoose.Types.ObjectId(tIdStr),
            employees: []
          });
        }
        const taskEntry = taskMap.get(tIdStr)!;
        const status = t.status || 'pending';

        const empList: string[] = [];
        if (t.employees && Array.isArray(t.employees)) {
          t.employees.forEach((e: any) => empList.push(typeof e === 'object' ? (e.employeeId || e._id || e).toString() : e.toString()));
        } else if (t.employeeId) {
          empList.push(t.employeeId.toString());
        }

        empList.forEach((empIdStr: string) => {
          if (empIdStr && !taskEntry.employees.some((e: any) => e.employeeId.toString() === empIdStr)) {
            const empRecord = {
              employeeId: new mongoose.Types.ObjectId(empIdStr),
              status,
              taskImage: null
            };
            taskEntry.employees.push(empRecord);
          }
        });
      });
    } else {
      let libraryIds: string[] = taskLibraryIds || [];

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

        newTasks.forEach((t: any, idx: number) => {
          const tIdStr = createdIds[idx];
          if (!taskMap.has(tIdStr)) {
            taskMap.set(tIdStr, {
              taskId: new mongoose.Types.ObjectId(tIdStr),
              employees: []
            });
          }
          const taskEntry = taskMap.get(tIdStr)!;
          if (t.employees && Array.isArray(t.employees)) {
            t.employees.forEach((empId: string) => {
              if (empId && !taskEntry.employees.some((e: any) => e.employeeId.toString() === empId.toString())) {
                const empRecord = {
                  employeeId: new mongoose.Types.ObjectId(empId),
                  status: 'pending',
                  taskImage: null
                };
                taskEntry.employees.push(empRecord);
              }
            });
          }
        });
      }

      if (libraryIds.length > 0) {
        libraryIds.forEach((tIdStr: string) => {
          if (!taskMap.has(tIdStr)) {
            const defaultEmpRecord = {
              employeeId: req.user!._id as any,
              status: 'pending',
              taskImage: null
            };
            taskMap.set(tIdStr, {
              taskId: new mongoose.Types.ObjectId(tIdStr),
              employees: [defaultEmpRecord]
            });
          }
        });
      }
    }

    const taskItems = Array.from(taskMap.values());

    // Generate sequential job number with concurrency retry protection
    let job: IJob | null = null;
    let retries = 5;

    while (retries > 0) {
      try {
        const jobNumber = await generateNextJobNumber();

        job = await Job.create({
          jobNumber,
          jobDescription,
          trailerBrand,
          trailerSerial,
          customerName,
          customerNumber,
          category,
          createdBy: req.user._id,
        });
        break;
      } catch (err: any) {
        if (err.code === 11000 && (err.keyPattern?.jobNumber || (err.message && err.message.includes('jobNumber')))) {
          retries--;
          if (retries === 0) {
            throw err;
          }
          // Small backoff before retrying to allow concurrent transaction to complete
          await new Promise((resolve) => setTimeout(resolve, 50));
          continue;
        }
        throw err;
      }
    }

    if (!job) {
      res.status(500).json({ success: false, message: 'Failed to create job' });
      return;
    }

    // Create runtime JobTasks document
    const jobTasks = await JobTasks.create({
      jobId: job._id,
      tasks: taskItems,
    });

    res.status(201).json({ success: true, job, jobTasks });
  } catch (error: any) {
    if (error.code === 11000) {
      const field = error.keyPattern ? Object.keys(error.keyPattern)[0] : 'field';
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
      .populate('tasks.employees.employeeId', 'name email role')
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

        const assignedList = getTaskEmployeesList(t);
        const tId = taskLib._id.toString();
        const userIdStr = userId?.toString();

        const myEntry = assignedList.find((e: any) => {
          const empIdStr = (e.employeeId?._id || e.employeeId)?.toString();
          return empIdStr === userIdStr;
        });

        const allCompleted = assignedList.length > 0 && assignedList.every((e: any) => e.status === 'completed');
        const anyInProgress = assignedList.some((e: any) => e.status === 'in_progress' || e.status === 'in-progress');
        const anyPaused = assignedList.some((e: any) => e.status === 'paused');
        const aggStatus = allCompleted ? 'completed' : anyInProgress ? 'in_progress' : anyPaused ? 'paused' : 'pending';

        const empIds = assignedList.map((e: any) => (e.employeeId?._id || e.employeeId)?.toString()).filter(Boolean);
        const empObjs = assignedList.map((e: any) => ({
          ...(typeof e.employeeId === 'object' && e.employeeId !== null ? (e.employeeId.toObject ? e.employeeId.toObject() : e.employeeId) : { _id: e.employeeId }),
          taskStatus: e.status || 'pending',
          taskImage: getFullImageUrl(req, e.taskImage),
        })).filter((e: any) => Boolean(e._id));

        const firstImage = assignedList.find((e: any) => e.taskImage)?.taskImage || null;

        // If the calling user is assigned to this task, use their isolated status and image!
        const taskStatus = myEntry ? (myEntry.status || 'pending') : aggStatus;
        const taskImage = myEntry ? getFullImageUrl(req, myEntry.taskImage) : getFullImageUrl(req, firstImage);

        populatedTasks.push({
          _id: taskLib._id,
          jobTaskId: myEntry?._id || t._id,
          name: taskLib.name,
          category: taskLib.category,
          estimatedMinutes: taskLib.estimatedMinutes || 0,
          displayOrder: taskLib.displayOrder || 0,
          isActive: taskLib.isActive !== undefined ? taskLib.isActive : true,
          status: taskStatus,
          myTaskStatus: myEntry?.status || null,
          aggStatus: aggStatus,
          isAssignedToMe: Boolean(myEntry),
          taskImage: taskImage,
          employee: myEntry ? myEntry.employeeId : (empObjs[0] || null),
          employees: empIds,
          assignedEmployees: empObjs,
          employeeTaskTime: Math.round(taskTimeMap.get(tId) || 0)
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

    if (tasks && Array.isArray(tasks) && tasks.length > 0) {
      const updateTaskMap = new Map<string, { taskId: mongoose.Types.ObjectId; employees: any[] }>();

      tasks.forEach((t: any) => {
        const tIdStr = t.taskId?.toString();
        if (!tIdStr) return;
        if (!updateTaskMap.has(tIdStr)) {
          updateTaskMap.set(tIdStr, {
            taskId: new mongoose.Types.ObjectId(tIdStr),
            employees: []
          });
        }
        const taskEntry = updateTaskMap.get(tIdStr)!;
        const status = t.status || 'pending';

        const empList: string[] = [];
        if (t.employees && Array.isArray(t.employees)) {
          t.employees.forEach((e: any) => empList.push(typeof e === 'object' ? (e.employeeId || e._id || e).toString() : e.toString()));
        } else if (t.employeeId) {
          empList.push(t.employeeId.toString());
        }

        empList.forEach((empIdStr: string) => {
          if (empIdStr && !taskEntry.employees.some((e: any) => e.employeeId.toString() === empIdStr)) {
            // Check if existing record had a taskImage or status
            const existingTask = (jobTasks.tasks || []).find((oldT: any) => oldT.taskId?.toString() === tIdStr);
            const existingEmp = existingTask ? getTaskEmployeesList(existingTask).find((oldE: any) => (oldE.employeeId?._id || oldE.employeeId)?.toString() === empIdStr) : null;

            const empRecord = {
              employeeId: new mongoose.Types.ObjectId(empIdStr),
              status: existingEmp?.status || status,
              taskImage: existingEmp?.taskImage || null
            };
            taskEntry.employees.push(empRecord);
          }
        });
      });

      jobTasks.tasks = Array.from(updateTaskMap.values());
      await jobTasks.save();
    } else if (taskLibraryIds || newTasks) {
      let finalTaskItems: any[] = jobTasks.tasks || [];

      if (taskLibraryIds && Array.isArray(taskLibraryIds)) {
        taskLibraryIds.forEach((tId: string) => {
          const exists = finalTaskItems.some((ti: any) => ti.taskId.toString() === tId);
          if (!exists) {
            const empRecord = {
              employeeId: req.user!._id,
              status: 'pending',
              taskImage: null
            };
            finalTaskItems.push({
              taskId: new mongoose.Types.ObjectId(tId),
              employees: [empRecord]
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
          const empList = origTask?.employees && Array.isArray(origTask.employees) ? origTask.employees : [req.user!._id.toString()];
          const empRecords = empList.map((empId: string) => ({
            employeeId: new mongoose.Types.ObjectId(empId),
            status: 'pending',
            taskImage: null
          }));

          finalTaskItems.push({
            taskId: ct._id,
            employees: empRecords
          });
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
    const jobTasksDoc = await JobTasks.findOne(filterObj)
      .populate('tasks.employees.employeeId', '-passwordHash')
      .populate('tasks.employeeId', '-passwordHash');

    if (!jobTasksDoc) {
      res.status(404).json({ success: false, message: 'Job tasks not found' });
      return;
    }

    const taskItem = jobTasksDoc.tasks.find((t: any) =>
      (t.taskId && t.taskId.toString() === taskId) ||
      (t._id && t._id.toString() === taskId)
    );
    if (!taskItem) {
      res.status(404).json({ success: false, message: 'Task not found in this job' });
      return;
    }

    const task = await TaskLibrary.findById(taskItem.taskId);
    const assignedList = getTaskEmployeesList(taskItem);
    const employees = assignedList.map((e: any) => {
      const empData = e.employeeId?.toObject ? e.employeeId.toObject() : e.employeeId;
      return {
        ...empData,
        taskStatus: e.status || 'pending',
        taskImage: getFullImageUrl(req, e.taskImage),
      };
    });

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
    const jobTasksDocs = await JobTasks.find({
      $or: [
        { 'tasks.employees.employeeId': userId },
        { 'tasks.employeeId': userId }
      ]
    }).populate({
      path: 'jobId',
      match: { status: { $in: ['active', 'completed'] } }
    });

    const filteredJobs: any[] = [];

    jobTasksDocs.forEach((jt: any) => {
      const job = jt.jobId;
      if (!job) return;

      const assignedTasks = jt.tasks.filter((t: any) => {
        const list = getTaskEmployeesList(t);
        return list.some((e: any) => (e.employeeId?._id || e.employeeId)?.toString() === userId.toString());
      });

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
