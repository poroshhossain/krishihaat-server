import mongoose from "mongoose";
import { config } from "../config/env.js";
import { runSeed } from "./seed.service.js";

const main = async (): Promise<void> => {
  await mongoose.connect(config.mongoUri, { dbName: config.dbName });
  try {
    const summary = await runSeed();
    console.log("Seed complete (existing documents were not modified):", summary);
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error: unknown) => {
  console.error("Seed failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
