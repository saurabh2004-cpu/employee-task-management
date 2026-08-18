import type { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Roles, User, isEmployeeRole } from '../models/user.model.js';
import { z } from 'zod';
import { generateNextEmployeeNumber } from '../utils/user.utils.js';
import { sendEmail } from '../services/mail.service.js';
import { blacklistToken, updateEmployeeStatus } from '../services/redis.service.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { Timepunch, PunchType } from '../models/timepunch.model.js';
import { emitStatusUpdate } from '../socket/index.js';

export const loginSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email address').min(1, 'Email is required'),
    password: z.string().min(1, 'Password is required'),
  }),
});

export const signUpSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email address').min(1, 'Email is required'),
    phone: z.number().optional(),
    password: z.string().min(1, 'Password is required'),
    name: z.string().min(1, 'Name is required'),
    role: z.enum(Object.values(Roles)),
  }),
});

export const sendOtpSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email address').min(1, 'Email is required')
  })
});

export const verifyOtpSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email address').min(1, 'Email is required'),
    otp: z.string().min(6, 'OTP must be 6 characters').max(6, 'OTP must be 6 characters')
  })
});

export const resetPasswordSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email address').min(1, 'Email is required'),
    newPassword: z.string().min(8, 'Password must be at least 8 characters')
  })
});

export const signUp = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, phone, password, name, role } = req.body;

    if (!email || !password || !name || !role) {
      res.status(400).json({ success: false, message: 'All fields are required' });
      return;
    }

    if (!Object.values(Roles).includes(role)) {
      res.status(400).json({ success: false, message: `Invalid role ${role}. Valid roles are: ${Object.values(Roles).join(', ')}` });
      return;
    }

    const user = await User.findOne({ email: email.toLowerCase() });

    if (user) {
      res.status(400).json({ success: false, message: 'User already exists' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);

    let generatedEmployeeNumber = "";
    let retries = 3;
    let savedSuccessfully = false;

    if (isEmployeeRole(role) || req.body.isEmployee) {
      while (retries > 0 && !savedSuccessfully) {
        try {
          generatedEmployeeNumber = await generateNextEmployeeNumber();
          const newUser = new User({
            email: email.toLowerCase(),
            phone,
            passwordHash,
            employeeNumber: generatedEmployeeNumber,
            name,
            role: role,
            isEmployee: true,
            isActive: true,
          });
          await newUser.save();
          savedSuccessfully = true;
        } catch (error: any) {
          if (error.code === 11000 && error.message && error.message.includes('employeeNumber')) {
            retries--;
            if (retries === 0) {
              throw error;
            }
            continue;
          } else {
            throw error;
          }
        }
      }
    } else {
      const newUser = new User({
        email: email.toLowerCase(),
        phone,
        passwordHash,
        name,
        role: role,
        isEmployee: Boolean(req.body.isEmployee),
        isActive: true,
      });
      await newUser.save();
    }

    res.status(201).json({ success: true, message: 'User created successfully' });
  } catch (error) {
    console.error('Sign up error:', error);
    res.status(500).json({ success: false, message: 'Internal server error during sign up' });
  }
};

export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email: email.toLowerCase() });

    if (!user) {
      res.status(401).json({ success: false, message: 'Invalid email or password' });
      return;
    }

    if (!user.isActive) {
      res.status(403).json({ success: false, message: 'User account is disabled' });
      return;
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);

    if (!isPasswordValid) {
      res.status(401).json({ success: false, message: 'Invalid email or password' });
      return;
    }

    const jwtSecret = process.env.JWT_SECRET || 'fallback_secret';

    const accessToken = jwt.sign(
      { userId: user._id, role: user.role, isEmployee: Boolean(user.isEmployee) },
      jwtSecret,
      { expiresIn: '8h' }
    );

    const refreshToken = jwt.sign(
      { userId: user._id },
      jwtSecret,
      { expiresIn: '30d' }
    );

    // In a real app, you might want to save the refresh token in the DB to allow revoking

    const options = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict' as const,
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    };

    res
      .status(200)
      .cookie('refreshToken', refreshToken, options)
      .cookie('accessToken', accessToken, { ...options, maxAge: 8 * 60 * 60 * 1000 })
      .json({
        success: true,
        user: {
          _id: user._id,
          email: user.email,
          phone: user.phone,
          name: user.name,
          employeeNumber: user.employeeNumber,
          role: user.role,
          isEmployee: user.isEmployee !== undefined ? user.isEmployee : isEmployeeRole(user.role),
        },
        accessToken,
      });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ success: false, message: 'Internal server error during login' });
  }
};

