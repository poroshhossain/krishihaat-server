import express, { type Application } from "express";
import cors from "cors";
import helmet from "helmet";
import routes from "./routes/index.js";
import { corsOptions } from "./config/cors.js";
import { errorHandler, notFoundHandler } from "./middlewares/error.middleware.js";
import { healthHandler } from "./utils/health.js";

const app: Application = express();

// Security and request parsing
app.disable("x-powered-by");
app.use(helmet());
app.use(cors(corsOptions));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Liveness (both the legacy path and the documented /api/health)
app.get("/health", healthHandler);

// Feature module routes
app.use("/api", routes);

// Uniform 404 + error responses
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
