import { Router } from 'express';
import { punchReady, punchPause, punchMeal, punchOut } from '../controllers/timepunch.controller.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

router.use(verifyJWT);

const allowedRoles = ['employee', 'manager', 'admin'];

router.post('/ready', requireRole(allowedRoles), punchReady);
router.post('/pause', requireRole(allowedRoles), punchPause);
router.post('/meal', requireRole(allowedRoles), punchMeal);
router.post('/out', requireRole(allowedRoles), punchOut);

export default router;
