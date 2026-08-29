import mongoose from 'mongoose';
import { User, Roles } from '../models/user.model.js';
import { Timepunch, PunchType } from '../models/timepunch.model.js';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { getEmployeeStatus } from './redis.service.js';

export interface CalendarSegment {
  type: 'work' | 'pause' | 'meal' | 'other' | 'domenica' | 'out' | 'absent';
  startTime: string;
  endTime: string | null; // null if currently active
  jobId?: string;
  jobNumber?: string;
  jobCategory?: string;
  trailerBrand?: string;
  customerName?: string;
  taskId?: string;
  taskName?: string;
  isNestedTask?: boolean;
}

export interface EmployeeCalendarDay {
  employeeId: string;
  employeeName: string;
  employeeNumber?: string;
  role?: string;
  currentStatus?: any;
  segments: CalendarSegment[];
}

export const getCalendarTimeline = async (startDate: Date, endDate: Date, calendarType?: string): Promise<EmployeeCalendarDay[]> => {
  const startBoundary = new Date(startDate);
  startBoundary.setHours(0, 0, 0, 0);

  const endBoundary = new Date(endDate);
  endBoundary.setHours(23, 59, 59, 999);

  // 1. Fetch employees filtered by calendarType if provided ('office' | 'garage')
  let empQuery: any;
  if (calendarType === 'office' || calendarType === Roles.EMPLOYEE_OFFICE) {
    empQuery = { role: { $in: [Roles.EMPLOYEE_OFFICE, Roles.EMPLOYEE_MANAGER] }, isActive: true };
  } else if (calendarType === 'garage' || calendarType === Roles.EMPLOYEE_GARAGE) {
    empQuery = { role: { $in: [Roles.EMPLOYEE_GARAGE, Roles.EMPLOYEE_MANAGER] }, isActive: true };
  } else {
    empQuery = { role: { $in: [Roles.EMPLOYEE_OFFICE, Roles.EMPLOYEE_GARAGE, Roles.EMPLOYEE_MANAGER, 'employee_manager', 'employee'] }, isActive: true };
  }
  const employees = await User.find(empQuery).select('name employeeNumber role').sort({ name: 1 });

  // 2. Fetch all punches for the day
  const punches = await Timepunch.find({
    punchedAt: { $gte: startBoundary, $lte: endBoundary }
  }).sort({ userId: 1, punchedAt: 1 });

  // 2.5 Fetch the last punch before startBoundary to handle overnight shifts
  const previousPunches = await Timepunch.aggregate([
    { $match: { punchedAt: { $lt: startBoundary } } },
    { $sort: { punchedAt: -1 } },
    {
      $group: {
        _id: "$userId",
        doc: { $first: "$$ROOT" }
      }
    }
  ]);
  const prevPunchMap = new Map();
  previousPunches.forEach(p => {
    prevPunchMap.set(p._id.toString(), p.doc);
  });

  // 3. Fetch Job Logs for the day (Populated with Job info)
  const jobLogs = await JobTimeLog.find({
    startedAt: { $lte: endBoundary },
    $or: [
      { endedAt: { $gte: startBoundary } },
      { endedAt: { $exists: false } },
      { endedAt: null }
    ]
  }).populate('jobId', 'jobNumber category trailerBrand customerName');

  // 4. Fetch Task Logs for the day (Populated with Task info and Job info)
  const taskLogs = await TaskTimeLog.find({
    startedAt: { $lte: endBoundary },
    $or: [
      { endedAt: { $gte: startBoundary } },
      { endedAt: { $exists: false } },
      { endedAt: null }
    ]
  })
    .populate('taskId', 'name')
    .populate('jobId', 'jobNumber category trailerBrand customerName');

  const result: EmployeeCalendarDay[] = [];

  for (const employee of employees) {
    const employeeIdStr = employee._id.toString();

    const rawPunches = punches.filter(p => p.userId.toString() === employeeIdStr);
    const employeeJobLogs = jobLogs.filter(jl => jl.userId.toString() === employeeIdStr);
    const employeeTaskLogs = taskLogs.filter(tl => tl.userId.toString() === employeeIdStr);

    const prevPunch = prevPunchMap.get(employeeIdStr);
    const employeePunches = [];

    // If they were punched in prior to the boundary, insert a pseudo-punch at startBoundary
    if (prevPunch && prevPunch.punchType !== PunchType.OUT) {
      employeePunches.push({
        ...prevPunch,
        punchedAt: startBoundary
      });
    }
    employeePunches.push(...rawPunches);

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
      else if (punch.punchType === PunchType.OTHER) type = 'other';
      else if (punch.punchType === PunchType.DOMENICA) type = 'domenica';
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

          // Prevent negative or zero-duration segments if tasks overlap chaotically
          if (tStart >= tEnd) continue;

          // If there's a gap before the task, it's just "work" (Standby)
          if (tStart > workCursor) {
            segments.push({
              type: 'work',
              startTime: new Date(workCursor).toISOString(),
              endTime: new Date(tStart).toISOString(),
            });
          }

          const popJob = (task as any).jobId;
          const jobNumber = popJob?.jobNumber || null;
          const jobCategory = popJob?.category || null;
          const trailerBrand = popJob?.trailerBrand || null;
          const customerName = popJob?.customerName || null;

          // Push the FULL Task segment
          segments.push({
            type: 'work',
            startTime: new Date(tStart).toISOString(),
            endTime: (tEnd === workEnd && !task.endedAt) ? null : new Date(tEnd).toISOString(),
            taskId: (task.taskId as any)?._id?.toString() || task.taskId?.toString(),
            taskName: (task.taskId as any)?.name || 'Task',
            jobId: popJob?._id?.toString(),
            jobNumber,
            jobCategory,
            trailerBrand,
            customerName,
            isNestedTask: true,
          });

          workCursor = Math.max(workCursor, tEnd);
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
      employeeNumber: (employee as any).employeeNumber || employeeIdStr,
      role: (employee as any).role,
      currentStatus,
      segments
    });
  }

  return result;
};

