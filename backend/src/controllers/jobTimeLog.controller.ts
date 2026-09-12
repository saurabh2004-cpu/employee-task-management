import type { Request, Response } from 'express';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { Job } from '../models/job.model.js';
import { User } from '../models/user.model.js';
import { updateEmployeeStatus, getEmployeeStatus } from '../services/redis.service.js';
import { JobTasks, getTaskEmployeesList } from '../models/jobTasks.model.js';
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

const isTaskMatch = (t: any, targetId: any): boolean => {
  if (!t || !targetId) return false;
  const targetStr = (targetId?._id || targetId)?.toString();
  const taskLibStr = (t.taskId?._id || t.taskId)?.toString();
  const taskSubIdStr = t._id?.toString();
  return taskLibStr === targetStr || taskSubIdStr === targetStr;
};

    const activeTask = await TaskTimeLog.findOne({ userId, endedAt: { $exists: false } });
    if (activeTask) {
      activeTask.endedAt = endedAt;
      activeTask.durationMinutes = (endedAt.getTime() - activeTask.startedAt.getTime()) / 60000;
      await activeTask.save();

      try {
        const jobTasksDoc = await JobTasks.findOne({ jobId: activeTask.jobId });
        if (jobTasksDoc && Array.isArray(jobTasksDoc.tasks)) {
          const taskItem = jobTasksDoc.tasks.find((t: any) => isTaskMatch(t, activeTask.taskId));
          if (taskItem) {
            let empEntry = (taskItem.employees || []).find((e: any) =>
              (e.employeeId?._id || e.employeeId)?.toString() === userId.toString()
            );
            if (empEntry) {
              empEntry.status = 'paused';
            }
            jobTasksDoc.markModified('tasks');
            await jobTasksDoc.save();
          }
        }
      } catch (jtErr) {
        console.error('Error updating task in jobTasksDoc during endJob:', jtErr);
      }

      try {
        await User.findByIdAndUpdate(userId, {
          $set: {
            suspendedWork: {
              jobId: activeTask.jobId,
              taskId: activeTask.taskId
            }
          }
        });
      } catch (uErr) {
        console.error('Error setting suspendedWork during endJob:', uErr);
      }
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

    // Verify tasks assigned to this employee in the job are completed
    const jobTasksDoc = await JobTasks.findOne({ jobId });
    const isManager = req.user?.role === 'manager' || req.user?.role === 'admin';

    if (!isManager && jobTasksDoc) {
      const myTasks = jobTasksDoc.tasks.filter((t: any) => {
        const assigned = getTaskEmployeesList(t);
        return assigned.some((e: any) => (e.employeeId?._id || e.employeeId)?.toString() === userId.toString());
      });
      const myTasksCompleted = myTasks.length > 0 && myTasks.every((t: any) => {
        const assigned = getTaskEmployeesList(t);
        const myEntry = assigned.find((e: any) => (e.employeeId?._id || e.employeeId)?.toString() === userId.toString());
        return myEntry && myEntry.status === 'completed';
      });
      if (!myTasksCompleted) {
        res.status(400).json({ success: false, message: 'Cannot finish job until all your assigned tasks are completed.' });
        return;
      }
    }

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

    // Only close the master Job if all tasks across all assignees are completed, or if a manager manually finished it
    const allAssigned = jobTasksDoc ? jobTasksDoc.tasks.flatMap((t: any) => getTaskEmployeesList(t)) : [];
    const allTasksCompleted = allAssigned.length > 0 && allAssigned.every((e: any) => e.status === 'completed');
    if (allTasksCompleted || isManager) {
      job.status = 'completed';
      job.completedAt = endedAt;
      await job.save();
    }

    res.status(200).json({
      success: true,
      message: (allTasksCompleted || isManager) ? 'Job successfully finished and closed.' : 'Your tasks on this job are finished.'
    });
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
    const { editReason } = req.body || {};
    const managerId = req.user?._id;

    if (!managerId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const reason = (editReason && typeof editReason === 'string' && editReason.trim().length >= 10)
      ? editReason.trim()
      : 'Reverted to original captured data by manager';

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
      editReason: `Reverted to original: ${reason}`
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
