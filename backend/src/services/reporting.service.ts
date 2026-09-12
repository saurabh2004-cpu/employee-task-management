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

export interface IDayBreakdown {
  date: string;
  dayName: string;
  workMinutes: number;
  productiveMinutes: number;
  taskMinutes: number;
  pauseMinutes: number;
  mealMinutes: number;
  standbyMinutes: number;
  jobsWorked: number;
  tasksCompleted: number;
}

export interface IJobWorkedDetail {
  jobId: string;
  jobNumber: string;
  category?: string;
  minutes: number;
}

export interface IRangeSummary {
  startDate: string;
  endDate: string;
  workMinutes: number;
  pauseMinutes: number;
  mealMinutes: number;
  standbyMinutes: number;
  productiveMinutes: number;
  taskMinutes: number;
  jobsWorked: number;
  tasksCompleted: number;
  dailyBreakdown: IDayBreakdown[];
  jobsWorkedDetails: IJobWorkedDetail[];
}

export const calculateRangePunchSummary = async (
  userId: string,
  startDate: Date,
  endDate: Date
): Promise<IRangeSummary> => {
  const start = new Date(startDate);
  start.setHours(0, 0, 0, 0);
  const end = new Date(endDate);
  end.setHours(23, 59, 59, 999);

  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dailyBreakdown: IDayBreakdown[] = [];

  const currentDay = new Date(start);
  while (currentDay <= end) {
    const daySummary = await calculateDailyPunchSummary(userId, new Date(currentDay));
    const yyyy = currentDay.getFullYear();
    const mm = String(currentDay.getMonth() + 1).padStart(2, '0');
    const dd = String(currentDay.getDate()).padStart(2, '0');
    const dateStr = `${yyyy}-${mm}-${dd}`;
    const dayName = dayNames[currentDay.getDay()] || 'Day';

    dailyBreakdown.push({
      date: dateStr,
      dayName,
      workMinutes: daySummary.workMinutes,
      productiveMinutes: daySummary.productiveMinutes,
      taskMinutes: daySummary.taskMinutes,
      pauseMinutes: daySummary.pauseMinutes,
      mealMinutes: daySummary.mealMinutes,
      standbyMinutes: daySummary.standbyMinutes,
      jobsWorked: daySummary.jobsWorked,
      tasksCompleted: daySummary.tasksCompleted
    });

    currentDay.setDate(currentDay.getDate() + 1);
  }

  const workMinutes = dailyBreakdown.reduce((sum, d) => sum + d.workMinutes, 0);
  const pauseMinutes = dailyBreakdown.reduce((sum, d) => sum + d.pauseMinutes, 0);
  const mealMinutes = dailyBreakdown.reduce((sum, d) => sum + d.mealMinutes, 0);
  const productiveMinutes = dailyBreakdown.reduce((sum, d) => sum + d.productiveMinutes, 0);
  const taskMinutes = dailyBreakdown.reduce((sum, d) => sum + d.taskMinutes, 0);
  const standbyMinutes = Math.max(0, workMinutes - productiveMinutes);

  // Fetch unique jobs worked during the range
  const rangeJobLogs = await JobTimeLog.find({
    userId: new mongoose.Types.ObjectId(userId),
    $or: [
      { startedAt: { $gte: start, $lte: end } },
      { editedStartedAt: { $gte: start, $lte: end } }
    ]
  }).populate('jobId', 'jobNumber category');

  const rangeTaskLogs = await TaskTimeLog.find({
    userId: new mongoose.Types.ObjectId(userId),
    $or: [
      { startedAt: { $gte: start, $lte: end } },
      { editedStartedAt: { $gte: start, $lte: end } }
    ]
  });

  const uniqueJobIds = new Set<string>();
  const jobsMap = new Map<string, IJobWorkedDetail>();

  rangeJobLogs.forEach((log: any) => {
    if (!log.jobId) return;
    const jId = (log.jobId._id || log.jobId).toString();
    uniqueJobIds.add(jId);
    let dur = log.editedDurationMinutes !== undefined ? log.editedDurationMinutes : (log.durationMinutes || 0);
    if (!log.endedAt && !log.editedEndedAt) {
      const now = new Date();
      const endTime = now < end ? now : end;
      const startVal = log.editedStartedAt ? new Date(log.editedStartedAt) : new Date(log.startedAt);
      dur = Math.max(0, (endTime.getTime() - startVal.getTime()) / 60000);
    }

    if (!jobsMap.has(jId)) {
      jobsMap.set(jId, {
        jobId: jId,
        jobNumber: log.jobId.jobNumber || 'Unknown Job',
        category: log.jobId.category,
        minutes: Math.round(dur)
      });
    } else {
      const existing = jobsMap.get(jId)!;
      existing.minutes += Math.round(dur);
    }
  });

  const uniqueTaskIds = new Set<string>();
  rangeTaskLogs.forEach((log: any) => {
    if (log.taskId) {
      uniqueTaskIds.add((log.taskId._id || log.taskId).toString());
    }
  });

  const jobsWorkedDetails = Array.from(jobsMap.values()).sort((a, b) => b.minutes - a.minutes);

  const yyyyStart = start.getFullYear();
  const mmStart = String(start.getMonth() + 1).padStart(2, '0');
  const ddStart = String(start.getDate()).padStart(2, '0');
  const yyyyEnd = end.getFullYear();
  const mmEnd = String(end.getMonth() + 1).padStart(2, '0');
  const ddEnd = String(end.getDate()).padStart(2, '0');

  return {
    startDate: `${yyyyStart}-${mmStart}-${ddStart}`,
    endDate: `${yyyyEnd}-${mmEnd}-${ddEnd}`,
    workMinutes,
    pauseMinutes,
    mealMinutes,
    standbyMinutes,
    productiveMinutes,
    taskMinutes,
    jobsWorked: uniqueJobIds.size,
    tasksCompleted: uniqueTaskIds.size,
    dailyBreakdown,
    jobsWorkedDetails
  };
};
