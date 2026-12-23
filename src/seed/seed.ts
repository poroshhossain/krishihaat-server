import { connectDatabase, disconnectDatabase } from "../config/database.js";
import { runSeed } from "./seed.service.js";

const main = async (): Promise<void> => {
  await connectDatabase();
  try {
    const summary = await runSeed();
    console.log("Seed complete (existing documents were not modified):", summary);
  } finally {
    await disconnectDatabase();
  }
};

main().catch((error: unknown) => {
  console.error("Seed failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
