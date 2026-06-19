import type { Request, Response } from 'express';
import { TaskLibrary } from '../models/taskLibrary.model.js';
import { Job } from '../models/job.model.js';
import { z } from 'zod';

export const createTaskSchema = z.object({
  body: z.object({
    employees: z.array(z.string()).min(1, 'At least one employee is required'),
    name: z.string().min(1, 'Task name is required'),
    category: z.string().min(1),
    estimatedMinutes: z.number().min(0, 'Estimated minutes cannot be negative').optional(),
    displayOrder: z.number().optional(),
  }),
});

export const updateTaskSchema = z.object({
  body: z.object({
    employees: z.array(z.string()).min(1, 'At least one employee is required').optional(),
    name: z.string().optional(),
    category: z.string().min(1).optional(),
    estimatedMinutes: z.number().min(0, 'Estimated minutes cannot be negative').optional(),
    displayOrder: z.number().optional(),
    isActive: z.boolean().optional(),
  }),
});

export const createTask = async (req: Request, res: Response): Promise<void> => {
  try {
    const task = await TaskLibrary.create(req.body);
    res.status(201).json({ success: true, task });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error creating task' });
  }
};

export const getTasksByFilter = async (req: Request, res: Response): Promise<void> => {
  try {
    const { category, isActive } = req.query;
    const filter: any = {};
    if (category) filter.category = category;
    if (isActive !== undefined && isActive !== '') {
      filter.isActive = isActive === 'true';
    }

    const tasks = await TaskLibrary.find(filter).sort({ category: 1, displayOrder: 1 }).lean();
    
    const taskIds = tasks.map(t => t._id);
    const jobs = await Job.find({ tasks: { $in: taskIds } }).select('jobNumber tasks').lean();
    
    const taskJobMap = new Map();
    jobs.forEach(job => {
      job.tasks.forEach((taskId: any) => {
        const idStr = taskId.toString();
        if (!taskJobMap.has(idStr)) {
           taskJobMap.set(idStr, job.jobNumber);
        } else {
           const existing = taskJobMap.get(idStr);
           if (!existing.includes(job.jobNumber)) {
             taskJobMap.set(idStr, existing + ', ' + job.jobNumber);
           }
        }
      });
    });

    const tasksWithJobs = tasks.map(t => ({
      ...t,
      jobNumber: taskJobMap.get(t._id.toString()) || '-'
    }));

    res.status(200).json({ success: true, tasks: tasksWithJobs });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error fetching tasks' });
  }
};

export const updateTask = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const updatedTask = await TaskLibrary.findByIdAndUpdate(id, req.body, { new: true });

    if (!updatedTask) {
      res.status(404).json({ success: false, message: 'Task not found' });
      return;
    }
    res.status(200).json({ success: true, task: updatedTask });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error updating task' });
  }
};

export const getAllTasks = async (req: Request, res: Response): Promise<void> => {
  try {
    const tasks = await TaskLibrary.find().sort({ category: 1, displayOrder: 1 }).lean();
    
    const taskIds = tasks.map(t => t._id);
    const jobs = await Job.find({ tasks: { $in: taskIds } }).select('jobNumber tasks').lean();
    
    const taskJobMap = new Map();
    jobs.forEach(job => {
      job.tasks.forEach((taskId: any) => {
        const idStr = taskId.toString();
        if (!taskJobMap.has(idStr)) {
           taskJobMap.set(idStr, job.jobNumber);
        } else {
           const existing = taskJobMap.get(idStr);
           if (!existing.includes(job.jobNumber)) {
             taskJobMap.set(idStr, existing + ', ' + job.jobNumber);
           }
        }
      });
    });

    const tasksWithJobs = tasks.map(t => ({
      ...t,
      jobNumber: taskJobMap.get(t._id.toString()) || '-'
    }));

    res.status(200).json({ success: true, tasks: tasksWithJobs });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error fetching tasks' });
  }
};

export const getTaskById = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const task = await TaskLibrary.findById(id);

    if (!task) {
      res.status(404).json({ success: false, message: 'Task not found' });
      return;
    }

    res.status(200).json({ success: true, task });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error fetching task' });
  }
};

export const deleteTask = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const task = await TaskLibrary.findById(id);

    if (!task) {
      res.status(404).json({ success: false, message: 'Task not found' });
      return;
    }

    task.isActive = false;
    await task.save();

    res.status(200).json({ success: true, message: 'Task deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error deleting task' });
  }
};