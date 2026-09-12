import type { Request, Response } from 'express';
import { Timepunch, PunchType } from '../models/timepunch.model.js';
import { User } from '../models/user.model.js';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { JobTasks } from '../models/jobTasks.model.js';
import { updateEmployeeStatus } from '../services/redis.service.js';
import { emitStatusUpdate } from '../socket/index.js';

const handlePunch = async (req: Request, res: Response, punchType: PunchType) => {
  try {
    const userId = req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const punchedAt = new Date();

    // End active TaskTimeLog if punching anything other than READY
    // Wait, technically if punching READY, we also might need to end active things if they were left open? No, punch sequence handles it.
    // Actually, PAUSE, MEAL, OUT should suspend active tasks and jobs.
    if (punchType === PunchType.PAUSE || punchType === PunchType.MEAL || punchType === PunchType.OUT || punchType === PunchType.OTHER || punchType === PunchType.DOMENICA) {
      const activeTask = await TaskTimeLog.findOne({ userId, endedAt: { $exists: false } });
      if (activeTask) {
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
          console.error('Error setting suspendedWork during punch:', uErr);
        }

        activeTask.endedAt = punchedAt;
        activeTask.durationMinutes = (punchedAt.getTime() - activeTask.startedAt.getTime()) / 60000;
        await activeTask.save();

        try {
          const jobTasksDoc = await JobTasks.findOne({ jobId: activeTask.jobId });
          if (jobTasksDoc && Array.isArray(jobTasksDoc.tasks)) {
            const taskItem = jobTasksDoc.tasks.find((t: any) => {
              const targetStr = (activeTask.taskId?._id || activeTask.taskId)?.toString();
              const taskLibStr = (t.taskId?._id || t.taskId)?.toString();
              const taskSubIdStr = t._id?.toString();
              return taskLibStr === targetStr || taskSubIdStr === targetStr;
            });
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
          console.error('Error updating task in jobTasksDoc during punch:', jtErr);
        }
      }

      const activeJob = await JobTimeLog.findOne({ userId, endedAt: { $exists: false } });
      if (activeJob) {
        activeJob.endedAt = punchedAt;
        activeJob.durationMinutes = (punchedAt.getTime() - activeJob.startedAt.getTime()) / 60000;
        await activeJob.save();
      }
    }

    const timepunch = await Timepunch.create({
      userId,
      punchType,
      punchedAt,
    });

    const statusPayload = {
      punchType,
      readyAt: punchType === PunchType.READY ? punchedAt.toISOString() : null,
      currentJob: null, // Cleared on PAUSE/MEAL/OUT/OTHER/DOMENICA. If READY, it's null until they pick a job.
      currentTask: null,
      since: punchedAt.toISOString(),
    };

    await updateEmployeeStatus(userId.toString(), statusPayload);
    emitStatusUpdate(userId.toString(), statusPayload);

    res.status(201).json({ success: true, timepunch });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error processing punch' });
  }
};

export const punchReady = async (req: Request, res: Response) => handlePunch(req, res, PunchType.READY);
export const punchPause = async (req: Request, res: Response) => handlePunch(req, res, PunchType.PAUSE);
export const punchMeal = async (req: Request, res: Response) => handlePunch(req, res, PunchType.MEAL);
export const punchOut = async (req: Request, res: Response) => handlePunch(req, res, PunchType.OUT);
export const punchOther = async (req: Request, res: Response) => handlePunch(req, res, PunchType.OTHER);
export const punchDomenica = async (req: Request, res: Response) => handlePunch(req, res, PunchType.DOMENICA);

