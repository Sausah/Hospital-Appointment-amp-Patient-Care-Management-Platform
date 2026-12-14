import type { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { logger } from "../lib/logger.js";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Array<{ field?: string; message: string }>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Array<{ field?: string; message: string }>
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const correlationId = (req.headers["x-correlation-id"] as string | undefined) ?? undefined;

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
        correlationId
      }
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        details: err.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message
        })),
        correlationId
      }
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientInitializationError) {
    logger.error({ errName: err.name, correlationId, path: req.path }, "Database initialization error");
    res.status(503).json({
      success: false,
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "Database service is unavailable. Ensure PostgreSQL is running and migrations are applied.",
        correlationId
      }
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      res.status(409).json({
        success: false,
        error: {
          code: "DUPLICATE_RECORD",
          message: "A record with this unique value already exists",
          correlationId
        }
      });
      return;
    }
    if (err.code === "P2021" || err.code === "P1001") {
      res.status(503).json({
        success: false,
        error: {
          code: "DATABASE_NOT_READY",
          message: "Database connection or schema is not ready. Run migrations before continuing.",
          correlationId
        }
      });
      return;
    }
  }

  logger.error({ err, correlationId, path: req.path }, "Unhandled API error");
  res.status(500).json({
    success: false,
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred",
      correlationId
    }
  });
}
