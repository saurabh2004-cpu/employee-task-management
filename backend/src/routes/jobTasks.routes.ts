import { Router } from 'express';
import {
  createJobTasks,
  getJobTasksByJob,
  getEmployeeTasks,
  updateTaskStatus,
  assignTaskEmployee,
  addTaskToJobTasks,
  removeTaskFromJobTasks,
  uploadTaskImageController,
  deleteTaskImageController
} from '../controllers/jobTasks.controller.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';
import { uploadTaskImageMiddleware } from '../middlewares/upload.middleware.js';

const router = Router();

router.use(verifyJWT);

// Create JobTasks document for a job
router.post('/', requireRole(['manager', 'admin']), createJobTasks);

// Get Employee Tasks assigned to logged in user
router.get('/employee', getEmployeeTasks);

// Get JobTasks by Job ID
router.get('/job/:jobId', getJobTasksByJob);

// Upload completion image for a task
router.post('/:jobId/task/:taskId/upload-image', uploadTaskImageMiddleware, uploadTaskImageController);

// Remove completion image for a task
router.delete('/:jobId/task/:taskId/image', deleteTaskImageController);

// Update task status inside JobTasks
router.patch('/:jobId/task/:taskId/status', updateTaskStatus);

// Assign employee to task inside JobTasks
router.patch('/:jobId/task/:taskId/employee', requireRole(['manager', 'admin']), assignTaskEmployee);

// Add task to existing JobTasks
router.patch('/:jobId/add-task', requireRole(['manager', 'admin']), addTaskToJobTasks);

// Remove task from existing JobTasks
router.patch('/:jobId/remove-task', requireRole(['manager', 'admin']), removeTaskFromJobTasks);

export default router;