export const generateICS = async (employeeId: string, startDate: Date, endDate: Date): Promise<string> => {
  const timelineData = await getCalendarTimeline(startDate, endDate);
  const employeeData = timelineData.find(e => e.employeeId === employeeId);

  if (!employeeData) {
    throw new Error('Employee not found or no data available for this range');
  }

  const formatDate = (date: Date) => {
    return date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  };

  const nowString = formatDate(new Date());

  let icsString = `BEGIN:VCALENDAR\r\n`;
  icsString += `VERSION:2.0\r\n`;
  icsString += `PRODID:-//Employee Time Log//EN\r\n`;
  icsString += `CALSCALE:GREGORIAN\r\n`;
  icsString += `METHOD:PUBLISH\r\n`;

  for (const segment of employeeData.segments) {
    if (segment.type === 'work') {
      const startStr = formatDate(new Date(segment.startTime));
      const endStr = formatDate(new Date(segment.endTime || new Date()));

      const summary = segment.taskName ? `Task: ${segment.taskName}` : `Standby Work Segment`;
      const description = segment.jobNumber ? `Working on Job ${segment.jobNumber}` : `No specific job allocated.`;

      icsString += `BEGIN:VEVENT\r\n`;
      icsString += `UID:${startStr}-${segment.taskId || 'standby'}@company.com\r\n`;
      icsString += `DTSTAMP:${nowString}\r\n`;
      icsString += `DTSTART:${startStr}\r\n`;
      icsString += `DTEND:${endStr}\r\n`;
      icsString += `SUMMARY:${summary}\r\n`;
      icsString += `DESCRIPTION:${description}\r\n`;
      icsString += `END:VEVENT\r\n`;
    }
  }

  icsString += `END:VCALENDAR\r\n`;
  return icsString;
};
