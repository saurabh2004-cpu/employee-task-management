import { Job } from '../models/job.model.js';

/**
 * Finds the highest existing jobNumber in the new sequence starting from JOB-10000
 * (e.g. JOB-10000, JOB-10001, ...) and increments it to generate the next number.
 * Legacy job numbers (e.g., 6-digit timestamp slices like JOB-953540, JOB-105795)
 * are ignored.
 * If no new sequence job exists yet, defaults to 'JOB-10000'.
 */
export async function generateNextJobNumber(): Promise<string> {
  const START_NUMBER = 10000;

  // Query only jobs belonging to the new sequence (starting at JOB-10000).
  // New sequence job numbers are formatted as JOB- followed by 5 digits (10000 - 99999).
  // Legacy job numbers were generated from 6-digit timestamp slices (JOB-xxxxxx) and are excluded.
  const lastJob = await Job.findOne({
    jobNumber: /^JOB-\d{5}$/,
  })
    .sort({ jobNumber: -1 })
    .collation({ locale: 'en', numericOrdering: true })
    .select('jobNumber')
    .lean();

  if (!lastJob || !lastJob.jobNumber) {
    return `JOB-${START_NUMBER}`;
  }

  const matches = lastJob.jobNumber.match(/^JOB-(\d+)$/);
  if (!matches) {
    return `JOB-${START_NUMBER}`;
  }

  const lastNum = parseInt(matches[1] || '', 10);
  if (isNaN(lastNum) || lastNum < START_NUMBER) {
    return `JOB-${START_NUMBER}`;
  }

  const nextNum = lastNum + 1;
  return `JOB-${nextNum}`;
}
