import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { createApp } from "./app.js";

const app = createApp({
  checkDatabase: async () => {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  }
});

const server = app.listen(env.API_PORT, () => {
  logger.info({ port: env.API_PORT, env: env.NODE_ENV }, "MediCore API listening");
});

process.on("SIGTERM", async () => {
  logger.info("SIGTERM received, shutting down MediCore API");
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
});
