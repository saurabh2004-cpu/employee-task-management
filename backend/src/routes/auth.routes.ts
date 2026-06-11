import { Router } from 'express';
import { login, logout, loginSchema, signUp, signUpSchema } from '../controllers/auth.controller.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';

const router = Router();

router.post('/login', validateRequest(loginSchema), login);
router.post('/signup', validateRequest(signUpSchema), signUp);
router.post('/logout', verifyJWT, logout); 

export default router;
