import type { Request, Response } from 'express';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { User } from '../models/user.model.js';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { JobTaskStatus } from '../models/jobTaskStatus.model.js';
import { updateEmployeeStatus, getEmployeeStatus } from '../services/redis.service.js';
import { emitStatusUpdate } from '../socket/index.js';
import { TaskLibrary } from '../models/taskLibrary.model.js';
import { Job } from '../models/job.model.js';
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

    // Verify user is assigned to this specific task
    const taskDef = await TaskLibrary.findById(taskId);
    if (!taskDef) {
      res.status(404).json({ success: false, message: 'Task definition not found' });
      return;
    }
    
    const isAssigned = taskDef.employees.some(empId => empId.toString() === userId.toString());
    if (!isAssigned) {
      res.status(403).json({ success: false, message: 'You are not assigned to execute this task' });
      return;
    }

    // Check if task is already completed
    const taskStatus = await JobTaskStatus.findOne({ jobId, taskId });
    if (taskStatus && taskStatus.status === 'completed') {
      res.status(400).json({ success: false, message: 'Cannot start a task that is already marked as completed.' });
      return;
    }

    // Check if another task is running
    const activeTask = await TaskTimeLog.findOne({ userId, endedAt: { $exists: false } });
    if (activeTask) {
      // Automatically pause the currently running task
      activeTask.endedAt = startedAt;
      activeTask.durationMinutes = (startedAt.getTime() - activeTask.startedAt.getTime()) / 60000;
      await activeTask.save();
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
    let statusPayload = {
      ...currentStatus,
      currentTask: null,
      since: endedAt.toISOString(),
    };

    // Auto-close Job if all tasks are completed
    let targetJobId = activeTask ? activeTask.jobId : req.body.jobId;
    if (targetJobId) {
      const parentJob = await Job.findById(targetJobId);
      if (parentJob) {
        const taskStatuses = await JobTaskStatus.find({ jobId: targetJobId });
        const completedTaskIds = taskStatuses
          .filter(ts => ts.status === 'completed')
          .map(ts => ts.taskId.toString());

        const allTasksCompleted = parentJob.tasks.every(tId => 
          completedTaskIds.includes(tId.toString())
        );

        if (allTasksCompleted && parentJob.status !== 'completed') {
          // Close Master Job
          parentJob.status = 'completed';
          parentJob.completedAt = endedAt;
          await parentJob.save();

          // End Active JobTimeLog
          const activeJobLog = await JobTimeLog.findOne({ userId, endedAt: { $exists: false } });
          if (activeJobLog) {
            activeJobLog.endedAt = endedAt;
            activeJobLog.durationMinutes = (endedAt.getTime() - activeJobLog.startedAt.getTime()) / 60000;
            await activeJobLog.save();
          }

          // Clear job from user session tracking
          statusPayload.currentJob = null;
        }
      }
    }

    await updateEmployeeStatus(userId.toString(), statusPayload);
    emitStatusUpdate(userId.toString(), statusPayload);

    res.status(200).json({ success: true, message: 'Task marked as completed' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error finishing task' });
  }
};

export const resumeSuspendedWork = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const user = await User.findById(userId);
    if (!user || !user.suspendedWork || !user.suspendedWork.jobId || !user.suspendedWork.taskId) {
      res.status(400).json({ success: false, message: 'No suspended work found' });
      return;
    }

    const { jobId, taskId } = user.suspendedWork;

    // Start JobTimeLog if not active
    const activeJob = await JobTimeLog.findOne({ userId, jobId, endedAt: { $exists: false } });
    if (!activeJob) {
      await JobTimeLog.create({
        userId,
        jobId,
        startedAt: new Date()
      });
    }

    const startedAt = new Date();
    
    await TaskTimeLog.create({
      userId,
      jobId,
      taskId,
      startedAt,
    });

    await JobTaskStatus.findOneAndUpdate(
      { jobId, taskId },
      { $set: { status: 'in_progress' } },
      { upsert: true, new: true }
    );

    const currentStatus = await getEmployeeStatus(userId.toString()) || {};
    const statusPayload = {
      ...currentStatus,
      currentJob: jobId,
      currentTask: taskId,
      since: startedAt.toISOString(),
    };

    await updateEmployeeStatus(userId.toString(), statusPayload);
    emitStatusUpdate(userId.toString(), statusPayload);

    // Clear suspended work
    await User.findByIdAndUpdate(userId, { $set: { suspendedWork: null } });

    res.status(200).json({ success: true, message: 'Work resumed successfully', data: { jobId, taskId } });
  } catch (error) {
    console.error('Error resuming work:', error);
    res.status(500).json({ success: false, message: 'Internal server error resuming work' });
  }
};

export const dismissSuspendedWork = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    await User.findByIdAndUpdate(userId, { $set: { suspendedWork: null } });

    res.status(200).json({ success: true, message: 'Suspended work dismissed' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error dismissing suspended work' });
  }
};
