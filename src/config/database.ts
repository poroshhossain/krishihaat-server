import mongoose from "mongoose";
import { config } from "./env.js";

export const connectDatabase = async (): Promise<void> => {
  try {
    await mongoose.connect(config.mongoUri, { dbName: config.dbName });
    console.log("MongoDB connected successfully");
  } catch (error) {
    console.error("MongoDB connection failed:", error);
    process.exit(1);
  }
};
