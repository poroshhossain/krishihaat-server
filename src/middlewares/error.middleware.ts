import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { config } from "../config/env.js";
import { AppError } from "../errors/AppError.js";

interface CastErrorLike extends Error {
  name: "CastError";
  path?: string;
  value?: unknown;
}

interface MongooseFieldError {
  path: string;
  message: string;
}

interface MongooseValidationErrorLike extends Error {
  name: "ValidationError";
  errors: Record<string, MongooseFieldError>;
}

interface MongoDuplicateKeyError extends Error {
  code: 11000;
  keyPattern?: Record<string, unknown>;
}

const isCastError = (error: unknown): error is CastErrorLike =>
  error instanceof Error && error.name === "CastError";

const isMongooseValidationError = (error: unknown): error is MongooseValidationErrorLike =>
  error instanceof Error &&
  error.name === "ValidationError" &&
  typeof (error as Partial<MongooseValidationErrorLike>).errors === "object";

const isDuplicateKeyError = (error: unknown): error is MongoDuplicateKeyError =>
  error instanceof Error && (error as Partial<MongoDuplicateKeyError>).code === 11000;

export const notFoundHandler = (req: Request, _res: Response, next: NextFunction): void => {
  next(
    new AppError("Route not found", 404, "NOT_FOUND", {
      method: req.method,
      path: req.originalUrl,
    }),
  );
};

/** Converts framework/library errors into the API's consistent error shape. */
export const errorHandler = (
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  if (error instanceof AppError) {
    res.status(error.statusCode).json({
      message: error.message,
      code: error.code,
      ...(error.details !== undefined ? { details: error.details } : {}),
    });
    return;
  }

  if (error instanceof ZodError) {
    res.status(422).json({
      message: "Validation failed",
      code: "VALIDATION_ERROR",
      details: error.issues,
    });
    return;
  }

  if (isCastError(error)) {
    res.status(400).json({
      message: `Invalid value for field "${error.path ?? "_id"}"`,
      code: "BAD_REQUEST",
    });
    return;
  }

  if (isMongooseValidationError(error)) {
    res.status(400).json({
      message: "Validation failed",
      code: "VALIDATION_ERROR",
      details: Object.values(error.errors).map((field) => ({
        field: field.path,
        message: field.message,
      })),
    });
    return;
  }

  if (isDuplicateKeyError(error)) {
    const fields = Object.keys(error.keyPattern ?? {});
    res.status(409).json({
      message: fields.length
        ? `Duplicate value for field "${fields.join(", ")}"`
        : "Duplicate key violation",
      code: "CONFLICT",
    });
    return;
  }

  // Body-parser and other HTTP-aware errors (e.g. malformed JSON -> 400).
  const candidateStatus =
    (error as Partial<{ status: number; statusCode: number }>).status ??
    (error as Partial<{ status: number; statusCode: number }>).statusCode;
  if (typeof candidateStatus === "number" && candidateStatus >= 400 && candidateStatus < 500) {
    res.status(candidateStatus).json({
      message: error instanceof Error ? error.message : "Bad request",
      code: "BAD_REQUEST",
    });
    return;
  }

  if (config.isProduction) {
    // Never log raw objects/stack traces or connection strings in production.
    console.error("[API] Unhandled error", {
      name: error instanceof Error ? error.name : "Error",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  } else {
    console.error(error);
  }
  res.status(500).json({
    message: config.isProduction
      ? "Internal server error"
      : error instanceof Error
        ? error.message
        : String(error),
    code: "INTERNAL_ERROR",
    ...(!config.isProduction && error instanceof Error ? { details: error.stack } : {}),
  });
};
