import type { Request, Response } from 'express';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { Timepunch } from '../models/timepunch.model.js';
import { Job } from '../models/job.model.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { TaskLibrary } from '../models/taskLibrary.model.js';
import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import { User } from '../models/user.model.js';
import { JobTasks, getTaskEmployeesList } from '../models/jobTasks.model.js';
import { generateJobReportPDF } from '../services/pdfReportService.js';
import { generateJobReportExcel } from '../services/excelReportService.js';
import { getFullImageUrl } from '../utils/image.utils.js';

export const getJobsReportList = async (req: Request, res: Response): Promise<void> => {
  try {
    const { startDate, endDate, status, category } = req.query;

    const match: any = {
      status: { $ne: 'deleted' }
    };

    if (startDate && endDate) {
      const start = new Date(startDate as string);
      start.setHours(0, 0, 0, 0);
      const end = new Date(endDate as string);
      end.setHours(23, 59, 59, 999);

      match.$or = [
        { createdAt: { $gte: start, $lte: end } },
        { completedAt: { $gte: start, $lte: end } }
      ];
    }

    if (status && status !== 'All') {
      match.status = (status as string).toLowerCase();
    }

    if (category && category !== 'All') {
      match.category = (category as string).toLowerCase().replace(' ', '_');
    }

    const jobsList = await Job.aggregate([
      { $match: match },
      {
        $lookup: {
          from: 'jobtimelogs',
          localField: '_id',
          foreignField: 'jobId',
          as: 'jobLogs'
        }
      },
      {
        $lookup: {
          from: 'tasktimelogs',
          localField: '_id',
          foreignField: 'jobId',
          as: 'taskLogs'
        }
      },
      {
        $addFields: {
          totalTasksCount: { $size: { $ifNull: ['$tasks', []] } },
          totalJobTime: {
            $sum: {
              $map: {
                input: '$jobLogs',
                as: 'log',
                in: { $ifNull: ['$$log.editedDurationMinutes', '$$log.durationMinutes'] }
              }
            }
          },
          totalTaskTime: {
            $sum: {
              $map: {
                input: '$taskLogs',
                as: 'log',
                in: { $ifNull: ['$$log.editedDurationMinutes', '$$log.durationMinutes'] }
              }
            }
          },
          uniqueEmployees: {
            $setUnion: [
              { $map: { input: '$jobLogs', as: 'jl', in: '$$jl.userId' } },
              { $map: { input: '$taskLogs', as: 'tl', in: '$$tl.userId' } }
            ]
          }
        }
      },
      {
        $addFields: {
          employeesWorked: { $size: { $ifNull: ['$uniqueEmployees', []] } }
        }
      },
      {
        $project: {
          jobLogs: 0,
          taskLogs: 0,
          uniqueEmployees: 0,
          tasks: 0
        }
      },
      { $sort: { createdAt: -1 } }
    ]);

    res.status(200).json({ success: true, data: jobsList });
  } catch (error) {
    console.error('Error generating jobs list:', error);
    res.status(500).json({ success: false, message: 'Internal server error generating jobs report list' });
  }
};

