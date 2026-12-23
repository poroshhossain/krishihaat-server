import mongoose from "mongoose";
import { config } from "./env.js";

interface MongoConnectionCache {
  promise?: Promise<typeof mongoose>;
}

/**
 * Cache on globalThis so Vercel serverless warm invocations (and module reloads
 * during local development) share one in-flight connection promise instead of
 * opening a new pool per request.
 */
const cache = globalThis as typeof globalThis & {
  __krishihaatMongoCache?: MongoConnectionCache;
};

const getCache = (): MongoConnectionCache =>
  (cache.__krishihaatMongoCache ??= {});

/**
 * Returns a connected Mongoose instance, reusing an existing live connection or
 * an in-flight connection promise. Never calls process.exit() — failures are
 * thrown so the HTTP error handler (or local startup) can respond cleanly.
 */
export const connectDatabase = async (): Promise<typeof mongoose> => {
  if (mongoose.connection.readyState === 1) return mongoose;

  const state = getCache();
  if (!state.promise) {
    state.promise = mongoose
      .connect(config.mongoUri, {
        dbName: config.dbName,
        // Mongoose buffering stays enabled as a safety net; ensureDatabase
        // explicitly awaits this connection before any DB-dependent request.
        serverSelectionTimeoutMS: config.mongoServerSelectionTimeoutMs,
        maxPoolSize: config.mongoMaxPoolSize,
      })
      .then((connection) => {
        console.log("MongoDB connected successfully");
        return connection;
      })
      .catch((error: unknown) => {
        // Reset so the next request can retry rather than awaiting a rejected promise.
        state.promise = undefined;
        console.error(
          "MongoDB connection failed:",
          error instanceof Error ? error.message : error,
        );
        throw error;
      });
  }

  return state.promise;
};

/** Used by one-off CLI scripts and tests; safe to call on serverless teardown. */
export const disconnectDatabase = async (): Promise<void> => {
  getCache().promise = undefined;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
};
