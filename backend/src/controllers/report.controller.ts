import type { Request, Response } from 'express';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { Timepunch } from '../models/timepunch.model.js';
import { Job } from '../models/job.model.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { TaskLibrary } from '../models/taskLibrary.model.js';
import mongoose from 'mongoose';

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

      // We filter jobs that were created in this period, OR completed in this period, OR have time logs in this period
      // For simplicity and performance, we'll match jobs created or completed in this period.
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

    // Aggregation pipeline to get jobs with computed metrics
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
          totalJobTime: { $sum: '$jobLogs.durationMinutes' },
          totalTaskTime: { $sum: '$taskLogs.durationMinutes' },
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
          totalJobMinutes: { $sum: '$durationMinutes' },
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

    const rawJobTimeLogs = await JobTimeLog.find(match).populate({ path: 'jobId', populate: { path: 'tasks' } });

    // Very simplified logic for total work time. Real app would calculate segments.
    const timepunches = await Timepunch.aggregate([
      {
        $match: {
          punchedAt: { $gte: start, $lte: end },
          ...(userId ? { userId: new mongoose.Types.ObjectId(userId as string) } : {})
        }
      },
      { $sort: { userId: 1, punchedAt: 1 } },
      // Further grouping and pairing logic would go here
    ]);

    const rawTaskLogs = await TaskTimeLog.find(match);

    res.status(200).json({ success: true, report: jobTimeLogsAgg, rawJobLogs: rawJobTimeLogs, rawTaskLogs, timepunches });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error generating employee report' });
  }
};

export const getJobReport = async (req: Request, res: Response): Promise<void> => {
  try {
    const { jobId } = req.params;

    const job = await Job.findById(jobId).populate('tasks');
    if (!job) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }

    // Aggregate JobTimeLog per employee
    const jobLogsAgg = await JobTimeLog.aggregate([
      { $match: { jobId: new mongoose.Types.ObjectId(jobId as string) } },
      {
        $group: {
          _id: '$userId',
          totalJobTime: { $sum: '$durationMinutes' }
        }
      }
    ]);

    // Aggregate TaskTimeLog per employee AND per task
    const taskLogsAgg = await TaskTimeLog.aggregate([
      { $match: { jobId: new mongoose.Types.ObjectId(jobId as string) } },
      {
        $group: {
          _id: { userId: '$userId', taskId: '$taskId' },
          totalTaskTime: { $sum: '$durationMinutes' },
          logs: { $push: '$$ROOT' }
        }
      }
    ]);

    // Format employee breakdown
    const employeeMap = new Map();

    for (const log of jobLogsAgg) {
      employeeMap.set(log._id.toString(), {
        userId: log._id.toString(),
        totalJobTime: log.totalJobTime,
        totalTaskTime: 0,
        tasksWorked: 0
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

    let overallJobTime = 0;
    let overallTaskTime = 0;
    const employeeBreakdown = Array.from(employeeMap.values()).map(emp => {
      overallJobTime += emp.totalJobTime;
      overallTaskTime += emp.totalTaskTime;
      return {
        ...emp,
        employeeName: userDict[emp.userId] || 'Unknown',
      };
    });

    // Compute contribution %
    employeeBreakdown.forEach(emp => {
      emp.contributionPercent = overallJobTime > 0 ? ((emp.totalJobTime / overallJobTime) * 100).toFixed(1) : 0;
    });

    // Format Task Breakdown
    const tasks = Array.isArray(job.tasks) ? job.tasks : [];
    let completedTasksCount = 0;
    let totalEstimated = 0;

    const taskBreakdown = tasks.map((task: any) => {
      const tId = task._id.toString();
      totalEstimated += (task.estimatedMinutes || 0);

      const specificTaskLogs = taskLogsAgg.filter(tl => tl._id.taskId.toString() === tId);
      let actualMins = 0;
      const assignedEmployees = new Set();
      const labor = [];

      let hasEnded = false;
      let hasActive = false;

      for (const stl of specificTaskLogs) {
        actualMins += stl.totalTaskTime;
        const uName = userDict[stl._id.userId.toString()] || 'Unknown';
        assignedEmployees.add(uName);
        
        for (const rawLog of stl.logs) {
          labor.push({
            employeeName: uName,
            startTime: rawLog.startedAt,
            endTime: rawLog.endedAt,
            duration: rawLog.durationMinutes
          });
          if (rawLog.endedAt) {
            hasEnded = true;
          } else {
            hasActive = true;
          }
        }
      }

      let taskStatus = 'pending';
      if (hasActive) {
        taskStatus = 'active';
      } else if (hasEnded) {
        taskStatus = 'completed';
      }

      if (taskStatus === 'completed') completedTasksCount++;

      return {
        taskId: tId,
        taskName: task.name,
        estimatedMinutes: task.estimatedMinutes || 0,
        actualMinutes: actualMins,
        status: taskStatus,
        assignedEmployees: Array.from(assignedEmployees),
        labor: labor.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
      };
    });

    const efficiency = (overallActual: any) => {
      if (overallActual === 0 || totalEstimated === 0) return 'N/A';
      return ((totalEstimated / overallActual) * 100).toFixed(1);
    };

    const summary = {
      totalJobTime: overallJobTime,
      totalTaskTime: overallTaskTime,
      totalEmployees: employeeBreakdown.length,
      totalTasks: tasks.length,
      completedTasks: completedTasksCount,
      averageTaskDuration: tasks.length > 0 ? Math.round(overallTaskTime / tasks.length) : 0,
      jobEfficiency: efficiency(overallTaskTime)
    };

    res.status(200).json({
      success: true,
      jobDetails: job,
      summary,
      employeeBreakdown,
      taskBreakdown
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error generating job report' });
  }
};
