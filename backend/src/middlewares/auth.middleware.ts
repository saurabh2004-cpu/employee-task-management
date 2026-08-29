import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { User, type IUser, isEmployeeRole, isManagerRole } from '../models/user.model.js';
import { isTokenBlacklisted } from '../services/redis.service.js';

interface JwtPayload {
  userId: string;
  role: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: IUser;
    }
  }
}

export const verifyJWT = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const token = req.cookies?.accessToken || req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      res.status(401).json({ success: false, message: 'Unauthorized request' });
      return;
    }

    const blacklisted = await isTokenBlacklisted(token);
    if (blacklisted) {
      res.status(401).json({ success: false, message: 'Token has been revoked' });
      return;
    }

    const decodedToken = jwt.verify(token, process.env.JWT_SECRET || 'fallback_secret') as JwtPayload;

    const user = await User.findById(decodedToken.userId).select('-passwordHash');

    if (!user) {
      res.status(401).json({ success: false, message: 'Invalid Access Token' });
      return;
    }

    if (!user.isActive) {
      res.status(403).json({ success: false, message: 'User account is disabled' });
      return;
    }

    req.user = user;
    next();
  } catch (error) {
    res.status(401).json({ success: false, message: 'Invalid or expired access token' });
  }
};

export const requireRole = (roles: string[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized request' });
      return;
    }

    const userRole = req.user.role as string;
    const hasExplicitRole = roles.includes(userRole);
    const hasEmployeeAccess = roles.includes('employee') && isEmployeeRole(userRole);
    const hasManagerAccess = (roles.includes('manager') || roles.includes('admin')) && isManagerRole(userRole);

    if (!hasExplicitRole && !hasEmployeeAccess && !hasManagerAccess) {
      res.status(403).json({ success: false, message: `Forbidden: requires one of roles [${roles.join(', ')}]` });
      return;
    }

    next();
  };
};
