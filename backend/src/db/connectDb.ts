import mongoose from "mongoose";

export async function connectDb() {
    try {
        await mongoose.connect('mongodb+srv://saurabhbodakhe019_db_user:AmIdL0hFtmUqnJ7J@cluster0.2lqi0a4.mongodb.net/');
        console.log("Database connected");
    } catch (error) {
        console.log("Error connecting to database", error);
        process.exit(1);
    }
} 