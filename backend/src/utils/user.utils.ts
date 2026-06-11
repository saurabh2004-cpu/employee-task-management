import { User } from '../models/user.model.js';

/**
 * Finds the highest existing employeeNumber matching the format EMPxxxxx (e.g. EMP00005)
 * and increments it to generate the next number (e.g. EMP00006).
 * If no matching user exists, defaults to EMP00001.
 */
export async function generateNextEmployeeNumber(): Promise<string> {
  const lastUser = await User.findOne({ 
    employeeNumber: /^EMP\d{5}$/ 
  })
  .sort({ employeeNumber: -1 })
  .exec();

  if (!lastUser || !lastUser.employeeNumber) {
    return 'EMP00001';
  }

  const matches = lastUser.employeeNumber.match(/^EMP(\d{5})$/);
  if (!matches) {
    return 'EMP00001';
  }

  const lastNum = parseInt(matches[1] || '', 10);
  const nextNum = lastNum + 1;
  const paddedNum = String(nextNum).padStart(5, '0');
  return `EMP${paddedNum}`;
}
