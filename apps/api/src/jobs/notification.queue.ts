import { Queue } from "bullmq";
import type { Prisma, PrismaClient } from "@prisma/client";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import type { NotificationDispatcher, NotificationDispatchInput } from "../types/context.js";

export function createNotificationDispatcher(prisma: PrismaClient): NotificationDispatcher {
  let queue: Queue | null = null;
  if (env.NODE_ENV !== "test") {
    try {
      queue = new Queue("medicore-notifications", {
        connection: { url: env.REDIS_URL, maxRetriesPerRequest: 1, enableOfflineQueue: false }
      });
      queue.on("error", (err) => {
        logger.warn({ message: err.message }, "BullMQ notification queue warning");
      });
    } catch {
      queue = null;
    }
  }

  return {
    async enqueue(input: NotificationDispatchInput): Promise<void> {
      const record = await prisma.notification.create({
        data: {
          userId: input.userId,
          channel: input.channel,
          status: "SENT_SANDBOX",
          subject: input.subject,
          body: input.body,
          metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
          sentAt: new Date()
        }
      });

      if (queue) {
        try {
          await queue.add("dispatch-sandbox", { notificationId: record.id });
        } catch {
          logger.warn({ notificationId: record.id }, "Redis/BullMQ unavailable; kept DB sandbox notification");
        }
      }
    }
  };
}
