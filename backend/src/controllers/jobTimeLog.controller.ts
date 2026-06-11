import type { Request, Response } from 'express';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { Job } from '../models/job.model.js';
import { updateEmployeeStatus, getEmployeeStatus } from '../services/redis.service.js';
import { JobTaskStatus } from '../models/jobTaskStatus.model.js';
import { emitStatusUpdate } from '../socket/index.js';
import { z } from 'zod';

export const startJobSchema = z.object({
  body: z.object({
    jobId: z.string().min(1),
  }),
});

export const startJob = async (req: Request, res: Response): Promise<void> => {
  try {
    const { jobId } = req.body;
    const userId = req.user?._id;

    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const startedAt = new Date();

    const job = await Job.findById(jobId);
    if (!job) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }

    // End active TaskTimeLog if any
    const activeTask = await TaskTimeLog.findOne({ userId, endedAt: { $exists: false } });
    if (activeTask) {
      activeTask.endedAt = startedAt;
      activeTask.durationMinutes = (startedAt.getTime() - activeTask.startedAt.getTime()) / 60000;
      await activeTask.save();
    }

    // End active JobTimeLog if any
    const activeJob = await JobTimeLog.findOne({ userId, endedAt: { $exists: false } });
    if (activeJob) {
      activeJob.endedAt = startedAt;
      activeJob.durationMinutes = (startedAt.getTime() - activeJob.startedAt.getTime()) / 60000;
      await activeJob.save();
    }

    const jobTimeLog = await JobTimeLog.create({
      userId,
      jobId,
      startedAt,
    });

    const currentStatus = await getEmployeeStatus(userId.toString()) || {};
    const statusPayload = {
      ...currentStatus,
      punchType: currentStatus.punchType || 'ready',
      currentJob: jobId,
      currentTask: null,
      since: startedAt.toISOString(),
    };

    await updateEmployeeStatus(userId.toString(), statusPayload);
    emitStatusUpdate(userId.toString(), statusPayload);

    res.status(201).json({ success: true, jobTimeLog });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error starting job' });
  }
};

export const endJob = async (req: Request, res: Response): Promise<void> => {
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

    const activeJob = await JobTimeLog.findOne({ userId, endedAt: { $exists: false } });
    if (activeJob) {
      activeJob.endedAt = endedAt;
      activeJob.durationMinutes = (endedAt.getTime() - activeJob.startedAt.getTime()) / 60000;
      await activeJob.save();
    }

    const currentStatus = await getEmployeeStatus(userId.toString()) || {};
    const statusPayload = {
      ...currentStatus,
      currentJob: null,
      currentTask: null,
      since: endedAt.toISOString(),
    };

    await updateEmployeeStatus(userId.toString(), statusPayload);
    emitStatusUpdate(userId.toString(), statusPayload);

    res.status(200).json({ success: true, message: 'Job ended' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error ending job' });
  }
};

export const finishJob = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user?._id;
    const { jobId } = req.body;

    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const job = await Job.findById(jobId);
    if (!job) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }

    // Verify all tasks in job are completed
    const taskStatuses = await JobTaskStatus.find({ jobId });
    const completedTaskIds = taskStatuses
      .filter(ts => ts.status === 'completed')
      .map(ts => ts.taskId.toString());

    const allTasksCompleted = job.tasks.every(taskId => 
      completedTaskIds.includes(taskId.toString())
    );

    if (!allTasksCompleted) {
      res.status(400).json({ success: false, message: 'Cannot finish job until all tasks are completed.' });
      return;
    }

    // All tasks completed. Update Job status
    job.status = 'completed';
    job.completedAt = new Date();
    await job.save();

    // End active job timer if running
    const endedAt = new Date();
    const activeTask = await TaskTimeLog.findOne({ userId, endedAt: { $exists: false } });
    if (activeTask) {
      activeTask.endedAt = endedAt;
      activeTask.durationMinutes = (endedAt.getTime() - activeTask.startedAt.getTime()) / 60000;
      await activeTask.save();
    }

    const activeJob = await JobTimeLog.findOne({ userId, endedAt: { $exists: false } });
    if (activeJob) {
      activeJob.endedAt = endedAt;
      activeJob.durationMinutes = (endedAt.getTime() - activeJob.startedAt.getTime()) / 60000;
      await activeJob.save();
    }

    const currentStatus = await getEmployeeStatus(userId.toString()) || {};
    const statusPayload = {
      ...currentStatus,
      currentJob: null,
      currentTask: null,
      since: endedAt.toISOString(),
    };

    await updateEmployeeStatus(userId.toString(), statusPayload);
    emitStatusUpdate(userId.toString(), statusPayload);

    res.status(200).json({ success: true, message: 'Job successfully finished and closed.' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error finishing job' });
  }
};
