import type { PrismaClient } from "@prisma/client";
import type { RequestHandler } from "express";
import type { TokenRevocationStore } from "../lib/redis.js";

export interface NotificationDispatchInput {
  userId: string;
  channel: "IN_APP" | "EMAIL_SANDBOX" | "SMS_SANDBOX";
  subject: string;
  body: string;
  metadata?: Record<string, unknown>;
}

export interface NotificationDispatcher {
  enqueue(input: NotificationDispatchInput): Promise<void>;
}

export interface ApiContext {
  prisma: PrismaClient;
  revocationStore: TokenRevocationStore;
  authenticate: RequestHandler;
  notifications: NotificationDispatcher;
}
