import type { Request, Response } from 'express';
import { User, Roles } from '../models/user.model.js';
import bcrypt from 'bcryptjs';
import { Timepunch } from '../models/timepunch.model.js';
import { Job } from '../models/job.model.js';
import { TaskLibrary } from '../models/taskLibrary.model.js';
import { JobTaskStatus } from '../models/jobTaskStatus.model.js';
import { calculateDailyPunchSummary } from '../services/reporting.service.js';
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
    role: z.nativeEnum(Roles),
    employeeNumber: z.string().optional(),
  }),
});

export const updateUserSchema = z.object({
  body: z.object({
    name: z.string().min(2).optional(),
    email: z.string().email().optional(),
    phone: z.coerce.string().optional().nullable(),
    password: z.string().optional().nullable(),
    role: z.nativeEnum(Roles).optional(),
    isActive: z.boolean().optional(),
  }),
});

export const createUser = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, phone, role, password, employeeNumber } = req.body;

    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      res.status(400).json({ success: false, message: 'User with this email already exists' });
      return;
    }

    const salt = await bcrypt.genSalt(10);
    let passwordHash = '';

    if (password !== null && password.length > 0) {
      passwordHash = await bcrypt.hash(password, salt);
    }

    let newUser;
    if (role === Roles.EMPLOYEE) {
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
      const welcomeBody = `Hello ${name},\n\nYour employee account has been created.\n\nEmployee Number:\n${finalEmployeeNumber}\n\nDefault Password:\n${finalEmployeeNumber}\n\nPlease login and change your password after first login.\n\nRegards,\nManagement Team`;
      
      try {
        await sendEmail({
          to: email.toLowerCase(),
          subject: 'Your Employee Account Has Been Created',
          text: welcomeBody
        });
      } catch (err) {
        console.error("Could not send welcome email:", err);
      }
    } else {
      newUser = await User.create({
        name,
        email: email.toLowerCase(),
        phone,
        passwordHash,
        role,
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
    const { role, isActive } = req.query;
    const filter: any = {};
    if (role) filter.role = role;
    if (isActive !== undefined && isActive !== '') {
      filter.isActive = isActive === 'true';
    }

    const users = await User.find(filter).select('-passwordHash').sort({ name: 1 });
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
    const { name, email, phone, role, password, isActive } = req.body;

    const updateData: any = {};
    if (name) updateData.name = name;
    if (email) updateData.email = email.toLowerCase();
    if (phone !== undefined) updateData.phone = phone;
    if (role) updateData.role = role;
    if (isActive !== undefined) updateData.isActive = isActive;

    if (password) {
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
      const taskStatus = await JobTaskStatus.findOne({
        jobId: profile.suspendedWork.jobId,
        taskId: profile.suspendedWork.taskId
      });

      if (taskStatus && taskStatus.status !== 'completed') {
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

    // Call Reporting Service
    const summary = await calculateDailyPunchSummary(userId.toString());

    res.status(200).json({
      success: true,
      profile,
      currentStatus,
      activeJobDetails,
      activeTaskDetails,
      summary,
      suspendedWork: validSuspendedWork
    });
  } catch (error) {
    console.error('Error fetching employee dashboard:', error);
    res.status(500).json({ success: false, message: 'Internal server error fetching dashboard' });
  }
};