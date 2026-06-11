import { createClient } from 'redis';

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
  } catch (error) {
    console.error('Failed to initialize Redis:', error);
    redis = null;
  }
};

// In-memory fallback
const inMemoryStatusCache = new Map<string, string>();

export const updateEmployeeStatus = async (userId: string, payload: any) => {
  const payloadStr = JSON.stringify(payload);
  if (redis && redis.isOpen) {
    await redis.set(`employee_status:${userId}`, payloadStr);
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
    return null;
  } else {
    const val = inMemoryStatusCache.get(`employee_status:${userId}`);
    if (val) return JSON.parse(val);
    return null;
  }
};
