import type { Request, Response } from 'express';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { User } from '../models/user.model.js';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { JobTasks } from '../models/jobTasks.model.js';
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

    // Verify task definition
    const taskDef = await TaskLibrary.findById(taskId);
    if (!taskDef) {
      res.status(404).json({ success: false, message: 'Task definition not found' });
      return;
    }

    // Check JobTasks document
    let jobTasksDoc = await JobTasks.findOne({ jobId });
    if (jobTasksDoc) {
      const taskItem = jobTasksDoc.tasks.find((t: any) => 
        (t.taskId.toString() === taskId || t._id?.toString() === taskId) &&
        t.employeeId?.toString() === userId.toString()
      );
      if (taskItem && taskItem.status === 'completed') {
        res.status(400).json({ success: false, message: 'Cannot start a task that is already marked as completed.' });
        return;
      }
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

    // Update JobTasks status to 'in_progress' for this employee
    if (jobTasksDoc) {
      const taskItem = jobTasksDoc.tasks.find((t: any) => 
        (t.taskId.toString() === taskId || t._id?.toString() === taskId) &&
        t.employeeId?.toString() === userId.toString()
      );
      if (taskItem) {
        taskItem.status = 'in_progress';
        await jobTasksDoc.save();
      }
    } else {
      await JobTasks.create({
        jobId,
        tasks: [{ taskId, employeeId: userId, status: 'in_progress' }]
      });
    }

    const currentStatus = await getEmployeeStatus(userId.toString()) || {};
    const statusPayload = {
      ...currentStatus,
      currentJob: jobId,
      currentTask: taskId,
      since: startedAt.toISOString(),
    };

    await updateEmployeeStatus(userId.toString(), statusPayload);
    emitStatusUpdate(userId.toString(), statusPayload);

    res.status(201).json({ success: true, taskTimeLog });
  } catch (error) {
    console.error('Error starting task:', error);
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
    let targetJobId = activeTask ? activeTask.jobId : req.body.jobId;
    let targetTaskId = activeTask ? activeTask.taskId : req.body.taskId;

    if (activeTask) {
      activeTask.endedAt = endedAt;
      activeTask.durationMinutes = (endedAt.getTime() - activeTask.startedAt.getTime()) / 60000;
      await activeTask.save();
    }

    if (!targetJobId || !targetTaskId) {
      res.status(400).json({ success: false, message: 'No active task to finish, and jobId/taskId not provided.' });
      return;
    }

    // Update JobTasks status to 'completed' for this employee
    const jobTasksDoc = await JobTasks.findOne({ jobId: targetJobId });
    if (jobTasksDoc) {
      const taskItem = jobTasksDoc.tasks.find((t: any) => 
        (t.taskId.toString() === targetTaskId.toString() || t._id?.toString() === targetTaskId.toString()) &&
        (t.employeeId?.toString() === userId.toString() || req.user?.role === 'manager' || req.user?.role === 'admin')
      );
      if (taskItem) {
        if (!taskItem.taskImage) {
          res.status(400).json({
            success: false,
            message: 'Please upload a completion image before finishing the task.'
          });
          return;
        }
        taskItem.status = 'completed';
        await jobTasksDoc.save();
      }
    }

    const currentStatus = await getEmployeeStatus(userId.toString()) || {};
    let statusPayload = {
      ...currentStatus,
      currentTask: null,
      since: endedAt.toISOString(),
    };

    // Auto-close Job if all tasks are completed
    if (targetJobId) {
      const parentJob = await Job.findById(targetJobId);
      if (parentJob && jobTasksDoc) {
        const allTasksCompleted = jobTasksDoc.tasks.length > 0 && jobTasksDoc.tasks.every((t: any) => t.status === 'completed');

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
    console.error('Error finishing task:', error);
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

    const jobTasksDoc = await JobTasks.findOne({ jobId });
    if (jobTasksDoc) {
      const taskItem = jobTasksDoc.tasks.find((t: any) => 
        (t.taskId.toString() === taskId.toString() || t._id?.toString() === taskId.toString()) &&
        t.employeeId?.toString() === userId.toString()
      );
      if (taskItem) {
        taskItem.status = 'in_progress';
        await jobTasksDoc.save();
      }
    }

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

export const correctTaskTimeLog = async (req: Request, res: Response): Promise<void> => {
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

    const log = await TaskTimeLog.findById(id);
    if (!log) {
      res.status(404).json({ success: false, message: 'Task time log not found' });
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

    res.status(200).json({ success: true, taskTimeLog: log });
  } catch (error) {
    console.error('Error correcting task time log:', error);
    res.status(500).json({ success: false, message: 'Internal server error correcting task time log' });
  }
};

export const revertTaskTimeLog = async (req: Request, res: Response): Promise<void> => {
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

    const log = await TaskTimeLog.findById(id);
    if (!log) {
      res.status(404).json({ success: false, message: 'Task time log not found' });
      return;
    }

    if (!log.isEdited) {
      res.status(400).json({ success: false, message: 'Task time log is not corrected' });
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

    res.status(200).json({ success: true, taskTimeLog: log });
  } catch (error) {
    console.error('Error reverting task time log:', error);
    res.status(500).json({ success: false, message: 'Internal server error reverting task time log' });
  }
};
