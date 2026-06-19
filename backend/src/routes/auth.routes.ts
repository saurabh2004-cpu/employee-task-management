import { Router } from 'express';
import { login, logout, loginSchema, signUp, signUpSchema, sendOtp, sendOtpSchema, verifyOtp, verifyOtpSchema, resetPassword, resetPasswordSchema } from '../controllers/auth.controller.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import rateLimit from 'express-rate-limit';

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 15, // Limit each IP to 15 requests per windowMs
  message: { success: false, message: 'Too many requests from this IP, please try again after 15 minutes' },
  standardHeaders: true,
  legacyHeaders: false,
});

const router = Router();

router.post('/login', authLimiter, validateRequest(loginSchema), login);
router.post('/signup', validateRequest(signUpSchema), signUp);
router.post('/logout', verifyJWT, logout);

router.post('/send-otp', authLimiter, validateRequest(sendOtpSchema), sendOtp);
router.post('/verify-otp', authLimiter, validateRequest(verifyOtpSchema), verifyOtp);
router.post('/reset-password', validateRequest(resetPasswordSchema), resetPassword);

export default router;
