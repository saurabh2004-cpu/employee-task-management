import express from "express";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";
import cors from "cors";
import path from "path";
import mongoSanitize from "express-mongo-sanitize";
import xss from "xss";
import rateLimit from "express-rate-limit";

import dns from 'node:dns';
dns.setServers(['8.8.8.8', '8.8.4.4']);

import authRoutes from "./routes/auth.routes.js";
import userRoutes from "./routes/user.routes.js";
import taskLibraryRoutes from "./routes/taskLibrary.routes.js";
import jobRoutes from "./routes/job.routes.js";
import timepunchRoutes from "./routes/timepunch.routes.js";
import reportRoutes from "./routes/report.routes.js";
import jobTimeLogRoutes from "./routes/jobTimeLog.routes.js";
import taskTimeLogRoutes from "./routes/taskTimeLog.routes.js";
import calendarRoutes from "./routes/calendar.routes.js";
import trailerBrandRoutes from "./routes/trailerBrand.routes.js";
import categoryRoutes from "./routes/category.routes.js";
import jobTasksRoutes from "./routes/jobTasks.routes.js";

dotenv.config();

export const app = express();

// const allowedOrigins = process.env.CORS_ORIGINS?.split(",").map((origin) => origin.trim()) || ["*"];
const allowedOrigins = ["http://localhost:5174", "https://springgreen-nightingale-322452.hostingersite.com"];

app.use(cors({
    origin: allowedOrigins,
    credentials: true 
}));

app.use(express.json());
app.use(cookieParser());
app.use("/public", express.static(path.join(process.cwd(), "public")));
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

// Data sanitization against NoSQL query injection
app.use((req, res, next) => {
    if (req.body) mongoSanitize.sanitize(req.body, { replaceWith: '_' });
    if (req.query) mongoSanitize.sanitize(req.query, { replaceWith: '_' });
    if (req.params) mongoSanitize.sanitize(req.params, { replaceWith: '_' });
    next();
});

// Helper for deep in-place XSS sanitization
const sanitizeXSS = (obj: any) => {
    if (typeof obj !== 'object' || obj === null) return;
    for (const key in obj) {
        if (typeof obj[key] === 'string') {
            obj[key] = xss(obj[key]);
        } else if (typeof obj[key] === 'object') {
            sanitizeXSS(obj[key]);
        }
    }
};

// Data sanitization against XSS
app.use((req, res, next) => {
    if (req.body) sanitizeXSS(req.body);
    if (req.query) sanitizeXSS(req.query);
    if (req.params) sanitizeXSS(req.params);
    next();
});

// Rate Limiting
const limiter = rateLimit({
    max: 100, // 100 requests per window
    windowMs: 60 * 1000, // 1 minute
    message: { success: false, message: 'Too many requests from this IP, please try again in a minute' }
});
app.use('/api', limiter);

// API Routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/task-library', taskLibraryRoutes);
app.use('/api/v1/jobs', jobRoutes);
app.use('/api/v1/job-tasks', jobTasksRoutes);
app.use('/api/v1/timepunches', timepunchRoutes);
app.use('/api/v1/reports', reportRoutes);
app.use('/api/v1/job-time-logs', jobTimeLogRoutes);
app.use('/api/v1/task-time-logs', taskTimeLogRoutes);
app.use('/api/v1/calendar', calendarRoutes);
app.use('/api/v1/trailer-brands', trailerBrandRoutes);
app.use('/api/v1/categories', categoryRoutes);

app.get('/health', (req: express.Request, res: express.Response) => {
    res.status(200).json({
        success: true,
        message: "Server is running",
    });
});

// Global error handling middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error("Global error handler:", err);
    res.status(err.status || 500).json({
        success: false,
        message: err.message || "Internal Server Error",
    });
});
