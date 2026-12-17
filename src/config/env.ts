import "dotenv/config";

const mongoUri = process.env.MONGO_URI;
if (!mongoUri) {
  throw new Error("Missing required environment variable: MONGO_URI");
}

export const config = {
  port: Number(process.env.PORT) || 5000,
  mongoUri,
  corsOrigin: process.env.CORS_ORIGIN,
};
