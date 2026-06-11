import type { Request, Response } from 'express';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { JobTaskStatus } from '../models/jobTaskStatus.model.js';
import { updateEmployeeStatus, getEmployeeStatus } from '../services/redis.service.js';
import { emitStatusUpdate } from '../socket/index.js';
import { z } from 'zod';

export const startTaskSchema = z.object({
  body: z.object({
    jobId: z.string().min(1),
    taskId: z.string().min(1),
  }),
});

export const startTask = async (req: Request, res: Response): Promise<void> => {
  try {
    const { jobId, taskId } = req.body;
    const userId = req.user?._id;

    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const startedAt = new Date();

    // Verify user is active on this job
    const activeJob = await JobTimeLog.findOne({ userId, jobId, endedAt: { $exists: false } });
    if (!activeJob) {
      res.status(400).json({ success: false, message: 'You must start the job before starting a task' });
      return;
    }

    // Check if another task is running
    const activeTask = await TaskTimeLog.findOne({ userId, endedAt: { $exists: false } });
    if (activeTask) {
      res.status(400).json({ success: false, message: 'You are already running another task. Please pause or finish it first.' });
      return;
    }

    const taskTimeLog = await TaskTimeLog.create({
      userId,
      jobId,
      taskId,
      startedAt,
    });

    // Update or Create JobTaskStatus to 'in_progress'
    await JobTaskStatus.findOneAndUpdate(
      { jobId, taskId },
      { $set: { status: 'in_progress' } },
      { upsert: true, new: true }
    );

    const currentStatus = await getEmployeeStatus(userId.toString()) || {};
    const statusPayload = {
      ...currentStatus,
      currentTask: taskId,
      since: startedAt.toISOString(),
    };

    await updateEmployeeStatus(userId.toString(), statusPayload);
    emitStatusUpdate(userId.toString(), statusPayload);

    res.status(201).json({ success: true, taskTimeLog });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error starting task' });
  }
};

export const endTask = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user?._id;

    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const endedAt = new Date();

    const activeTask = await TaskTimeLog.findOne({ userId, endedAt: { $exists: false } });
    if (activeTask) {
      activeTask.endedAt = endedAt;
      activeTask.durationMinutes = (endedAt.getTime() - activeTask.startedAt.getTime()) / 60000;
      await activeTask.save();
    }

    const currentStatus = await getEmployeeStatus(userId.toString()) || {};
    const statusPayload = {
      ...currentStatus,
      currentTask: null,
      since: endedAt.toISOString(),
    };

    await updateEmployeeStatus(userId.toString(), statusPayload);
    emitStatusUpdate(userId.toString(), statusPayload);

    res.status(200).json({ success: true, message: 'Task paused' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error ending task' });
  }
};

export const finishTask = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user?._id;

    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const endedAt = new Date();

    const activeTask = await TaskTimeLog.findOne({ userId, endedAt: { $exists: false } });
    
    if (activeTask) {
      activeTask.endedAt = endedAt;
      activeTask.durationMinutes = (endedAt.getTime() - activeTask.startedAt.getTime()) / 60000;
      await activeTask.save();
      
      // Update JobTaskStatus to 'completed'
      await JobTaskStatus.findOneAndUpdate(
        { jobId: activeTask.jobId, taskId: activeTask.taskId },
        { 
          $set: { 
            status: 'completed',
            completedBy: userId,
            completedAt: endedAt
          } 
        },
        { upsert: true }
      );
    } else {
      // If there's no active TaskTimeLog, they might have paused it and are now marking it complete
      // We need jobId and taskId from the request body in this case
      const { jobId, taskId } = req.body;
      if (jobId && taskId) {
        await JobTaskStatus.findOneAndUpdate(
          { jobId, taskId },
          { 
            $set: { 
              status: 'completed',
              completedBy: userId,
              completedAt: endedAt
            } 
          },
          { upsert: true }
        );
      } else {
        res.status(400).json({ success: false, message: 'No active task to finish, and jobId/taskId not provided.' });
        return;
      }
    }

    const currentStatus = await getEmployeeStatus(userId.toString()) || {};
    const statusPayload = {
      ...currentStatus,
      currentTask: null,
      since: endedAt.toISOString(),
    };

    await updateEmployeeStatus(userId.toString(), statusPayload);
    emitStatusUpdate(userId.toString(), statusPayload);

    res.status(200).json({ success: true, message: 'Task marked as completed' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error finishing task' });
  }
};
