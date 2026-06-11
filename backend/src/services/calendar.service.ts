import mongoose from 'mongoose';
import { User, Roles } from '../models/user.model.js';
import { Timepunch, PunchType } from '../models/timepunch.model.js';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { getEmployeeStatus } from './redis.service.js';

export interface CalendarSegment {
  type: 'work' | 'pause' | 'meal' | 'out' | 'absent';
  startTime: string;
  endTime: string | null; // null if currently active
  jobId?: string;
  jobNumber?: string;
  jobCategory?: string;
  taskId?: string;
  taskName?: string;
  isNestedTask?: boolean;
}

export interface EmployeeCalendarDay {
  employeeId: string;
  employeeName: string;
  currentStatus?: any;
  segments: CalendarSegment[];
}

export const getCalendarDayView = async (date: Date): Promise<EmployeeCalendarDay[]> => {
  const startOfDay = new Date(date);
  startOfDay.setHours(0, 0, 0, 0);

  const endOfDay = new Date(date);
  endOfDay.setHours(23, 59, 59, 999);

  // 1. Fetch all employees
  const employees = await User.find({ role: Roles.EMPLOYEE, isActive: true }).select('name').sort({ name: 1 });

  // 2. Fetch all punches for the day
  const punches = await Timepunch.find({
    punchedAt: { $gte: startOfDay, $lte: endOfDay }
  }).sort({ userId: 1, punchedAt: 1 });

  // 3. Fetch Job Logs for the day (Populated with Job info)
  const jobLogs = await JobTimeLog.find({
    startedAt: { $lte: endOfDay },
    $or: [
      { endedAt: { $gte: startOfDay } },
      { endedAt: { $exists: false } },
      { endedAt: null }
    ]
  }).populate('jobId', 'jobNumber category');

  // 4. Fetch Task Logs for the day (Populated with Task info)
  const taskLogs = await TaskTimeLog.find({
    startedAt: { $lte: endOfDay },
    $or: [
      { endedAt: { $gte: startOfDay } },
      { endedAt: { $exists: false } },
      { endedAt: null }
    ]
  }).populate('taskId', 'name');

  const result: EmployeeCalendarDay[] = [];

  for (const employee of employees) {
    const employeeIdStr = employee._id.toString();

    const employeePunches = punches.filter(p => p.userId.toString() === employeeIdStr);
    const employeeJobLogs = jobLogs.filter(jl => jl.userId.toString() === employeeIdStr);
    const employeeTaskLogs = taskLogs.filter(tl => tl.userId.toString() === employeeIdStr);

    const segments: CalendarSegment[] = [];

    // Base loop for Work, Pause, Meal, Out blocks
    for (let i = 0; i < employeePunches.length; i++) {
      const punch = employeePunches[i];
      const nextPunch = employeePunches[i + 1];

      if (!punch) break

      let type: CalendarSegment['type'];
      if (punch.punchType === PunchType.READY) type = 'work';
      else if (punch.punchType === PunchType.PAUSE) type = 'pause';
      else if (punch.punchType === PunchType.MEAL) type = 'meal';
      else type = 'out';

      const segmentStart = punch.punchedAt;
      const segmentEnd = nextPunch ? nextPunch.punchedAt : null;

      // If it's a WORK block, we check if there are any Task logs within it
      if (type === 'work') {
        let workCursor = segmentStart.getTime();
        const workEnd = segmentEnd ? segmentEnd.getTime() : new Date().getTime(); // Active punch ends at "now" for calculation sake

        // Find all task logs that overlap with this work segment, sorted by startedAt
        const overlappingTasks = employeeTaskLogs
          .filter(tl => {
            const tlStart = tl.startedAt.getTime();
            const tlEnd = tl.endedAt ? tl.endedAt.getTime() : new Date().getTime();
            return tlStart < workEnd && tlEnd > workCursor;
          })
          .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());

        for (const task of overlappingTasks) {
          const tStart = Math.max(task.startedAt.getTime(), workCursor);
          const tEnd = task.endedAt ? Math.min(task.endedAt.getTime(), workEnd) : workEnd;

          // If there's a gap before the task, it's just "work" (Standby)
          if (tStart > workCursor) {
            segments.push({
              type: 'work',
              startTime: new Date(workCursor).toISOString(),
              endTime: new Date(tStart).toISOString(),
            });
          }

          // Push the FULL Task segment
          segments.push({
            type: 'work',
            startTime: new Date(tStart).toISOString(),
            endTime: (tEnd === workEnd && !task.endedAt) ? null : new Date(tEnd).toISOString(),
            taskId: task.taskId._id.toString(),
            taskName: (task.taskId as any).name,
            isNestedTask: true,
          });

          workCursor = tEnd;
        }

        // Remaining gap after tasks
        if (workCursor < workEnd) {
          segments.push({
            type: 'work',
            startTime: new Date(workCursor).toISOString(),
            endTime: segmentEnd ? new Date(workEnd).toISOString() : null, // If segmentEnd is null, it's currently active open segment
          });
        }

      } else {
        // Non-work segments just push directly
        segments.push({
          type,
          startTime: segmentStart.toISOString(),
          endTime: segmentEnd ? segmentEnd.toISOString() : null,
        });
      }
    }

    // If an employee has no segments for the day, they are absent. 
    // EXCEPT if we are querying today and they haven't punched in yet. Technically they are 'absent' until they punch.
    // For simplicity, we just won't show anything, or we can insert an 'absent' segment.
    if (segments.length === 0) {
      // It's cleaner to let the frontend render a grey/purple blank row.
    }

    const currentStatus = await getEmployeeStatus(employeeIdStr);

    result.push({
      employeeId: employeeIdStr,
      employeeName: employee.name,
      currentStatus,
      segments
    });
  }

  return result;
};
