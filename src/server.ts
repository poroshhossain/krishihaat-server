import app from "./app.js";
import { config } from "./config/env.js";
import { connectDatabase } from "./config/database.js";

const startServer = async (): Promise<void> => {
  await connectDatabase();

  app.listen(config.port, () => {
    console.log(`KrishiHaat server listening on port ${config.port}`);
  });
};

startServer();