export const correctTimepunch = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { editedPunchedAt, editReason } = req.body;
    const managerId = req.user?._id;

    if (!managerId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (!editedPunchedAt || isNaN(Date.parse(editedPunchedAt))) {
      res.status(400).json({ success: false, message: 'Invalid or missing editedPunchedAt date string' });
      return;
    }

    if (!editReason || editReason.trim().length < 10) {
      res.status(400).json({ success: false, message: 'Reason for correction is required and must be at least 10 characters long' });
      return;
    }

    const timepunch = await Timepunch.findById(id);
    if (!timepunch) {
      res.status(404).json({ success: false, message: 'Timepunch not found' });
      return;
    }

    if (!timepunch.editHistory) {
      timepunch.editHistory = [];
    }
    timepunch.editHistory.push({
      editedPunchedAt: new Date(editedPunchedAt),
      editedBy: managerId as any,
      editedAt: new Date(),
      editReason
    });

    timepunch.editedPunchedAt = new Date(editedPunchedAt);
    timepunch.isEdited = true;

    await timepunch.save();

    res.status(200).json({ success: true, timepunch });
  } catch (error) {
    console.error('Error correcting timepunch:', error);
    res.status(500).json({ success: false, message: 'Internal server error correcting timepunch' });
  }
};

export const revertTimepunch = async (req: Request, res: Response): Promise<void> => {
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

    const timepunch = await Timepunch.findById(id);
    if (!timepunch) {
      res.status(404).json({ success: false, message: 'Timepunch not found' });
      return;
    }

    if (!timepunch.isEdited) {
      res.status(400).json({ success: false, message: 'Timepunch is not corrected' });
      return;
    }

    if (!timepunch.editHistory) {
      timepunch.editHistory = [];
    }
    timepunch.editHistory.push({
      editedPunchedAt: timepunch.punchedAt,
      editedBy: managerId as any,
      editedAt: new Date(),
      editReason: `Reverted to original: ${reason}`
    });

    timepunch.editedPunchedAt = undefined;
    timepunch.isEdited = false;

    await timepunch.save();

    res.status(200).json({ success: true, timepunch });
  } catch (error) {
    console.error('Error reverting timepunch:', error);
    res.status(500).json({ success: false, message: 'Internal server error reverting timepunch' });
  }
};

export const addManualTimepunch = async (req: Request, res: Response): Promise<void> => {
  try {
    const managerId = req.user?._id;
    if (!managerId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const { userId, punchType, punchedAt, reason } = req.body;

    if (!userId) {
      res.status(400).json({ success: false, message: 'Employee ID (userId) is required' });
      return;
    }

    const validTypes = Object.values(PunchType);
    if (!punchType || !validTypes.includes(punchType)) {
      res.status(400).json({ success: false, message: `Invalid punchType. Must be one of: ${validTypes.join(', ')}` });
      return;
    }

    if (!punchedAt || isNaN(Date.parse(punchedAt))) {
      res.status(400).json({ success: false, message: 'Invalid or missing punchedAt date string' });
      return;
    }

    if (!reason || reason.trim().length < 10) {
      res.status(400).json({ success: false, message: 'Reason for manual punch is required and must be at least 10 characters long' });
      return;
    }

    const employee = await User.findById(userId);
    if (!employee) {
      res.status(404).json({ success: false, message: 'Employee user not found' });
      return;
    }

    const timepunch = await Timepunch.create({
      userId,
      punchType,
      punchedAt: new Date(punchedAt),
      isManual: true,
      correctedBy: managerId as any,
      correctionReason: reason.trim(),
    });

    res.status(201).json({ success: true, timepunch });
  } catch (error) {
    console.error('Error adding manual timepunch:', error);
    res.status(500).json({ success: false, message: 'Internal server error adding manual timepunch' });
  }
};

export const deleteTimepunch = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const managerId = req.user?._id;

    if (!managerId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const timepunch = await Timepunch.findById(id);
    if (!timepunch) {
      res.status(404).json({ success: false, message: 'Timepunch not found' });
      return;
    }

    await Timepunch.findByIdAndDelete(id);

    res.status(200).json({ success: true, message: 'Timepunch deleted successfully' });
  } catch (error) {
    console.error('Error deleting timepunch:', error);
    res.status(500).json({ success: false, message: 'Internal server error deleting timepunch' });
  }
};


