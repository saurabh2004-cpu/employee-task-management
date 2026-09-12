import { Router } from 'express';
import { 
  punchReady, 
  punchPause, 
  punchMeal, 
  punchOut, 
  punchOther, 
  punchDomenica, 
  correctTimepunch, 
  revertTimepunch,
  addManualTimepunch,
  deleteTimepunch
} from '../controllers/timepunch.controller.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

router.use(verifyJWT);

const allowedRoles = ['employee', 'employee_office', 'employee_garage', 'manager', 'admin'];
const managerRoles = ['manager', 'admin'];

router.post('/ready', requireRole(allowedRoles), punchReady);
router.post('/pause', requireRole(allowedRoles), punchPause);
router.post('/meal', requireRole(allowedRoles), punchMeal);
router.post('/out', requireRole(allowedRoles), punchOut);
router.post('/other', requireRole(allowedRoles), punchOther);
router.post('/domenica', requireRole(allowedRoles), punchDomenica);

router.post('/manual', requireRole(managerRoles), addManualTimepunch);

router.put('/:id/correction', requireRole(managerRoles), correctTimepunch);
router.put('/:id/edit', requireRole(managerRoles), correctTimepunch);
router.post('/:id/revert', requireRole(managerRoles), revertTimepunch);
router.put('/:id/revert', requireRole(managerRoles), revertTimepunch);
router.delete('/:id', requireRole(managerRoles), deleteTimepunch);

export default router;
