import type { Request, Response } from 'express';
import { User, Roles } from '../models/user.model.js';
import bcrypt from 'bcryptjs';
import { Timepunch } from '../models/timepunch.model.js';
import { Job } from '../models/job.model.js';
import { TaskLibrary } from '../models/taskLibrary.model.js';
import { calculateDailyPunchSummary } from '../services/reporting.service.js';
import { getEmployeeStatus } from '../services/redis.service.js';
import mongoose from 'mongoose';
import { z } from 'zod';

export const createUserSchema = z.object({
  body: z.object({
    name: z.string().min(2),
    email: z.string().email(),
    phone: z.coerce.string().optional().nullable(),
    password: z.string().optional().nullable(),
    role: z.nativeEnum(Roles),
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
    const { name, email, phone, role, password } = req.body;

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
      const count = await User.countDocuments({ role: Roles.EMPLOYEE });
      const employeeNumber = `EMP-${(count + 1).toString().padStart(4, '0')}`;

      passwordHash = await bcrypt.hash(employeeNumber, salt)

      newUser = await User.create({
        employeeNumber,
        name,
        email: email.toLowerCase(),
        phone,
        passwordHash,
        role,
      });
    } else {
      newUser = await User.create({
        name,
        email: email.toLowerCase(),
        phone,
        passwordHash,
        role,
      });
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

    const profile = await User.findById(userId).select('-passwordHash');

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
      summary
    });
  } catch (error) {
    console.error('Error fetching employee dashboard:', error);
    res.status(500).json({ success: false, message: 'Internal server error fetching dashboard' });
  }
};