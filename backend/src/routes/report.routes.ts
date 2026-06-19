import { Router } from 'express';
import { getEmployeeReport, getJobReport, getJobsReportList, exportJobReportPDF, exportJobReportExcel } from '../controllers/report.controller.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

router.use(verifyJWT, requireRole(['manager', 'admin']));

router.get('/employee', getEmployeeReport);
router.get('/jobs', getJobsReportList);
router.get('/job/:jobId', getJobReport);
router.get('/job/:jobId/export/pdf', exportJobReportPDF);
router.get('/job/:jobId/export/excel', exportJobReportExcel);

export default router;
