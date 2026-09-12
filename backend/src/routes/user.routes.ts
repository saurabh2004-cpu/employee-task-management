import { Router } from 'express';
import { createUser, getUsers, getUserById, deactivateEmployee, updateUser, createUserSchema, updateUserSchema, getEmployeeDashboard, getEmployeeWeeklyReport } from '../controllers/user.controller.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

router.use(verifyJWT);

// Admins and Managers can fetch users (Managers need this to assign jobs to employees)
router.get('/', requireRole(['admin', 'manager']), getUsers);
router.get('/:id', requireRole(['admin', 'manager']), getUserById);

// Employee Dashboard & Reports
router.get('/me/dashboard', requireRole(['employee']), getEmployeeDashboard);
router.get('/me/report', requireRole(['employee']), getEmployeeWeeklyReport);

// Only Admins can create or update users
router.post('/', requireRole(['admin', 'manager']), validateRequest(createUserSchema), createUser);
router.put('/:id', requireRole(['admin', 'manager']), validateRequest(updateUserSchema), updateUser);

router.put('/:id/deactivate', requireRole(['admin', 'manager']), deactivateEmployee);

export default router;
