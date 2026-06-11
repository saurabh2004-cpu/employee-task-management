import { Router } from 'express';
import { startJob, endJob, finishJob, startJobSchema } from '../controllers/jobTimeLog.controller.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

router.use(verifyJWT);

const allowedRoles = ['employee', 'manager', 'admin'];

router.post('/start', requireRole(allowedRoles), validateRequest(startJobSchema), startJob);
router.post('/end', requireRole(allowedRoles), endJob);
router.post('/finish', requireRole(allowedRoles), finishJob);

export default router;
