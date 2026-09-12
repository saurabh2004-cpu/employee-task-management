import { Router } from 'express';
import { startTask, endTask, finishTask, startTaskSchema, resumeSuspendedWork, dismissSuspendedWork, correctTaskTimeLog, revertTaskTimeLog } from '../controllers/taskTimeLog.controller.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

router.use(verifyJWT);

const allowedRoles = ['employee', 'manager', 'admin'];
const managerRoles = ['manager', 'admin'];

router.post('/start', requireRole(allowedRoles), validateRequest(startTaskSchema), startTask);
router.post('/end', requireRole(allowedRoles), endTask);
router.post('/finish', requireRole(allowedRoles), finishTask);

router.post('/resume-suspended', requireRole(allowedRoles), resumeSuspendedWork);
router.post('/dismiss-suspended', requireRole(allowedRoles), dismissSuspendedWork);

router.put('/:id/correction', requireRole(managerRoles), correctTaskTimeLog);
router.put('/:id/edit', requireRole(managerRoles), correctTaskTimeLog);
router.post('/:id/revert', requireRole(managerRoles), revertTaskTimeLog);
router.put('/:id/revert', requireRole(managerRoles), revertTaskTimeLog);

export default router;
