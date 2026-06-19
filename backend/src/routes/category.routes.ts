import { Router } from 'express';
import { createCategory, getCategories, getCategoryById, updateCategory, deleteCategory, categorySchema } from '../controllers/category.controller.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

// Everyone logged in can view the categories (useful for dropdowns)
router.get('/', verifyJWT, requireRole(['admin', 'manager']), getCategories);
router.get('/:id', verifyJWT, requireRole(['admin', 'manager']), getCategoryById);

// Manager and Admin can create and update
router.post('/', verifyJWT, requireRole(['admin', 'manager']), validateRequest(categorySchema), createCategory);
router.put('/:id', verifyJWT, requireRole(['admin', 'manager']), validateRequest(categorySchema), updateCategory);

// Only Admin can delete
router.delete('/:id', verifyJWT, requireRole(['admin','manager']), deleteCategory);

export default router;
