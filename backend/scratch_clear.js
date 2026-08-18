import mongoose from 'mongoose';

const uri = 'mongodb+srv://saurabhbodakhe019_db_user:AmIdL0hFtmUqnJ7J@cluster0.2lqi0a4.mongodb.net/test';

async function run() {
  try {
    console.log("Connecting to database...");
    await mongoose.connect(uri);
    const db = mongoose.connection.db;
    console.log(`Connected to database: ${mongoose.connection.name}`);
    
    // Get all collections in the database
    const collections = await db.listCollections().toArray();
    console.log(`Found collections:`, collections.map(c => c.name));
    
    for (const collectionInfo of collections) {
      const name = collectionInfo.name;
      const collection = db.collection(name);
      
      if (name === 'users') {
        // Clear all users EXCEPT role = manager
        console.log(`Clearing 'users' collection except role = 'manager'...`);
        const result = await collection.deleteMany({ role: { $ne: 'manager' } });
        console.log(`Deleted ${result.deletedCount} users that are not managers.`);
      } else {
        // Clear everything in other collections
        console.log(`Clearing all documents in collection '${name}'...`);
        const result = await collection.deleteMany({});
        console.log(`Deleted ${result.deletedCount} documents from '${name}'.`);
      }
    }
    
    console.log("Database cleared successfully!");
  } catch (error) {
    console.error("Error clearing database:", error);
  } finally {
    await mongoose.disconnect();
    console.log("Disconnected.");
  }
}

run();
