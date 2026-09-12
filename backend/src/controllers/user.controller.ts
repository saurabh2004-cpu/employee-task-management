import type { Request, Response } from 'express';
import { User, Roles, isEmployeeRole } from '../models/user.model.js';
import bcrypt from 'bcryptjs';
import { Timepunch } from '../models/timepunch.model.js';
import { Job } from '../models/job.model.js';
import { TaskLibrary } from '../models/taskLibrary.model.js';
import { JobTasks, getTaskEmployeesList } from '../models/jobTasks.model.js';
import { calculateDailyPunchSummary, calculateRangePunchSummary } from '../services/reporting.service.js';
import { getEmployeeStatus } from '../services/redis.service.js';
import mongoose from 'mongoose';
import { z } from 'zod';
import { sendEmail } from '../services/mail.service.js';
import { generateNextEmployeeNumber } from '../utils/user.utils.js';

export const createUserSchema = z.object({
  body: z.object({
    name: z.string().min(2),
    email: z.string().email(),
    phone: z.coerce.string().optional().nullable(),
    password: z.string().optional().nullable(),
    role: z.string(),
    employeeNumber: z.string().optional().nullable(),
    isActive: z.boolean().optional(),
  }),
});

export const updateUserSchema = z.object({
  body: z.object({
    name: z.string().min(2).optional(),
    email: z.string().email().optional(),
    phone: z.coerce.string().optional().nullable(),
    password: z.string().optional().nullable(),
    role: z.string().optional(),
    employeeNumber: z.string().optional().nullable(),
    isActive: z.boolean().optional(),
  }),
});

export const createUser = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, phone, role, password, employeeNumber, isActive } = req.body;
    const isEmp = isEmployeeRole(role);

    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      res.status(400).json({ success: false, message: 'User with this email already exists' });
      return;
    }

    const salt = await bcrypt.genSalt(10);
    let passwordHash = '';

    if (password && typeof password === 'string' && password.trim().length > 0) {
      passwordHash = await bcrypt.hash(password, salt);
    }

    let newUser;
    if (isEmp) {
      let finalEmployeeNumber = employeeNumber;
      let retries = 3;
      let savedSuccessfully = false;

      while (retries > 0 && !savedSuccessfully) {
        try {
          if (!employeeNumber) {
            finalEmployeeNumber = await generateNextEmployeeNumber();
          }

          const empPasswordHash = await bcrypt.hash(finalEmployeeNumber, salt);

          newUser = new User({
            employeeNumber: finalEmployeeNumber,
            name,
            email: email.toLowerCase(),
            phone,
            passwordHash: passwordHash || empPasswordHash,
            role,
            isActive: isActive !== undefined ? isActive : true,
          });

          await newUser.save();
          savedSuccessfully = true;
        } catch (error: any) {
          if (error.code === 11000 && error.message && error.message.includes('employeeNumber')) {
            if (employeeNumber) {
              res.status(400).json({ success: false, message: 'Employee Number already registered to an active user profile.' });
              return;
            }
            retries--;
            if (retries === 0) {
              res.status(400).json({ success: false, message: 'Could not generate a unique Employee Number. Please try again or provide one manually.' });
              return;
            }
            continue;
          } else {
            throw error;
          }
        }
      }

      // Send Welcome Email
      const passwordMsg = password ? password : finalEmployeeNumber;
      const welcomeBody = `Hello ${name},\n\nYour account has been created.\n\nLogin Email:\n${email.toLowerCase()}\n\nPassword:\n${passwordMsg}\n\nPlease login to access your account.\n\nRegards,\nManagement Team`;
      
      try {
        await sendEmail({
          to: email.toLowerCase(),
          subject: 'Your Account Has Been Created',
          text: welcomeBody
        });
      } catch (err) {
        console.error("Could not send welcome email:", err);
      }
    } else {
      if (!passwordHash) {
        res.status(400).json({ success: false, message: 'Password is required when creating a manager' });
        return;
      }

      newUser = await User.create({
        name,
        email: email.toLowerCase(),
        phone,
        passwordHash,
        role,
        isActive: isActive !== undefined ? isActive : true,
      });
    }

    if (!newUser) {
      throw new Error('User creation failed');
    }

    const userObj = newUser.toObject();
    const { passwordHash: _, ...safeUser } = userObj;

    res.status(201).json({ success: true, user: safeUser });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error creating user' });
  }
};