export const getEmployeeReport = async (req: Request, res: Response): Promise<void> => {
  try {
    const { startDate, endDate, userId } = req.query;

    const start = new Date(startDate as string);
    start.setHours(0, 0, 0, 0);

    const end = new Date(endDate as string);
    end.setHours(23, 59, 59, 999);

    const match: any = {
      startedAt: { $gte: start, $lte: end }
    };

    if (userId) {
      match.userId = new mongoose.Types.ObjectId(userId as string);
    }

    const jobTimeLogsAgg = await JobTimeLog.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$userId',
          totalJobMinutes: { $sum: { $ifNull: ['$editedDurationMinutes', '$durationMinutes'] } },
        }
      },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'user'
        }
      },
      { $unwind: '$user' }
    ]);

    const rawJobTimeLogs = await JobTimeLog.find(match).populate('jobId');

    const rawTimepunches = await Timepunch.aggregate([
      {
        $match: {
          punchedAt: { $gte: start, $lte: end },
          ...(userId ? { userId: new mongoose.Types.ObjectId(userId as string) } : {})
        }
      },
      { $sort: { userId: 1, punchedAt: 1 } }
    ]);

    const previousPunches = await Timepunch.aggregate([
      {
        $match: {
          punchedAt: { $lt: start },
          ...(userId ? { userId: new mongoose.Types.ObjectId(userId as string) } : {})
        }
      },
      { $sort: { punchedAt: -1 } },
      {
        $group: {
          _id: "$userId",
          doc: { $first: "$$ROOT" }
        }
      }
    ]);

    const prevPunchMap = new Map();
    previousPunches.forEach(p => prevPunchMap.set(p._id.toString(), p.doc));

    const timepunches = [];
    const userIdsWithPunches = new Set<string>();
    rawTimepunches.forEach(p => userIdsWithPunches.add(p.userId.toString()));
    previousPunches.forEach(p => userIdsWithPunches.add(p._id.toString()));

    for (const uid of userIdsWithPunches) {
      const prev = prevPunchMap.get(uid);
      if (prev && prev.punchType !== 'out') {
        timepunches.push({
          ...prev,
          punchedAt: start
        });
      }
    }
    timepunches.push(...rawTimepunches);

    timepunches.sort((a, b) => {
      const uA = a.userId.toString();
      const uB = b.userId.toString();
      if (uA !== uB) return uA.localeCompare(uB);
      const timeA = new Date(a.editedPunchedAt || a.punchedAt).getTime();
      const timeB = new Date(b.editedPunchedAt || b.punchedAt).getTime();
      return timeA - timeB;
    });

    const rawTaskLogs = await TaskTimeLog.find(match)
      .populate('taskId', 'name category estimatedMinutes')
      .populate('jobId', 'jobNumber category');

    const jobIds = [...new Set(rawJobTimeLogs.filter(log => log.jobId).map(log => (log.jobId as any)._id.toString()))];
    const taskStatusesDocs = await JobTasks.find({ jobId: { $in: jobIds } });

    const taskStatuses = taskStatusesDocs.map(doc => {
      const obj = doc.toObject() as any;
      if (obj.tasks) {
        obj.tasks = obj.tasks.map((t: any) => {
          const assigned = getTaskEmployeesList(t);
          return {
            ...t,
            taskImage: getFullImageUrl(req, t.taskImage),
            employees: assigned.map((e: any) => ({
              ...e,
              taskImage: getFullImageUrl(req, e.taskImage)
            }))
          };
        });
      }
      return obj;
    });

    res.status(200).json({ success: true, report: jobTimeLogsAgg, rawJobLogs: rawJobTimeLogs, rawTaskLogs, taskStatuses, timepunches });
  } catch (error) {
    console.error('Error generating employee report:', error);
    res.status(500).json({ success: false, message: 'Internal server error generating employee report' });
  }
};

