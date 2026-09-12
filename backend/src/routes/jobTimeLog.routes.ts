import { Router } from 'express';
import { startJob, endJob, finishJob, startJobSchema, correctJobTimeLog, revertJobTimeLog } from '../controllers/jobTimeLog.controller.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

router.use(verifyJWT);

const allowedRoles = ['employee', 'manager', 'admin'];
const managerRoles = ['manager', 'admin'];

router.post('/start', requireRole(allowedRoles), validateRequest(startJobSchema), startJob);
router.post('/end', requireRole(allowedRoles), endJob);
router.post('/finish', requireRole(allowedRoles), finishJob);

router.put('/:id/correction', requireRole(managerRoles), correctJobTimeLog);
router.put('/:id/edit', requireRole(managerRoles), correctJobTimeLog);
router.post('/:id/revert', requireRole(managerRoles), revertJobTimeLog);
router.put('/:id/revert', requireRole(managerRoles), revertJobTimeLog);

export default router;
