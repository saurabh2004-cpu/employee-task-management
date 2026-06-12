import express from "express";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";
import cors from "cors";
import path from "path";

import authRoutes from "./routes/auth.routes.js";
import userRoutes from "./routes/user.routes.js";
import taskLibraryRoutes from "./routes/taskLibrary.routes.js";
import jobRoutes from "./routes/job.routes.js";
import timepunchRoutes from "./routes/timepunch.routes.js";
import reportRoutes from "./routes/report.routes.js";
import jobTimeLogRoutes from "./routes/jobTimeLog.routes.js";
import taskTimeLogRoutes from "./routes/taskTimeLog.routes.js";
import calendarRoutes from "./routes/calendar.routes.js";

dotenv.config();

export const app = express();

// const allowedOrigins = process.env.CORS_ORIGINS?.split(",").map((origin) => origin.trim()) || ["*"];
const allowedOrigins = ["http://localhost:5173", "https://springgreen-nightingale-322452.hostingersite.com"];

app.use(cors({
    origin: allowedOrigins,
    credentials: true
}));

app.use(express.json());
app.use(cookieParser());
app.use("/public", express.static(path.join(process.cwd(), "public")));

// API Routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/task-library', taskLibraryRoutes);
app.use('/api/v1/jobs', jobRoutes);
app.use('/api/v1/timepunches', timepunchRoutes);
app.use('/api/v1/reports', reportRoutes);
app.use('/api/v1/job-time-logs', jobTimeLogRoutes);
app.use('/api/v1/task-time-logs', taskTimeLogRoutes);
app.use('/api/v1/calendar', calendarRoutes);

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
