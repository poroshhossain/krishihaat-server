import type { CorsOptions } from "cors";
import { ForbiddenError } from "../errors/AppError.js";
import { config } from "./env.js";

const allowedOrigins = new Set(config.corsOrigins);

export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    // Requests without an Origin header (curl, server-to-server IPN) are safe
    // to allow — browsers are the only clients CORS actually restricts.
    if (!origin || allowedOrigins.has(origin)) {
      callback(null, true);
      return;
    }
    callback(new ForbiddenError("Origin not allowed by CORS"));
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "Accept"],
  // Better Auth session cookies are sent from the Next.js origin.
  credentials: true,
  maxAge: 600,
};
