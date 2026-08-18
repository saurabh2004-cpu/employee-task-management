import type { Request, Response } from 'express';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { Job } from '../models/job.model.js';
import { updateEmployeeStatus, getEmployeeStatus } from '../services/redis.service.js';
import { JobTasks } from '../models/jobTasks.model.js';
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
    const jobTasksDoc = await JobTasks.findOne({ jobId });
    const allTasksCompleted = jobTasksDoc && jobTasksDoc.tasks.length > 0 && jobTasksDoc.tasks.every((t: any) => t.status === 'completed');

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

export const correctJobTimeLog = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { editedStartedAt, editedEndedAt, editReason } = req.body;
    const managerId = req.user?._id;

    if (!managerId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (!editedStartedAt || isNaN(Date.parse(editedStartedAt))) {
      res.status(400).json({ success: false, message: 'Invalid or missing editedStartedAt date string' });
      return;
    }

    if (!editedEndedAt || isNaN(Date.parse(editedEndedAt))) {
      res.status(400).json({ success: false, message: 'Invalid or missing editedEndedAt date string' });
      return;
    }

    const start = new Date(editedStartedAt);
    const end = new Date(editedEndedAt);

    if (start >= end) {
      res.status(400).json({ success: false, message: 'Start time must be before end time' });
      return;
    }

    if (!editReason || editReason.trim().length < 10) {
      res.status(400).json({ success: false, message: 'Reason for correction is required and must be at least 10 characters long' });
      return;
    }

    const log = await JobTimeLog.findById(id);
    if (!log) {
      res.status(404).json({ success: false, message: 'Job time log not found' });
      return;
    }

    const durationMinutes = (end.getTime() - start.getTime()) / 60000;

    if (!log.editHistory) {
      log.editHistory = [];
    }
    log.editHistory.push({
      editedStartedAt: start,
      editedEndedAt: end,
      editedDurationMinutes: durationMinutes,
      editedBy: managerId as any,
      editedAt: new Date(),
      editReason
    });

    log.editedStartedAt = start;
    log.editedEndedAt = end;
    log.editedDurationMinutes = durationMinutes;
    log.isEdited = true;

    await log.save();

    res.status(200).json({ success: true, jobTimeLog: log });
  } catch (error) {
    console.error('Error correcting job time log:', error);
    res.status(500).json({ success: false, message: 'Internal server error correcting job time log' });
  }
};

export const revertJobTimeLog = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { editReason } = req.body;
    const managerId = req.user?._id;

    if (!managerId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (!editReason || editReason.trim().length < 10) {
      res.status(400).json({ success: false, message: 'Reason for reverting is required and must be at least 10 characters long' });
      return;
    }

    const log = await JobTimeLog.findById(id);
    if (!log) {
      res.status(404).json({ success: false, message: 'Job time log not found' });
      return;
    }

    if (!log.isEdited) {
      res.status(400).json({ success: false, message: 'Job time log is not corrected' });
      return;
    }

    if (!log.editHistory) {
      log.editHistory = [];
    }
    log.editHistory.push({
      editedStartedAt: log.startedAt,
      editedEndedAt: log.endedAt || log.startedAt,
      editedDurationMinutes: log.durationMinutes || 0,
      editedBy: managerId as any,
      editedAt: new Date(),
      editReason: `Reverted to original: ${editReason}`
    });

    log.editedStartedAt = undefined;
    log.editedEndedAt = undefined;
    log.editedDurationMinutes = undefined;
    log.isEdited = false;

    await log.save();

    res.status(200).json({ success: true, jobTimeLog: log });
  } catch (error) {
    console.error('Error reverting job time log:', error);
    res.status(500).json({ success: false, message: 'Internal server error reverting job time log' });
  }
};