export const getJobReportData = async (req: Request, jobId: string, startDateStr?: string, endDateStr?: string) => {
  const job = await Job.findById(jobId);
  if (!job) return null;

  const jobTasksDoc = await JobTasks.findOne({ jobId })
    .populate('tasks.taskId')
    .populate('tasks.employees.employeeId', 'name email')
    .lean();

  let dateMatch = {};
  if (startDateStr && endDateStr) {
    const start = new Date(startDateStr);
    start.setHours(0, 0, 0, 0);
    const end = new Date(endDateStr);
    end.setHours(23, 59, 59, 999);
    dateMatch = {
      startedAt: { $gte: start, $lte: end }
    };
  }

  // Aggregate JobTimeLog per employee
  const jobLogsAgg = await JobTimeLog.aggregate([
    { $match: { jobId: new mongoose.Types.ObjectId(jobId as string), ...dateMatch } },
    {
      $group: {
        _id: '$userId',
        totalJobTime: { $sum: { $ifNull: ['$editedDurationMinutes', '$durationMinutes'] } },
        logs: { $push: '$$ROOT' }
      }
    }
  ]);

  // Aggregate TaskTimeLog per employee AND per task
  const taskLogsAgg = await TaskTimeLog.aggregate([
    { $match: { jobId: new mongoose.Types.ObjectId(jobId as string), ...dateMatch } },
    {
      $group: {
        _id: { userId: '$userId', taskId: '$taskId' },
        totalTaskTime: { $sum: { $ifNull: ['$editedDurationMinutes', '$durationMinutes'] } },
        logs: { $push: '$$ROOT' }
      }
    }
  ]);

  // Format employee breakdown
  const employeeMap = new Map();

  for (const log of jobLogsAgg) {
    let jobStart = null;
    let jobEnd = null;
    for (const rawLog of log.logs) {
      const startedAtVal = rawLog.editedStartedAt ? new Date(rawLog.editedStartedAt) : new Date(rawLog.startedAt);
      const endedAtVal = rawLog.editedEndedAt ? new Date(rawLog.editedEndedAt) : (rawLog.endedAt ? new Date(rawLog.endedAt) : new Date());
      if (!jobStart || startedAtVal < jobStart) jobStart = startedAtVal;
      if (!jobEnd || endedAtVal > jobEnd) jobEnd = endedAtVal;
    }

    employeeMap.set(log._id.toString(), {
      userId: log._id.toString(),
      totalJobTime: log.totalJobTime,
      totalTaskTime: 0,
      tasksWorked: 0,
      jobStart,
      jobEnd,
      pauseTime: 0,
      mealTime: 0,
      standbyTime: 0
    });
  }

  for (const log of taskLogsAgg) {
    const uId = log._id.userId.toString();
    if (!employeeMap.has(uId)) {
      employeeMap.set(uId, { userId: uId, totalJobTime: 0, totalTaskTime: 0, tasksWorked: 0 });
    }
    const emp = employeeMap.get(uId);
    emp.totalTaskTime += log.totalTaskTime;
    emp.tasksWorked += 1;
  }

  // Populate user names
  const userIds = Array.from(employeeMap.keys());
  const users = await mongoose.model('User').find({ _id: { $in: userIds } }).select('name');
  const userDict: Record<string, string> = {};
  users.forEach(u => userDict[u._id.toString()] = u.name);

  // Initialize completedTasks set for each employee
  for (const emp of employeeMap.values()) {
    emp.completedTasks = new Set();
  }

  // Format Task Breakdown
  const rawTaskItems = (jobTasksDoc as any)?.tasks || [];
  const uniqueTaskItemsMap = new Map<string, any>();
  rawTaskItems.forEach((ti: any) => {
    const tId = (ti.taskId?._id || ti.taskId)?.toString();
    if (!tId) return;
    if (!uniqueTaskItemsMap.has(tId)) {
      uniqueTaskItemsMap.set(tId, { ...ti });
    } else {
      const existing = uniqueTaskItemsMap.get(tId);
      const existingAssigned = getTaskEmployeesList(existing);
      const tiAssigned = getTaskEmployeesList(ti);
      const mergedEmployees = [...existingAssigned, ...tiAssigned];
      existing.employees = mergedEmployees;
      if (ti.status === 'completed') existing.status = 'completed';
      if (!existing.taskImage && ti.taskImage) existing.taskImage = ti.taskImage;
    }
  });
  const taskItems = Array.from(uniqueTaskItemsMap.values());
  let completedTasksCount = 0;
  let totalEstimated = 0;

  const resolvedTasks = await Promise.all(taskItems.map(async (tItem: any) => {
    let task = tItem.taskId;
    const tId = (task?._id || task || tItem._id)?.toString();
    if (!tId) return null;

    let taskName = task?.name;
    let estimatedMinutes = task?.estimatedMinutes || 0;

    if (!taskName) {
      try {
        const dbTask = await TaskLibrary.findById(tId).lean();
        if (dbTask) {
          taskName = dbTask.name;
          estimatedMinutes = dbTask.estimatedMinutes || 0;
        }
      } catch (err) {
        // ignore
      }
    }

    if (!taskName) {
      taskName = 'Task';
    }

    totalEstimated += estimatedMinutes;

    const specificTaskLogs = taskLogsAgg.filter(tl => tl._id.taskId.toString() === tId);
    let actualMins = 0;
    const assignedEmployees = new Set();
    const labor: any[] = [];

    const assignedList = getTaskEmployeesList(tItem);
    const employeeDetails: any[] = [];

    assignedList.forEach((e: any) => {
      const empId = (e.employeeId?._id || e.employeeId)?.toString();
      const name = e.employeeId?.name || (empId ? userDict[empId] : null) || (typeof e.employeeId === 'string' ? userDict[e.employeeId] : null) || 'Unknown';
      if (name && name !== 'Unknown') assignedEmployees.add(name);

      employeeDetails.push({
        employeeId: empId,
        employeeName: name,
        status: e.status || 'pending',
        taskImage: e.taskImage ? getFullImageUrl(req, e.taskImage) : null
      });
    });

    let hasActive = false;

    for (const stl of specificTaskLogs) {
      actualMins += stl.totalTaskTime;
      const uId = stl._id.userId.toString();
      const uName = userDict[uId] || 'Unknown';
      assignedEmployees.add(uName);

      if (!employeeDetails.some(ed => ed.employeeId === uId)) {
        employeeDetails.push({
          employeeId: uId,
          employeeName: uName,
          status: 'completed',
          taskImage: null
        });
      }

      for (const rawLog of stl.logs) {
        labor.push({
          employeeName: uName,
          startTime: rawLog.editedStartedAt || rawLog.startedAt,
          endTime: rawLog.editedEndedAt || rawLog.endedAt,
          duration: rawLog.editedDurationMinutes !== undefined ? rawLog.editedDurationMinutes : rawLog.durationMinutes,
          isEdited: rawLog.isEdited || false,
          editHistory: rawLog.editHistory || [],
          _id: rawLog._id
        });
        if (!rawLog.endedAt) {
          hasActive = true;
        }
      }
    }

    const allCompleted = assignedList.length > 0 && assignedList.every((e: any) => e.status === 'completed');
    const anyInProgress = assignedList.some((e: any) => e.status === 'in_progress' || e.status === 'in-progress');
    const anyPaused = assignedList.some((e: any) => e.status === 'paused');

    let taskStatus = allCompleted ? 'completed' : anyInProgress ? 'in_progress' : anyPaused ? 'paused' : (tItem.status || 'pending');
    if (job.status === 'completed') {
      taskStatus = 'completed';
    } else if (hasActive) {
      taskStatus = 'active';
    }

    if (taskStatus === 'completed') {
      completedTasksCount++;
      for (const stl of specificTaskLogs) {
        const uId = stl._id.userId.toString();
        const emp = employeeMap.get(uId);
        if (emp) emp.completedTasks.add(taskName);
      }
    }

    const firstImage = assignedList.find((e: any) => e.taskImage)?.taskImage || tItem.taskImage || null;

    return {
      taskId: tId,
      taskName,
      estimatedMinutes,
      actualMinutes: actualMins,
      status: taskStatus,
      taskImage: getFullImageUrl(req, firstImage),
      employeeDetails,
      assignedEmployees: Array.from(assignedEmployees),
      labor: labor.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
    };
  }));

  const taskBreakdown = resolvedTasks.filter(Boolean);

  let overallJobTime = 0;
  let overallTaskTime = 0;
  const employeeBreakdown = Array.from(employeeMap.values()).map(emp => {
    overallJobTime += emp.totalJobTime;
    overallTaskTime += emp.totalTaskTime;
    return {
      ...emp,
      employeeName: userDict[emp.userId] || 'Unknown',
      completedTasks: Array.from(emp.completedTasks)
    };
  });

  // Compute contribution % based on tasks completed
  let totalEmployeeCompletedTasks = 0;
  employeeBreakdown.forEach(emp => {
    totalEmployeeCompletedTasks += emp.completedTasks.length;
  });

  employeeBreakdown.forEach(emp => {
    emp.contributionPercent = totalEmployeeCompletedTasks > 0 ? ((emp.completedTasks.length / totalEmployeeCompletedTasks) * 100).toFixed(1) : 0;
  });

  const activeUserIds = Array.from(employeeMap.keys()).map(id => new mongoose.Types.ObjectId(id));
  if (activeUserIds.length > 0) {
    const allPunches = await Timepunch.find({ userId: { $in: activeUserIds } }).sort({ userId: 1, punchedAt: 1 });
    const userPunchesMap = new Map();
    allPunches.forEach(p => {
      const uid = p.userId.toString();
      if (!userPunchesMap.has(uid)) userPunchesMap.set(uid, []);
      userPunchesMap.get(uid).push(p);
    });

    const allJobLogs = await JobTimeLog.find({ userId: { $in: activeUserIds } });

    employeeBreakdown.forEach(emp => {
      if (!emp.jobStart || !emp.jobEnd) return;
      const punches = userPunchesMap.get(emp.userId) || [];

      let currentPause = 0;
      let currentMeal = 0;
      let currentReady = 0;

      for (let i = 0; i < punches.length; i++) {
        const startPunch = punches[i];
        let endPunchDate = new Date();
        if (i < punches.length - 1) {
          endPunchDate = new Date(punches[i + 1].editedPunchedAt || punches[i + 1].punchedAt);
        } else if (startPunch.punchType === 'out') {
          endPunchDate = new Date(startPunch.editedPunchedAt || startPunch.punchedAt);
        }

        let pStart = new Date(startPunch.editedPunchedAt || startPunch.punchedAt);
        let pEnd = new Date(endPunchDate);

        if (pEnd < emp.jobStart || pStart > emp.jobEnd) continue;

        if (pStart < emp.jobStart) pStart = emp.jobStart;
        if (pEnd > emp.jobEnd) pEnd = emp.jobEnd;

        const durationMins = (pEnd.getTime() - pStart.getTime()) / 60000;

        if (startPunch.punchType === 'pause') {
          currentPause += durationMins;
        } else if (startPunch.punchType === 'meal') {
          currentMeal += durationMins;
        } else if (startPunch.punchType === 'ready') {
          currentReady += durationMins;
        }
      }

      emp.pauseTime = Math.round(currentPause);
      emp.mealTime = Math.round(currentMeal);

      const userJobLogs = allJobLogs.filter(jl => jl.userId.toString() === emp.userId);
      let anyJobMinutesInWindow = 0;
      userJobLogs.forEach(jl => {
        let jlStart = jl.editedStartedAt ? new Date(jl.editedStartedAt) : new Date(jl.startedAt);
        let jlEnd = jl.editedEndedAt ? new Date(jl.editedEndedAt) : (jl.endedAt ? new Date(jl.endedAt) : new Date());

        if (jlEnd > emp.jobStart && jlStart < emp.jobEnd) {
          if (jlStart < emp.jobStart) jlStart = emp.jobStart;
          if (jlEnd > emp.jobEnd) jlEnd = emp.jobEnd;
          anyJobMinutesInWindow += (jlEnd.getTime() - jlStart.getTime()) / 60000;
        }
      });

      let standby = Math.round(currentReady - anyJobMinutesInWindow);
      if (standby < 0) standby = 0;
      emp.standbyTime = standby;
    });
  }

  const efficiency = (overallActual: any) => {
    if (overallActual === 0 || totalEstimated === 0) return 'N/A';
    return ((totalEstimated / overallActual) * 100).toFixed(1);
  };

  const summary = {
    totalJobTime: overallJobTime,
    totalTaskTime: overallTaskTime,
    totalEmployees: employeeBreakdown.length,
    totalTasks: taskBreakdown.length,
    completedTasks: completedTasksCount,
    averageTaskDuration: taskBreakdown.length > 0 ? Math.round(overallTaskTime / taskBreakdown.length) : 0,
    jobEfficiency: efficiency(overallTaskTime)
  };

  return { jobDetails: job, summary, employeeBreakdown, taskBreakdown };
};

