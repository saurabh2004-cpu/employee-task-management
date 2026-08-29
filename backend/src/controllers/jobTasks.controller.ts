import type { Request, Response } from 'express';
import { JobTasks } from '../models/jobTasks.model.js';
import { Job } from '../models/job.model.js';
import { TaskLibrary } from '../models/taskLibrary.model.js';
import { User, isEmployeeRole } from '../models/user.model.js';
import mongoose from 'mongoose';
import path from 'path';
import fs from 'fs';
import { getFullImageUrl } from '../utils/image.utils.js';

// Create JobTasks document for a Job
export const createJobTasks = async (req: Request, res: Response): Promise<void> => {
  try {
    const { jobId, tasks } = req.body;

    if (!jobId) {
      res.status(400).json({ success: false, message: 'jobId is required' });
      return;
    }

    const queryFilter: any = { jobId };
    let jobTasks = await JobTasks.findOne(queryFilter);
    if (jobTasks) {
      if (tasks && Array.isArray(tasks)) {
        jobTasks.tasks = tasks.map((t: any) => ({
          taskId: t.taskId,
          employeeId: t.employeeId,
          status: t.status || 'pending',
          taskImage: t.taskImage || null,
        }));
        await jobTasks.save();
      }
      res.status(200).json({ success: true, jobTasks });
      return;
    }

    jobTasks = await JobTasks.create({
      jobId,
      tasks: (tasks || []).map((t: any) => ({
        taskId: t.taskId,
        employeeId: t.employeeId,
        status: t.status || 'pending',
        taskImage: t.taskImage || null,
      })),
    });

    res.status(201).json({ success: true, jobTasks });
  } catch (error: any) {
    console.error('Error creating JobTasks:', error);
    res.status(500).json({ success: false, message: 'Internal server error creating JobTasks' });
  }
};

// Get JobTasks by Job ID with populated details
export const getJobTasksByJob = async (req: Request, res: Response): Promise<void> => {
  try {
    const jobId = req.params.jobId as string;
    const queryFilter: any = { jobId };

    const jobTasks = await JobTasks.findOne(queryFilter)
      .populate('jobId')
      .populate('tasks.taskId')
      .populate('tasks.employeeId', 'name email role');

    if (!jobTasks) {
      const job = await Job.findById(jobId);
      if (!job) {
        res.status(404).json({ success: false, message: 'Job not found' });
        return;
      }
      const newJobTasks = await JobTasks.create({ jobId, tasks: [] });
      res.status(200).json({ success: true, jobTasks: newJobTasks });
      return;
    }

    const isPureEmployee = req.user?.role === 'employee_office' || req.user?.role === 'employee_garage' || req.user?.role === 'employee';
    if (isPureEmployee && jobTasks && jobTasks.tasks) {
      const userIdStr = req.user!._id.toString();
      jobTasks.tasks = jobTasks.tasks.filter((t: any) => {
        const emp = t.employeeId;
        const empIdStr = emp?._id ? emp._id.toString() : emp ? emp.toString() : '';
        return empIdStr === userIdStr;
      });
    }

    const jobTasksObj = jobTasks.toObject() as any;
    if (jobTasksObj && jobTasksObj.tasks) {
      jobTasksObj.tasks = jobTasksObj.tasks.map((t: any) => ({
        ...t,
        taskImage: getFullImageUrl(req, t.taskImage),
      }));
    }

    res.status(200).json({ success: true, jobTasks: jobTasksObj });
  } catch (error: any) {
    console.error('Error fetching JobTasks by job:', error);
    res.status(500).json({ success: false, message: 'Internal server error fetching JobTasks' });
  }
};

// Get all tasks assigned to the authenticated employee
export const getEmployeeTasks = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const queryFilter: any = { 'tasks.employeeId': userId };
    const jobTasksDocs = await JobTasks.find(queryFilter)
      .populate({
        path: 'jobId',
        match: { status: { $in: ['active', 'completed'] } }
      })
      .populate('tasks.taskId')
      .populate('tasks.employeeId', 'name email role');

    const employeeTasks: any[] = [];

    jobTasksDocs.forEach((jt: any) => {
      if (!jt.jobId) return;
      jt.tasks.forEach((t: any) => {
        if (t.employeeId && t.employeeId._id.toString() === userId.toString()) {
          employeeTasks.push({
            _id: t._id,
            job: jt.jobId,
            task: t.taskId,
            status: t.status,
            taskImage: getFullImageUrl(req, t.taskImage),
            employee: t.employeeId,
          });
        }
      });
    });

    res.status(200).json({ success: true, tasks: employeeTasks });
  } catch (error: any) {
    console.error('Error fetching employee tasks:', error);
    res.status(500).json({ success: false, message: 'Internal server error fetching employee tasks' });
  }
};

