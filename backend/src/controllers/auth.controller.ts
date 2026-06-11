import type { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Roles, User } from '../models/user.model.js';
import { z } from 'zod';
import { generateNextEmployeeNumber } from '../utils/user.utils.js';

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

      if (role === Roles.EMPLOYEE) {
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
        { userId: user._id, role: user.role },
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
      const options = {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict' as const,
      };

      res
        .status(200)
        .clearCookie('accessToken', options)
        .clearCookie('refreshToken', options)
        .json({ success: true, message: 'Logged out successfully' });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Internal server error during logout' });
    }
  };

