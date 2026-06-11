import { Router } from 'express';
import { createJob, getJobs, getMyJobs, getJobById, getTaskEmployees, updateJob, updateJobStatus, createJobSchema, updateJobStatusSchema, updateJobSchema } from '../controllers/job.controller.js';
import { generateWorkOrderPDF } from '../services/pdf.service.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

router.use(verifyJWT);

// Employees can view active jobs
router.get('/', getJobs);
router.get('/my-jobs', requireRole(['employee']), getMyJobs);
router.get('/:id', getJobById);
router.get('/:id/tasks/:taskId/employees', getTaskEmployees);

// Managers and Admins can create and update jobs
router.post('/', requireRole(['manager', 'admin']), validateRequest(createJobSchema), createJob);
router.put('/:id', requireRole(['manager', 'admin']), validateRequest(updateJobSchema), updateJob);
router.put('/:id/status', requireRole(['manager', 'admin']), validateRequest(updateJobStatusSchema), updateJobStatus);

// Generate PDF
router.get('/:id/pdf', requireRole(['manager', 'admin']), (req, res) => {
  generateWorkOrderPDF(req.params.id as string, res);
});

export default router;