// Update task status
export const updateTaskStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const jobId = req.params.jobId as string;
    const taskId = req.params.taskId as string;
    const { status } = req.body;

    if (!status) {
      res.status(400).json({ success: false, message: 'status is required' });
      return;
    }

    const queryFilter: any = { jobId };
    const jobTasks = await JobTasks.findOne(queryFilter);

    if (!jobTasks) {
      res.status(404).json({ success: false, message: 'JobTasks record not found for this job' });
      return;
    }

    const taskItem = jobTasks.tasks.find((t: any) =>
      (t.taskId && t.taskId.toString() === taskId) ||
      (t._id && t._id.toString() === taskId)
    );

    if (!taskItem) {
      res.status(404).json({ success: false, message: 'Task not found in this job' });
      return;
    }

    taskItem.status = status;
    await jobTasks.save();

    res.status(200).json({ success: true, jobTasks });
  } catch (error: any) {
    console.error('Error updating task status:', error);
    res.status(500).json({ success: false, message: 'Internal server error updating task status' });
  }
};

// Assign employee to task inside JobTasks
export const assignTaskEmployee = async (req: Request, res: Response): Promise<void> => {
  try {
    const jobId = req.params.jobId as string;
    const taskId = req.params.taskId as string;
    const { employeeId } = req.body;

    if (!employeeId) {
      res.status(400).json({ success: false, message: 'employeeId is required' });
      return;
    }

    const queryFilter: any = { jobId };
    const jobTasks = await JobTasks.findOne(queryFilter);

    if (!jobTasks) {
      res.status(404).json({ success: false, message: 'JobTasks record not found for this job' });
      return;
    }

    const taskItem = jobTasks.tasks.find((t: any) =>
      (t.taskId && t.taskId.toString() === taskId) ||
      (t._id && t._id.toString() === taskId)
    );

    if (!taskItem) {
      res.status(404).json({ success: false, message: 'Task not found in this job' });
      return;
    }

    taskItem.employeeId = new mongoose.Types.ObjectId(employeeId as string);
    await jobTasks.save();

    res.status(200).json({ success: true, jobTasks });
  } catch (error: any) {
    console.error('Error assigning task employee:', error);
    res.status(500).json({ success: false, message: 'Internal server error assigning task employee' });
  }
};

// Add task to existing JobTasks
export const addTaskToJobTasks = async (req: Request, res: Response): Promise<void> => {
  try {
    const jobId = req.params.jobId as string;
    const { taskId, employeeId } = req.body;

    if (!taskId || !employeeId) {
      res.status(400).json({ success: false, message: 'taskId and employeeId are required' });
      return;
    }

    const queryFilter: any = { jobId };
    let jobTasks = await JobTasks.findOne(queryFilter);

    if (!jobTasks) {
      const createData: any = {
        jobId: new mongoose.Types.ObjectId(jobId),
        tasks: [{
          taskId: new mongoose.Types.ObjectId(taskId as string),
          employeeId: new mongoose.Types.ObjectId(employeeId as string),
          status: 'pending',
          taskImage: null,
        }]
      };
      jobTasks = await JobTasks.create(createData);
    } else {
      const existing = jobTasks.tasks.find((t: any) => t.taskId.toString() === taskId.toString());
      if (!existing) {
        jobTasks.tasks.push({
          taskId: new mongoose.Types.ObjectId(taskId as string),
          employeeId: new mongoose.Types.ObjectId(employeeId as string),
          status: 'pending',
          taskImage: null,
        });
        await jobTasks.save();
      }
    }

    res.status(200).json({ success: true, jobTasks });
  } catch (error: any) {
    console.error('Error adding task to JobTasks:', error);
    res.status(500).json({ success: false, message: 'Internal server error adding task' });
  }
};