export const getJobReport = async (req: Request, res: Response): Promise<void> => {
  try {
    const { jobId } = req.params;
    const { startDate, endDate } = req.query;

    const data = await getJobReportData(req, jobId as string, startDate as string, endDate as string);
    if (!data) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }

    res.status(200).json({ success: true, ...data });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error generating job report' });
  }
};

export const exportJobReportPDF = async (req: Request, res: Response): Promise<void> => {
  try {
    const { jobId } = req.params;
    const { startDate, endDate } = req.query;

    const data = await getJobReportData(req, jobId as string, startDate as string, endDate as string);
    if (!data) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }

    const managerName = req.user?.name || 'Manager';
    const reportPeriod = {
      startDate: startDate as string,
      endDate: endDate as string
    };

    const doc = await generateJobReportPDF(data, managerName, reportPeriod);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="job-report-${data.jobDetails.jobNumber}.pdf"`);

    doc.pipe(res);
    doc.end();
  } catch (error) {
    console.error('Error in exportJobReportPDF:', error);
    res.status(500).json({ success: false, message: 'Internal server error generating PDF' });
  }
};

export const exportJobReportExcel = async (req: Request, res: Response): Promise<void> => {
  try {
    const { jobId } = req.params;
    const { startDate, endDate } = req.query;

    const data = await getJobReportData(req, jobId as string, startDate as string, endDate as string);
    if (!data) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }

    const managerName = req.user?.name || 'Manager';
    const reportPeriod = {
      startDate: startDate as string,
      endDate: endDate as string
    };

    const workbook = await generateJobReportExcel(data, managerName, reportPeriod);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="job-report-${data.jobDetails.jobNumber}.xlsx"`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Error in exportJobReportExcel:', error);
    res.status(500).json({ success: false, message: 'Internal server error generating Excel file' });
  }
};
