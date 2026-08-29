import { createClient } from 'redis';
import { User, Roles } from '../models/user.model.js';
import { Timepunch } from '../models/timepunch.model.js';
import { JobTimeLog } from '../models/jobTimeLog.model.js';
import { TaskTimeLog } from '../models/taskTimeLog.model.js';

export type RedisClientType = ReturnType<typeof createClient>;

let redis: RedisClientType | null = null;

export const initRedis = async () => {
  // Docker local fallback if REDIS_URL not set
  const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
  
  try {
    redis = createClient({ url: redisUrl });
    
    redis.on('connect', () => console.log('Redis connected successfully'));
    redis.on('error', (err) => console.error('Redis connection error:', err));
    
    await redis.connect();

    // REDIS-008: Boot sequence hydration
    await syncAllStatusesWithMongo();

    // REDIS-009: Background synchronization loop (5 minutes)
    setInterval(async () => {
      try {
        await syncAllStatusesWithMongo();
      } catch (err) {
        console.error('Error during Redis background sync:', err);
      }
    }, 5 * 60 * 1000);

  } catch (error) {
    console.error('Failed to initialize Redis:', error);
    redis = null;
  }
};

// In-memory fallback
const inMemoryStatusCache = new Map<string, string>();

export const updateEmployeeStatus = async (userId: string, payload: any) => {
  // Derive standardized status property
  if (payload.punchType === 'ready') {
    payload.status = payload.currentTask ? 'working_task' : 'standby';
  } else if (['pause', 'meal', 'out', 'other', 'domenica'].includes(payload.punchType)) {
    payload.status = payload.punchType;
  } else {
    payload.status = 'standby'; // Default fallback
  }

  const payloadStr = JSON.stringify(payload);
  if (redis && redis.isOpen) {
    // REDIS-010: Enforce 24-hour TTL expiration
    await redis.setEx(`employee_status:${userId}`, 86400, payloadStr);
  } else {
    inMemoryStatusCache.set(`employee_status:${userId}`, payloadStr);
  }
};

export const getAllEmployeeStatuses = async () => {
  if (redis && redis.isOpen) {
    const keys = await redis.keys('employee_status:*');
    if (keys.length === 0) return {};
    
    const values = await redis.mGet(keys);
    const statuses: Record<string, any> = {};
    
    keys.forEach((key, index) => {
      const userId = key.split(':')[1];
      const val = values[index];
      if (userId && val) {
        statuses[userId] = JSON.parse(val);
      }
    });
    return statuses;
  } else {
    const statuses: Record<string, any> = {};
    for (const [key, val] of inMemoryStatusCache.entries()) {
      const userId = key.split(':')[1];
      if (userId) {
        statuses[userId] = JSON.parse(val);
      }
    }
    return statuses;
  }
};

export const getEmployeeStatus = async (userId: string) => {
  if (redis && redis.isOpen) {
    const val = await redis.get(`employee_status:${userId}`);
    if (val) return JSON.parse(val);
    
    // REDIS-010: Cache Miss / Expiration Fallback
    return await syncEmployeeStatusWithMongo(userId);
  } else {
    const val = inMemoryStatusCache.get(`employee_status:${userId}`);
    if (val) return JSON.parse(val);
    
    // REDIS-010: In-Memory Fallback
    return await syncEmployeeStatusWithMongo(userId);
  }
};

export const syncEmployeeStatusWithMongo = async (userId: string) => {
  const latestPunch = await Timepunch.findOne({ userId }).sort({ punchedAt: -1 });
  let punchType = 'out';
  let since = new Date().toISOString();

  if (latestPunch) {
    punchType = latestPunch.punchType;
    since = latestPunch.punchedAt.toISOString();
  }

  const payload: any = { punchType, since };

  if (punchType === 'ready') {
    const activeJob = await JobTimeLog.findOne({ userId, endedAt: { $exists: false } });
    if (activeJob) {
      payload.currentJob = activeJob.jobId;
    }

    const activeTask = await TaskTimeLog.findOne({ userId, endedAt: { $exists: false } });
    if (activeTask) {
      payload.currentTask = activeTask.taskId;
      payload.currentJob = activeTask.jobId;
    }
  }

  await updateEmployeeStatus(userId, payload);
  return payload;
};

export const syncAllStatusesWithMongo = async () => {
  console.log('Synchronizing Redis cache with MongoDB states...');
  const empQuery: any = { role: { $in: [Roles.EMPLOYEE_OFFICE, Roles.EMPLOYEE_GARAGE, Roles.EMPLOYEE_MANAGER, 'employee_manager', 'employee'] }, isActive: true };
  const employees = await User.find(empQuery);
  for (const emp of employees) {
    await syncEmployeeStatusWithMongo(emp._id.toString());
  }
};

export const blacklistToken = async (token: string, expiresAtUnix: number) => {
  const now = Math.floor(Date.now() / 1000);
  const ttl = expiresAtUnix - now;
  if (ttl <= 0) return;

  if (redis && redis.isOpen) {
    await redis.setEx(`jwt_blacklist:${token}`, ttl, 'true');
  } else {
    inMemoryStatusCache.set(`jwt_blacklist:${token}`, 'true');
    // Basic cleanup for in-memory
    setTimeout(() => {
      inMemoryStatusCache.delete(`jwt_blacklist:${token}`);
    }, ttl * 1000);
  }
};

export const isTokenBlacklisted = async (token: string): Promise<boolean> => {
  if (redis && redis.isOpen) {
    const val = await redis.get(`jwt_blacklist:${token}`);
    return !!val;
  } else {
    return inMemoryStatusCache.has(`jwt_blacklist:${token}`);
  }
};