// Remove task from existing JobTasks
export const removeTaskFromJobTasks = async (req: Request, res: Response): Promise<void> => {
  try {
    const jobId = req.params.jobId as string;
    const { taskId } = req.body;

    if (!taskId) {
      res.status(400).json({ success: false, message: 'taskId is required' });
      return;
    }

    const queryFilter: any = { jobId };
    const jobTasks = await JobTasks.findOne(queryFilter);

    if (!jobTasks) {
      res.status(404).json({ success: false, message: 'JobTasks record not found for this job' });
      return;
    }

    jobTasks.tasks = jobTasks.tasks.filter((t: any) =>
      t.taskId.toString() !== taskId.toString() &&
      (!t._id || t._id.toString() !== taskId.toString())
    );

    await jobTasks.save();

    res.status(200).json({ success: true, jobTasks });
  } catch (error: any) {
    console.error('Error removing task from JobTasks:', error);
    res.status(500).json({ success: false, message: 'Internal server error removing task' });
  }
};

// Upload completion image for a task
export const uploadTaskImageController = async (req: Request, res: Response): Promise<void> => {
  try {
    const jobId = req.params.jobId as string;
    const taskId = req.params.taskId as string;

    if (!req.file) {
      res.status(400).json({ success: false, message: 'No image file uploaded' });
      return;
    }

    const relativePath = `/uploads/task-images/${req.file.filename}`;

    const queryFilter: any = { jobId };
    const jobTasks = await JobTasks.findOne(queryFilter);

    if (!jobTasks) {
      res.status(404).json({ success: false, message: 'Job tasks record not found' });
      return;
    }

    const taskItem = jobTasks.tasks.find((t: any) =>
      (t.taskId && t.taskId.toString() === taskId) ||
      (t._id && t._id.toString() === taskId)
    );

    if (!taskItem) {
      res.status(404).json({ success: false, message: 'Task not found in this job' });
      return;
    }

    // Delete old file from disk if present
    if (taskItem.taskImage && taskItem.taskImage.startsWith('/uploads/task-images/')) {
      const oldFilePath = path.join(process.cwd(), taskItem.taskImage);
      if (fs.existsSync(oldFilePath)) {
        try { fs.unlinkSync(oldFilePath); } catch (e) {}
      }
    }

    taskItem.taskImage = relativePath;
    await jobTasks.save();

    const fullUrl = getFullImageUrl(req, relativePath);

    res.status(200).json({
      success: true,
      message: 'Completion image uploaded successfully',
      taskImage: fullUrl,
      relativePath: relativePath,
    });
  } catch (error: any) {
    console.error('Error uploading task completion image:', error);
    res.status(500).json({ success: false, message: 'Internal server error uploading completion image' });
  }
};

// Delete completion image for a task
export const deleteTaskImageController = async (req: Request, res: Response): Promise<void> => {
  try {
    const jobId = req.params.jobId as string;
    const taskId = req.params.taskId as string;

    const queryFilter: any = { jobId };
    const jobTasks = await JobTasks.findOne(queryFilter);

    if (!jobTasks) {
      res.status(404).json({ success: false, message: 'Job tasks record not found' });
      return;
    }

    const taskItem = jobTasks.tasks.find((t: any) =>
      (t.taskId && t.taskId.toString() === taskId) ||
      (t._id && t._id.toString() === taskId)
    );

    if (!taskItem) {
      res.status(404).json({ success: false, message: 'Task not found in this job' });
      return;
    }

    if (taskItem.taskImage && taskItem.taskImage.startsWith('/uploads/task-images/')) {
      const filePath = path.join(process.cwd(), taskItem.taskImage);
      if (fs.existsSync(filePath)) {
        try { fs.unlinkSync(filePath); } catch (e) {}
      }
    }

    taskItem.taskImage = null;
    await jobTasks.save();

    res.status(200).json({
      success: true,
      message: 'Completion image removed successfully',
      taskImage: null,
    });
  } catch (error: any) {
    console.error('Error deleting task image:', error);
    res.status(500).json({ success: false, message: 'Internal server error deleting task image' });
  }
};
