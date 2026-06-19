import { Router } from 'express';
import { createTrailerBrand, getTrailerBrands, getTrailerBrandById, updateTrailerBrand, deleteTrailerBrand, trailerBrandSchema } from '../controllers/trailerBrand.controller.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { verifyJWT, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

// Everyone logged in can view the trailer brands (useful for dropdowns in job creation)
router.get('/', verifyJWT, requireRole(['admin', 'manager']), getTrailerBrands);
router.get('/:id', verifyJWT, requireRole(['admin', 'manager']), getTrailerBrandById);

// Manager and Admin can create and update
router.post('/', verifyJWT, requireRole(['admin', 'manager']), validateRequest(trailerBrandSchema), createTrailerBrand);
router.put('/:id', verifyJWT, requireRole(['admin', 'manager']), validateRequest(trailerBrandSchema), updateTrailerBrand);

// Only Admin can delete
router.delete('/:id', verifyJWT, requireRole(['admin', 'manager']), deleteTrailerBrand);

export default router;