export const getUsers = async (req: Request, res: Response): Promise<void> => {
  try {
    const { role, isActive, search } = req.query;
    const filter: any = {};

    if (role && role !== 'all' && role !== '') {
      if (role === 'employee') {
        filter.role = { $in: [Roles.EMPLOYEE_OFFICE, Roles.EMPLOYEE_GARAGE, Roles.EMPLOYEE_MANAGER, 'employee-manager', 'employee_manager', 'employee'] };
      } else if (role === 'manager') {
        filter.role = { $in: [Roles.MANAGER, Roles.ADMIN, Roles.EMPLOYEE_MANAGER, 'employee-manager', 'employee_manager'] };
      } else {
        filter.role = role;
      }
    }

    if (isActive !== undefined && isActive !== '' && isActive !== 'all') {
      filter.isActive = isActive === 'true';
    }

    if (search && typeof search === 'string' && search.trim().length > 0) {
      const s = search.trim();
      filter.$or = [
        { name: { $regex: s, $options: 'i' } },
        { email: { $regex: s, $options: 'i' } },
        { employeeNumber: { $regex: s, $options: 'i' } },
      ];
    }

    const users = await User.find(filter).select('-passwordHash').sort({ createdAt: -1 });
    res.status(200).json({ success: true, users });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error fetching users' });
  }
};

export const getUserById = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const user = await User.findById(id).select('-passwordHash');

    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    res.status(200).json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error fetching user' });
  }
};

export const updateUser = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { name, email, phone, role, password, employeeNumber, isActive } = req.body;

    const updateData: any = {};
    if (name) updateData.name = name;
    if (email) updateData.email = email.toLowerCase();
    if (phone !== undefined) updateData.phone = phone;
    if (role) updateData.role = role;
    if (employeeNumber !== undefined) updateData.employeeNumber = employeeNumber;
    if (isActive !== undefined) updateData.isActive = isActive;

    if (password && typeof password === 'string' && password.trim().length > 0) {
      const salt = await bcrypt.genSalt(10);
      updateData.passwordHash = await bcrypt.hash(password, salt);
    }

    const updatedUser = await User.findByIdAndUpdate(id, updateData, { new: true }).select('-passwordHash');

    if (!updatedUser) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    res.status(200).json({ success: true, user: updatedUser });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error updating user' });
  }
};

export const deactivateEmployee = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const updatedUser = await User.findByIdAndUpdate(id, { isActive: false }, { new: true }).select('-passwordHash');

    if (!updatedUser) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    res.status(200).json({ success: true, user: updatedUser });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error deactivating user' });
  }
};