export const logout = async (req: Request, res: Response): Promise<void> => {
  try {
    const user = req.user;
    const userRole = (user?.role as string) || '';
    if (user && (userRole === Roles.EMPLOYEE_OFFICE || userRole === Roles.EMPLOYEE_GARAGE || userRole === 'employee_office' || userRole === 'employee_garage')) {
      const userId = user._id;
      const punchedAt = new Date();

      const activeTask = await TaskTimeLog.findOne({ userId, endedAt: { $exists: false } });
      if (activeTask) {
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

      await Timepunch.create({
        userId,
        punchType: PunchType.OUT,
        punchedAt,
      });

      const statusPayload = {
        punchType: PunchType.OUT,
        readyAt: null,
        currentJob: null,
        currentTask: null,
        since: punchedAt.toISOString(),
      };

      await updateEmployeeStatus(userId.toString(), statusPayload);
      emitStatusUpdate(userId.toString(), statusPayload);
    }

    const token = req.cookies?.accessToken || req.header('Authorization')?.replace('Bearer ', '');

    if (token) {
      try {
        const decoded = jwt.decode(token) as { exp?: number };
        if (decoded && decoded.exp) {
          await blacklistToken(token, decoded.exp);
        }
      } catch (err) {
        // Token might be invalid, ignore and proceed to logout
      }
    }

    const options = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict' as const,
      path: '/',
    };

    res
      .status(200)
      .clearCookie('accessToken', options)
      .clearCookie('refreshToken', options)
      .clearCookie('accessToken')
      .clearCookie('refreshToken')
      .json({ success: true, message: 'Logged out successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error during logout' });
  }
};

export const sendOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email } = req.body;
    const user = await User.findOne({ email: email.toLowerCase() });

    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    if (!user.isActive) {
      res.status(403).json({ success: false, message: 'User account is disabled' });
      return;
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    user.resetOtp = otp;
    user.resetOtpExpiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
    user.resetOtpVerified = false;
    user.resetOtpRetries = 0;
    await user.save();

    const textBody = `Hello,\n\nYour password reset OTP is:\n\n${otp}\n\nThis OTP will expire in 10 minutes.\n\nIf you did not request this reset, please ignore this email.\n\nRegards,\nManagement Team`;

    await sendEmail({
      to: user.email,
      subject: 'Password Reset OTP',
      text: textBody,
    });

    res.status(200).json({ success: true, message: 'OTP sent successfully' });
  } catch (error) {
    console.error('Send OTP error:', error);
    res.status(500).json({ success: false, message: 'Internal server error sending OTP' });
  }
};

export const verifyOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, otp } = req.body;
    const user = await User.findOne({ email: email.toLowerCase() });

    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    if (!user.resetOtp || user.resetOtp !== otp) {
      user.resetOtpRetries = (user.resetOtpRetries || 0) + 1;

      if (user.resetOtpRetries >= 5) {
        user.resetOtp = null;
        user.resetOtpExpiresAt = null;
        user.resetOtpRetries = 0;
        await user.save();
        res.status(429).json({ success: false, message: 'Too many invalid attempts. Request a new OTP.' });
        return;
      }

      await user.save();
      res.status(400).json({ success: false, message: 'Invalid OTP' });
      return;
    }

    if (!user.resetOtpExpiresAt || user.resetOtpExpiresAt < new Date()) {
      res.status(400).json({ success: false, message: 'OTP expired' });
      return;
    }

    user.resetOtpVerified = true;
    await user.save();

    res.status(200).json({ success: true, message: 'OTP verified successfully' });
  } catch (error) {
    console.error('Verify OTP error:', error);
    res.status(500).json({ success: false, message: 'Internal server error verifying OTP' });
  }
};

export const resetPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, newPassword } = req.body;
    const user = await User.findOne({ email: email.toLowerCase() });

    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    if (!user.resetOtpVerified) {
      res.status(400).json({ success: false, message: 'OTP not verified' });
      return;
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    user.passwordHash = passwordHash;
    user.resetOtp = null;
    user.resetOtpExpiresAt = null;
    user.resetOtpVerified = false;
    await user.save();

    res.status(200).json({ success: true, message: 'Password reset successfully' });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ success: false, message: 'Internal server error resetting password' });
  }
};

