import app from "./app.js";
import { config } from "./config/env.js";
import { connectDatabase } from "./config/database.js";

const startServer = async (): Promise<void> => {
  await connectDatabase();

  app.listen(config.port, () => {
    console.log(`KrishiHaat server listening on port ${config.port}`);
  });
};

// Local entry point only; Vercel imports app.ts directly. Startup still warms
// the same cached connection used by the per-request middleware.
startServer().catch((error: unknown) => {
  console.error(
    "Server startup failed:",
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});
