import mongoose from "mongoose";

export async function connectDb() {
    try {
        await mongoose.connect(process.env.MONGODB_URI as string);
        console.log("Database connected");
    } catch (error) {
        console.log("Error connecting to database", error);
        process.exit(1);
    }
}