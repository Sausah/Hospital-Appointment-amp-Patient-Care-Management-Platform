import pino from "pino";
import { env } from "../config/env.js";

const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "password",
  "passwordHash",
  "token",
  "refreshToken",
  "accessToken",
  "*.password",
  "*.passwordHash",
  "*.token",
  "*.clinicalNotes",
  "*.chiefComplaint",
  "*.triageNotes",
  "*.diagnosis",
  "*.description",
  "*.dateOfBirth",
  "*.phone",
  "*.address",
  "*.emergencyContactPhone"
];

export const logger = pino({
  level: env.NODE_ENV === "test" ? "silent" : env.NODE_ENV === "production" ? "info" : "debug",
  redact: {
    paths: REDACT_PATHS,
    censor: "[REDACTED]"
  },
  base: {
    service: "medicore-api"
  }
});
