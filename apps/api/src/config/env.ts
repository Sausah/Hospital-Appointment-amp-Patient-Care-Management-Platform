import { z } from "zod";
import dotenv from "dotenv";

dotenv.config({ path: "../../.env" });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://medicore:change_me_local_postgres_password@localhost:5432/medicore_db?schema=public"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  CORS_ORIGIN: z.string().min(1).default("http://localhost:3000"),
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, "JWT_ACCESS_SECRET must be at least 32 characters")
    .default("dev_only_replace_with_32_char_access_secret_key"),
  JWT_REFRESH_SECRET: z
    .string()
    .min(32, "JWT_REFRESH_SECRET must be at least 32 characters")
    .default("dev_only_replace_with_32_char_refresh_secret_key"),
  JWT_ACCESS_TTL: z.string().default("15m"),
  JWT_REFRESH_TTL: z.string().default("7d"),
  INTERNAL_SERVICE_SECRET: z
    .string()
    .min(32, "INTERNAL_SERVICE_SECRET must be at least 32 characters")
    .default("dev_only_replace_with_32_char_internal_secret"),
  ANALYTICS_URL: z.string().url().default("http://localhost:8000"),
  FHIR_BASE_URL: z.string().url().default("http://localhost:4000/api/v1/fhir/mock-server"),
  FHIR_MODE: z.enum(["local_mock", "public_test"]).default("local_mock"),
  NOTIFICATION_TRANSPORT: z.enum(["sandbox"]).default("sandbox")
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(overrides?: Record<string, string | undefined>): AppEnv {
  const merged = { ...process.env, ...overrides };
  return envSchema.parse(merged);
}

export const env = loadEnv();
