import express, {
  type Application,
  type Request,
  type Response,
} from "express";
import cors from "cors";
import routes from "./routes/index.js";
import { config } from "./config/env.js";
import {
  errorHandler,
  notFoundHandler,
} from "./middlewares/error.middleware.js";

const app: Application = express();

// Global middlewares
app.use(cors({ origin: config.corsOrigin }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Health check
app.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({ status: "ok" });
});

// Feature module routes
app.use("/api", routes);

// Uniform 404 + error responses
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
