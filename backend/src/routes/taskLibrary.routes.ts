import { Router } from 'express';
import { createTask, getTasksByFilter, getAllTasks, getTaskById, deleteTask, updateTask, createTaskSchema, updateTaskSchema } from '../controllers/taskLibrary.controller.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

// Managers and Admins can view tasks (for job creation)
router.get('/get-all-task', verifyJWT, requireRole(['admin', 'manager']), getTasksByFilter);

// Only Admins can create/edit tasks
router.post('/create-task', verifyJWT, requireRole(['admin', 'manager']), validateRequest(createTaskSchema), createTask);
router.put('/update-task/:id', verifyJWT, requireRole(['admin', 'manager']), validateRequest(updateTaskSchema), updateTask);

router.get('/get-all-tasks', verifyJWT, requireRole(['admin', 'manager']), getAllTasks);
router.get('/get-task/:id', verifyJWT, requireRole(['admin', 'manager']), getTaskById);
router.delete('/delete-task/:id', verifyJWT, requireRole(['admin', 'manager']), deleteTask);

export default router;
