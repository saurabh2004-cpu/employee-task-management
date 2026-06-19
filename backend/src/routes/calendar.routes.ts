import express from 'express';
import { getDayView, exportCalendar } from '../controllers/calendar.controller.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = express.Router();

router.get('/day-view', verifyJWT, requireRole(['manager', 'admin']), getDayView);
router.get('/export', verifyJWT, requireRole(['employee', 'manager', 'admin']), exportCalendar);

export default router;
