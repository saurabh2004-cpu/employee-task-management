import express from 'express';
import { getDayView } from '../controllers/calendar.controller.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = express.Router();

router.get('/day-view', verifyJWT, requireRole(['manager', 'admin']), getDayView);

export default router;
