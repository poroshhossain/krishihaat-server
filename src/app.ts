import express, { type Application } from "express";
import cors from "cors";
import helmetModule from "helmet";
import { toNodeHandler } from "better-auth/node";
import routes from "./routes/index.js";
import { getAuth } from "./lib/auth.js";
import { paymentController } from "./modules/payment/payment.controller.js";
import { corsOptions } from "./config/cors.js";
import { ensureDatabase } from "./middlewares/ensure-database.js";
import { errorHandler, notFoundHandler } from "./middlewares/error.middleware.js";
import { healthHandler } from "./utils/health.js";

const app: Application = express();

// Security and request parsing
app.disable("x-powered-by");
// Helmet's CJS/ESM default export shape differs across TypeScript module
// resolution modes (notably TS 6 on Vercel); resolve the callable safely.
type HelmetFactory = () => express.RequestHandler;
const helmetExport = helmetModule as unknown as {
  default?: HelmetFactory;
} & Partial<HelmetFactory>;
const helmetFactory =
  typeof helmetExport === "function" ? helmetExport : helmetExport.default;
app.use(helmetFactory!());
app.use(cors(corsOptions));

// Liveness checks do not depend on MongoDB; keep them available during outages.
app.get("/health", healthHandler);
app.get("/api/health", healthHandler);

// Every remaining /api request (including Better Auth and the webhook) waits
// for the shared cached connection. This also covers Vercel serverless, where
// app.ts is the entry point and server.ts startup never runs.
app.use("/api", ensureDatabase);

// Better Auth must see the raw request stream, so its handler is mounted
// before the JSON/urlencoded body parsers and before the REST routers.
app.all("/api/auth/*splat", (req, res) => toNodeHandler(getAuth())(req, res));

// Stripe webhooks require the exact raw body for signature verification, so
// this route MUST be registered before express.json().
app.post(
  "/api/payments/webhook",
  express.raw({ type: "application/json" }),
  (req, res) => paymentController.webhook(req, res),
);

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Feature module routes
app.use("/api", routes);

// Uniform 404 + error responses
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
