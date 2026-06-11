import { Router } from 'express';
import { startTask, endTask, finishTask, startTaskSchema } from '../controllers/taskTimeLog.controller.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

router.use(verifyJWT);

const allowedRoles = ['employee', 'manager', 'admin'];

router.post('/start', requireRole(allowedRoles), validateRequest(startTaskSchema), startTask);
router.post('/end', requireRole(allowedRoles), endTask);
router.post('/finish', requireRole(allowedRoles), finishTask);

export default router;