export const getEmployeeDashboard = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user?._id;

    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    let profile = await User.findById(userId).select('-passwordHash');

    let validSuspendedWork = null;
    if (profile?.suspendedWork && profile.suspendedWork.jobId && profile.suspendedWork.taskId) {
      const jobTasksDoc = await JobTasks.findOne({ jobId: profile.suspendedWork.jobId });
      const taskItem = jobTasksDoc?.tasks.find((t: any) => t.taskId.toString() === profile!.suspendedWork!.taskId.toString() || t._id?.toString() === profile!.suspendedWork!.taskId.toString());
      const assigned = taskItem ? getTaskEmployeesList(taskItem) : [];
      const myEntry = assigned.find((e: any) => (e.employeeId?._id || e.employeeId)?.toString() === userId.toString());

      if (taskItem && (!myEntry || myEntry.status !== 'completed')) {
        const sJob = await Job.findById(profile.suspendedWork.jobId).select('jobNumber');
        const sTask = await TaskLibrary.findById(profile.suspendedWork.taskId).select('name');
        
        validSuspendedWork = {
          jobId: profile.suspendedWork.jobId,
          taskId: profile.suspendedWork.taskId,
          jobNumber: sJob?.jobNumber || 'Unknown Job',
          taskName: sTask?.name || 'Unknown Task'
        };
      } else {
        // Clear it if it's already completed
        await User.findByIdAndUpdate(userId, { $set: { suspendedWork: null } });
        profile = await User.findById(userId).select('-passwordHash');
      }
    }

    // Get state directly from Redis
    const currentStatusData = await getEmployeeStatus(userId.toString()) || {};
    const currentStatus = currentStatusData.punchType || 'out';

    let activeJobDetails = null;
    if (currentStatusData.currentJob) {
      activeJobDetails = await Job.findById(currentStatusData.currentJob).select('jobNumber category');
    }

    let activeTaskDetails = null;
    if (currentStatusData.currentTask) {
      activeTaskDetails = await TaskLibrary.findById(currentStatusData.currentTask).select('name estimatedMinutes');
    }

    // Call Reporting Service for Today, This Week, and Previous Week
    const now = new Date();
    const dayOfWeek = now.getDay();
    const diffToMonday = (dayOfWeek === 0 ? -6 : 1) - dayOfWeek;
    
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() + diffToMonday);
    startOfWeek.setHours(0, 0, 0, 0);

    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 6);
    endOfWeek.setHours(23, 59, 59, 999);

    const startOfLastWeek = new Date(startOfWeek);
    startOfLastWeek.setDate(startOfWeek.getDate() - 7);

    const endOfLastWeek = new Date(startOfWeek);
    endOfLastWeek.setDate(startOfWeek.getDate() - 1);
    endOfLastWeek.setHours(23, 59, 59, 999);

    const [summary, thisWeekSummary, previousWeekSummary] = await Promise.all([
      calculateDailyPunchSummary(userId.toString()),
      calculateRangePunchSummary(userId.toString(), startOfWeek, endOfWeek),
      calculateRangePunchSummary(userId.toString(), startOfLastWeek, endOfLastWeek)
    ]);

    res.status(200).json({
      success: true,
      profile,
      currentStatus,
      activeJobDetails,
      activeTaskDetails,
      summary,
      thisWeekSummary,
      previousWeekSummary,
      suspendedWork: validSuspendedWork
    });
  } catch (error) {
    console.error('Error fetching employee dashboard:', error);
    res.status(500).json({ success: false, message: 'Internal server error fetching dashboard' });
  }
};

export const getEmployeeWeeklyReport = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const { startDate, endDate, period } = req.query;

    let start: Date;
    let end: Date;

    if (startDate && endDate) {
      start = new Date(startDate as string);
      end = new Date(endDate as string);
    } else {
      const now = new Date();
      const dayOfWeek = now.getDay();
      const diffToMonday = (dayOfWeek === 0 ? -6 : 1) - dayOfWeek;
      const startOfThisWeek = new Date(now);
      startOfThisWeek.setDate(now.getDate() + diffToMonday);
      startOfThisWeek.setHours(0, 0, 0, 0);

      if (period === 'previous_week') {
        start = new Date(startOfThisWeek);
        start.setDate(startOfThisWeek.getDate() - 7);
        end = new Date(startOfThisWeek);
        end.setDate(startOfThisWeek.getDate() - 1);
        end.setHours(23, 59, 59, 999);
      } else {
        start = startOfThisWeek;
        end = new Date(startOfThisWeek);
        end.setDate(startOfThisWeek.getDate() + 6);
        end.setHours(23, 59, 59, 999);
      }
    }

    const report = await calculateRangePunchSummary(userId.toString(), start, end);
    res.status(200).json({ success: true, report });
  } catch (error) {
    console.error('Error fetching employee weekly report:', error);
    res.status(500).json({ success: false, message: 'Internal server error fetching report' });
  }
};