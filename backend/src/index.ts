import http from 'http';
import { app } from "./app.js";
import { connectDb } from "./db/connectDb.js";
import { initSocket } from "./socket/index.js";
import { initRedis } from "./services/redis.service.js";

(async () => {
    try {
        await connectDb();
        
        await initRedis();

        const httpServer = http.createServer(app);
        
        initSocket(httpServer);

        const port = process.env.PORT || 3000;
        httpServer.listen(port, () => {
            console.log(`Server is running on port ${port}`);
        });
    } catch (error) {
        console.log("Error connecting to database", error);
        process.exit(1);
    }
})();