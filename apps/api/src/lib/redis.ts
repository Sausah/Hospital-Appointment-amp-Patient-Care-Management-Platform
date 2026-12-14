import { Redis } from "ioredis";
import { env } from "../config/env.js";
import { logger } from "./logger.js";

export interface TokenRevocationStore {
  revokeJti(jti: string, ttlSeconds: number): Promise<void>;
  isJtiRevoked(jti: string): Promise<boolean>;
  revokeUserBefore(userId: string, epochSeconds: number, ttlSeconds: number): Promise<void>;
  getUserRevokedBefore(userId: string): Promise<number | null>;
}

export class InMemoryRevocationStore implements TokenRevocationStore {
  private readonly jtis = new Map<string, number>();
  private readonly users = new Map<string, { epoch: number; exp: number }>();

  async revokeJti(jti: string, ttlSeconds: number): Promise<void> {
    this.jtis.set(jti, Date.now() + ttlSeconds * 1000);
  }

  async isJtiRevoked(jti: string): Promise<boolean> {
    const exp = this.jtis.get(jti);
    if (!exp) return false;
    if (Date.now() > exp) {
      this.jtis.delete(jti);
      return false;
    }
    return true;
  }

  async revokeUserBefore(userId: string, epochSeconds: number, ttlSeconds: number): Promise<void> {
    this.users.set(userId, { epoch: epochSeconds, exp: Date.now() + ttlSeconds * 1000 });
  }

  async getUserRevokedBefore(userId: string): Promise<number | null> {
    const entry = this.users.get(userId);
    if (!entry) return null;
    if (Date.now() > entry.exp) {
      this.users.delete(userId);
      return null;
    }
    return entry.epoch;
  }
}

export class RedisRevocationStore implements TokenRevocationStore {
  private readonly fallback = new InMemoryRevocationStore();

  constructor(private readonly redis: Redis) {}

  async revokeJti(jti: string, ttlSeconds: number): Promise<void> {
    await this.fallback.revokeJti(jti, ttlSeconds);
    try {
      await this.redis.set(`revoked:jti:${jti}`, "1", "EX", Math.max(1, ttlSeconds));
    } catch (err) {
      logger.warn({ err }, "Redis revokeJti failed; using in-memory revocation fallback");
    }
  }

  async isJtiRevoked(jti: string): Promise<boolean> {
    if (await this.fallback.isJtiRevoked(jti)) return true;
    try {
      const value = await this.redis.get(`revoked:jti:${jti}`);
      return value === "1";
    } catch {
      return false;
    }
  }

  async revokeUserBefore(userId: string, epochSeconds: number, ttlSeconds: number): Promise<void> {
    await this.fallback.revokeUserBefore(userId, epochSeconds, ttlSeconds);
    try {
      await this.redis.set(
        `revoked:user:${userId}`,
        String(epochSeconds),
        "EX",
        Math.max(1, ttlSeconds)
      );
    } catch (err) {
      logger.warn({ err }, "Redis revokeUserBefore failed; using in-memory fallback");
    }
  }

  async getUserRevokedBefore(userId: string): Promise<number | null> {
    const local = await this.fallback.getUserRevokedBefore(userId);
    try {
      const raw = await this.redis.get(`revoked:user:${userId}`);
      if (!raw) return local;
      const remote = Number(raw);
      return local !== null ? Math.max(local, remote) : remote;
    } catch {
      return local;
    }
  }
}

let sharedRedis: Redis | null = null;

export function getRedisClient(): Redis | null {
  if (env.NODE_ENV === "test") {
    return null;
  }
  if (!sharedRedis) {
    sharedRedis = new Redis(env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false
    });
    sharedRedis.on("error", (err: Error) => {
      logger.warn({ message: err.message }, "Redis connection warning");
    });
  }
  return sharedRedis;
}

export function createRevocationStore(): TokenRevocationStore {
  const client = getRedisClient();
  return client ? new RedisRevocationStore(client) : new InMemoryRevocationStore();
}
