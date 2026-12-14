# MediCore Deployment Guide

## 1. Environment Variables
Copy `.env.example` to `.env` and set strong random 32+ character secrets for:
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `INTERNAL_SERVICE_SECRET`
- `POSTGRES_PASSWORD`

## 2. Containerized Deployment (Docker Compose)
```bash
docker compose -f infrastructure/docker/docker-compose.yml up --build -d
```
Services started:
- `medicore-postgres` (`pgvector/pgvector:pg16`, port `5432`) — mounts `infrastructure/database/init-pgvector.sql`
- `medicore-redis` (`redis:7-alpine`, port `6379`)
- `medicore-api` (Express + Prisma, port `4000`)
- `medicore-analytics` (FastAPI + Pandas + LangGraph, port `8000`)
- `medicore-web` (Next.js App Router, port `3000`)

## 3. Database Migration, Security Trigger & Synthetic Seed
Run once PostgreSQL is healthy:
```bash
npm --workspace=@medicore/api run db:generate
npm --workspace=@medicore/api run db:migrate
# Apply post-migration pgvector HNSW index & immutable audit_logs trigger:
psql "$DATABASE_URL" -f apps/api/prisma/sql/post_migrate_security.sql
npm --workspace=@medicore/api run db:seed
```

## 4. Production Hardening Checklist
- Set `NODE_ENV=production` and restrict `CORS_ORIGIN` to the deployed frontend origin.
- Terminate TLS at a reverse proxy / load balancer in front of `web`, `api`, and `analytics`.
- Keep `FHIR_MODE=local_mock` or configure a sandbox test FHIR server; keep `NOTIFICATION_TRANSPORT=sandbox` unless a verified production SMTP/SMS provider is explicitly integrated.
