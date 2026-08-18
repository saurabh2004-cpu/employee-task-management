import mongoose from 'mongoose';
import { Timepunch, PunchType } from '../models/timepunch.model.js';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';

export const calculateDailyPunchSummary = async (userId: string, date: Date = new Date()) => {
  const startOfDay = new Date(date);
  startOfDay.setHours(0, 0, 0, 0);

  const endOfDay = new Date(date);
  endOfDay.setHours(23, 59, 59, 999);

  // 1. Query timepunches for the day
  const rawPunches = await Timepunch.find({
    userId: new mongoose.Types.ObjectId(userId),
    punchedAt: { $gte: startOfDay, $lte: endOfDay }
  }).sort({ punchedAt: 1 });

  const prevPunch = await Timepunch.findOne({
    userId: new mongoose.Types.ObjectId(userId),
    punchedAt: { $lt: startOfDay }
  }).sort({ punchedAt: -1 });

  const punches = [];
  if (prevPunch && prevPunch.punchType !== PunchType.OUT) {
    punches.push({
      ...prevPunch.toObject(),
      punchedAt: startOfDay,
      editedPunchedAt: startOfDay
    } as any);
  }
  punches.push(...rawPunches);

  let workMinutes = 0;
  let pauseMinutes = 0;
  let mealMinutes = 0;

  // 2. Iterate through pairs and calculate segments
  for (let i = 0; i < punches.length - 1; i++) {
    const currentPunch = punches[i];
    const nextPunch = punches[i + 1];

    if (!nextPunch || !currentPunch) break;

    const punchTime = currentPunch.editedPunchedAt ? new Date(currentPunch.editedPunchedAt) : new Date(currentPunch.punchedAt);
    const nextPunchTime = nextPunch.editedPunchedAt ? new Date(nextPunch.editedPunchedAt) : new Date(nextPunch.punchedAt);

    const duration = (nextPunchTime.getTime() - punchTime.getTime()) / 60000;

    if (currentPunch.punchType === PunchType.READY) {
      if ([PunchType.PAUSE, PunchType.MEAL, PunchType.OUT].includes(nextPunch.punchType as PunchType)) {
        workMinutes += duration;
      }
    } else if (currentPunch.punchType === PunchType.PAUSE) {
      if ([PunchType.READY, PunchType.OUT].includes(nextPunch.punchType as PunchType)) {
        pauseMinutes += duration;
      }
    } else if (currentPunch.punchType === PunchType.MEAL) {
      if ([PunchType.READY, PunchType.OUT].includes(nextPunch.punchType as PunchType)) {
        mealMinutes += duration;
      }
    }
  }

  // Handle active punch (if last punch is READY/PAUSE/MEAL and user is still punched in today)
  if (punches.length > 0) {
    const lastPunch = punches[punches.length - 1];

    if (!lastPunch) return {
      workMinutes: 0,
      pauseMinutes: 0,
      mealMinutes: 0,
      standbyMinutes: 0,
      productiveMinutes: 0,
      taskMinutes: 0,
      jobsWorked: 0,
      tasksCompleted: 0
    };

    if (lastPunch.punchType !== PunchType.OUT) {
      const now = new Date();
      // Only count active duration up to right now if today is the queried date, 
      // or up to endOfDay if we are querying a past date.
      const endTime = now < endOfDay ? now : endOfDay;
      const punchTime = lastPunch.editedPunchedAt ? new Date(lastPunch.editedPunchedAt) : new Date(lastPunch.punchedAt);
      const duration = (endTime.getTime() - punchTime.getTime()) / 60000;

      if (lastPunch.punchType === PunchType.READY) {
        workMinutes += duration;
      } else if (lastPunch.punchType === PunchType.PAUSE) {
        pauseMinutes += duration;
      } else if (lastPunch.punchType === PunchType.MEAL) {
        mealMinutes += duration;
      }
    }
  }

  // 3. Query JobTimeLog & TaskTimeLog for productive metrics
  const jobLogs = await JobTimeLog.find({
    userId: new mongoose.Types.ObjectId(userId),
    $or: [
      { startedAt: { $gte: startOfDay, $lte: endOfDay } },
      { editedStartedAt: { $gte: startOfDay, $lte: endOfDay } }
    ]
  });

  const taskLogs = await TaskTimeLog.find({
    userId: new mongoose.Types.ObjectId(userId),
    $or: [
      { startedAt: { $gte: startOfDay, $lte: endOfDay } },
      { editedStartedAt: { $gte: startOfDay, $lte: endOfDay } }
    ]
  });

  let productiveMinutes = 0;
  let taskMinutes = 0;
  const uniqueJobs = new Set<string>();
  const uniqueTasks = new Set<string>();

  jobLogs.forEach(log => {
    uniqueJobs.add(log.jobId.toString());
    let duration = log.editedDurationMinutes !== undefined ? log.editedDurationMinutes : (log.durationMinutes || 0);
    if (!log.endedAt && !log.editedEndedAt) {
      const now = new Date();
      const endTime = now < endOfDay ? now : endOfDay;
      const startVal = log.editedStartedAt ? new Date(log.editedStartedAt) : new Date(log.startedAt);
      duration = (endTime.getTime() - startVal.getTime()) / 60000;
    }
    productiveMinutes += duration;
  });

  taskLogs.forEach(log => {
    uniqueTasks.add(log.taskId.toString());
    let duration = log.editedDurationMinutes !== undefined ? log.editedDurationMinutes : (log.durationMinutes || 0);
    if (!log.endedAt && !log.editedEndedAt) {
      const now = new Date();
      const endTime = now < endOfDay ? now : endOfDay;
      const startVal = log.editedStartedAt ? new Date(log.editedStartedAt) : new Date(log.startedAt);
      duration = (endTime.getTime() - startVal.getTime()) / 60000;
    }
    taskMinutes += duration;
  });

  // 4. Standby is calculated as total work time minus productive job time. 
  // Floor it at 0 to avoid negative standby due to overlapping manual job entry overrides
  let standbyMinutes = workMinutes - productiveMinutes;
  if (standbyMinutes < 0) standbyMinutes = 0;

  return {
    workMinutes: Math.round(workMinutes),
    pauseMinutes: Math.round(pauseMinutes),
    mealMinutes: Math.round(mealMinutes),
    standbyMinutes: Math.round(standbyMinutes),
    productiveMinutes: Math.round(productiveMinutes),
    taskMinutes: Math.round(taskMinutes),
    jobsWorked: uniqueJobs.size,
    tasksCompleted: uniqueTasks.size
  };
};
