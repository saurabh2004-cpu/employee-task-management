import { Router } from 'express';
import { getEmployeeReport, getJobReport, getJobsReportList } from '../controllers/report.controller.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

router.use(verifyJWT, requireRole(['manager', 'admin']));

router.get('/employee', getEmployeeReport);
router.get('/jobs', getJobsReportList);
router.get('/job/:jobId', getJobReport);

export default router;
