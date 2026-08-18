import type { Request, Response } from 'express';
import { TaskLibrary } from '../models/taskLibrary.model.js';
import { JobTasks } from '../models/jobTasks.model.js';
import { z } from 'zod';

export const createTaskSchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Name is required'),
    category: z.string().min(1, 'Category is required'),
    estimatedMinutes: z.coerce.number().min(0, 'Estimated minutes cannot be negative').optional(),
    displayOrder: z.coerce.number().optional(),
    isActive: z.boolean().optional(),
  }),
});

export const updateTaskSchema = z.object({
  body: z.object({
    name: z.string().optional(),
    category: z.string().optional(),
    estimatedMinutes: z.coerce.number().min(0).optional(),
    displayOrder: z.coerce.number().optional(),
    isActive: z.boolean().optional(),
  }),
});

export const createTask = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, category, estimatedMinutes, displayOrder, isActive } = req.body;

    const task = await TaskLibrary.create({
      name,
      category,
      estimatedMinutes: estimatedMinutes || 0,
      displayOrder: displayOrder || 0,
      isActive: isActive !== undefined ? isActive : true,
    });

    res.status(201).json({ success: true, task });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error creating task' });
  }
};

export const getTasks = async (req: Request, res: Response): Promise<void> => {
  try {
    const { category, isActive } = req.query;
    const filter: any = {};

    if (category) filter.category = category;
    if (isActive !== undefined && isActive !== '') {
      filter.isActive = isActive === 'true';
    }

    const tasks = await TaskLibrary.find(filter).sort({ category: 1, displayOrder: 1 }).lean();
    
    const taskIds = tasks.map(t => t._id);
    const jobTasksDocs = await JobTasks.find({ 'tasks.taskId': { $in: taskIds } } as any).populate('jobId', 'jobNumber').lean();
    
    const taskJobMap = new Map();
    jobTasksDocs.forEach((jt: any) => {
      const jobNumber = jt.jobId?.jobNumber;
      if (!jobNumber) return;
      jt.tasks.forEach((t: any) => {
        const idStr = t.taskId?.toString();
        if (!idStr) return;
        if (!taskJobMap.has(idStr)) {
          taskJobMap.set(idStr, jobNumber);
        } else {
          const existing = taskJobMap.get(idStr);
          if (!existing.includes(jobNumber)) {
            taskJobMap.set(idStr, existing + ', ' + jobNumber);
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

export const getTasksByFilter = getTasks;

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
    const jobTasksDocs = await JobTasks.find({ 'tasks.taskId': { $in: taskIds } } as any).populate('jobId', 'jobNumber').lean();
    
    const taskJobMap = new Map();
    jobTasksDocs.forEach((jt: any) => {
      const jobNumber = jt.jobId?.jobNumber;
      if (!jobNumber) return;
      jt.tasks.forEach((t: any) => {
        const idStr = t.taskId?.toString();
        if (!idStr) return;
        if (!taskJobMap.has(idStr)) {
          taskJobMap.set(idStr, jobNumber);
        } else {
          const existing = taskJobMap.get(idStr);
          if (!existing.includes(jobNumber)) {
            taskJobMap.set(idStr, existing + ', ' + jobNumber);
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
    res.status(500).json({ success: false, message: 'Internal server error fetching all tasks' });
  }
};

export const deleteTask = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const deletedTask = await TaskLibrary.findByIdAndDelete(id);

    if (!deletedTask) {
      res.status(404).json({ success: false, message: 'Task not found' });
      return;
    }

    res.status(200).json({ success: true, message: 'Task deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error deleting task' });
  }
};