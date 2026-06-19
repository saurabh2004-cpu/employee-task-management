import type { Request, Response } from 'express';
import { Timepunch, PunchType } from '../models/timepunch.model.js';
import { User } from '../models/user.model.js';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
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
    if (punchType === PunchType.PAUSE || punchType === PunchType.MEAL || punchType === PunchType.OUT) {
      const activeTask = await TaskTimeLog.findOne({ userId, endedAt: { $exists: false } });
      if (activeTask) {
        // Save to suspendedWork before ending the task
        await User.findByIdAndUpdate(userId, {
          suspendedWork: {
            jobId: activeTask.jobId,
            taskId: activeTask.taskId
          }
        });

        activeTask.endedAt = punchedAt;
        activeTask.durationMinutes = (punchedAt.getTime() - activeTask.startedAt.getTime()) / 60000;
        await activeTask.save();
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
      currentJob: null, // Cleared on PAUSE/MEAL/OUT. If READY, it's null until they pick a job.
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
