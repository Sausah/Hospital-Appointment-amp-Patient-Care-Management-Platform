import type { Request, Response } from "express";

export function sendSuccess<T>(
  req: Request,
  res: Response,
  data: T,
  statusCode = 200,
  meta?: Record<string, unknown>
): void {
  const correlationId = req.headers["x-correlation-id"] as string | undefined;
  res.status(statusCode).json({
    success: true,
    data,
    meta: {
      ...meta,
      correlationId
    }
  });
}

export function sendPaginated<T>(
  req: Request,
  res: Response,
  data: T[],
  pagination: { page: number; limit: number; total: number }
): void {
  const totalPages = Math.max(1, Math.ceil(pagination.total / pagination.limit));
  sendSuccess(req, res, data, 200, {
    page: pagination.page,
    limit: pagination.limit,
    total: pagination.total,
    totalPages
  });
}
